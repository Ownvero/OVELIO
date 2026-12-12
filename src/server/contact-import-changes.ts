import type { Contact, ContactInput, ImportUndoSummary, User } from '../contracts';
import { AppError, emailKey } from './config';
import { db, type Sql } from './db';

type Operator = Pick<User, 'id' | 'role'>;
type Snapshot = Record<string, string | string[]>;
const fields = ['firstName', 'lastName', 'company', 'phone', 'position', 'city', 'country', 'website'] as const;

export type ImportPosition = { id: string; row: number; actor: Operator };

export async function checkOperator(client: Sql, actor: Operator) {
  const result = await client.query(
    `SELECT 1 FROM users WHERE id = $1 AND disabled_at IS NULL AND role = $2 AND role IN ('admin','marketer') FOR SHARE`,
    [actor.id, actor.role],
  );
  if (!result.rows.length) throw new AppError(403, 'You no longer have permission to manage this import.');
}

export async function ownsContact(client: Sql, actor: Operator, contactId: number) {
  if (actor.role === 'admin') return true;
  const row = (await client.query<{ owner_id: string }>(
    "SELECT owner_id FROM record_owners WHERE object = 'contact' AND record_id = $1 FOR SHARE", [contactId],
  )).rows[0];
  return !row || row.owner_id === actor.id;
}

function readField(contact: Contact | null, key: string) {
  if (key === 'tags') return [...(contact?.tags ?? [])].sort();
  if (key.startsWith('custom:')) return contact?.customFields?.[key.slice(7)] ?? '';
  const field = fields.find(name => name === key);
  if (!field) throw new AppError(409, 'The mapped field is no longer supported.');
  return contact?.[field] ?? '';
}

function snapshot(contact: Contact | null, keys: string[]): Snapshot {
  return Object.fromEntries(keys.map(key => [key, readField(contact, key)]));
}

const same = (a: string | string[], b: string | string[]) => JSON.stringify(a) === JSON.stringify(b);

export type PreparedChange = ImportPosition & { contactId: number | null; before: Snapshot };

// Commit this reservation before dispatching to the remote engine. If the worker
// loses a response, a retry must neither replay nor invent a new preimage.
export async function reserveChange(client: Sql, position: ImportPosition, current: Contact | null, input: ContactInput): Promise<PreparedChange> {
  const keys = [
    ...fields.filter(key => input[key] !== undefined),
    ...(input.tags ? ['tags'] : []),
    ...Object.keys(input.customFields ?? {}).map(key => 'custom:' + key),
  ];
  const before = snapshot(current, keys);
  const result = await client.query(
    `INSERT INTO contact_import_changes (import_id, row_number, email_key, contact_id, was_created, before_fields)
     VALUES ($1, $2, $3, $4, $5, $6) ON CONFLICT DO NOTHING RETURNING revision`,
    [position.id, position.row, emailKey(input.email), current?.id ?? null, !current, before],
  );
  if (!result.rows.length) throw new AppError(409, 'The previous attempt needs review. Check the contact before importing again.');
  return { ...position, before, contactId: current?.id ?? null };
}

export async function recheckChange(client: Sql, plan: PreparedChange, current: Contact | null) {
  await checkOperator(client, plan.actor);
  if (plan.contactId !== (current?.id ?? null) || Object.entries(plan.before).some(([key, value]) => !same(readField(current, key), value))
    || (current && !await ownsContact(client, plan.actor, current.id))) {
    throw new AppError(409, 'The contact or its owner changed during import. Review the row.');
  }
}

export async function confirmChange(client: Sql, plan: PreparedChange, saved: Contact, consentEvent?: string) {
  const after = snapshot(saved, Object.keys(plan.before));
  const result = await client.query(
    `UPDATE contact_import_changes SET contact_id = $3, after_fields = $4, consent_event = $5, applied_at = clock_timestamp()
       WHERE import_id = $1 AND row_number = $2 AND (contact_id IS NULL OR contact_id = $3)
       AND email_key = $6 AND applied_at IS NULL RETURNING revision`,
    [plan.id, plan.row, saved.id, after, consentEvent ?? null, emailKey(saved.email)],
  );
  if (!result.rows.length) throw new AppError(409, 'The engine returned a different identity. Review the row.');
}

export type ImportedChange = {
  row_number: number; contact_id: string; email_key: string; before_fields: Snapshot; after_fields: Snapshot;
  consent_event: string | null; superseded: string[];
};

export async function pendingChange(client: Sql, id: string) {
  return (await client.query<ImportedChange>(
    `SELECT c.row_number, c.contact_id, c.email_key, c.before_fields, c.after_fields, c.consent_event,
       ARRAY(SELECT DISTINCT jsonb_object_keys(later.after_fields)
          FROM contact_import_changes later
          WHERE later.contact_id = c.contact_id AND later.applied_at > c.applied_at) AS superseded
     FROM contact_import_changes c WHERE c.import_id = $1 AND c.applied_at IS NOT NULL AND c.reviewed_at IS NULL
     ORDER BY c.row_number LIMIT 1 FOR UPDATE`, [id],
  )).rows[0];
}

// Compare each field independently. Never include email, consent or DNC in an
// engine patch derived from the uploaded file or a stored preimage.
export function restoration(change: ImportedChange, current: Contact) {
  const patch: ContactInput = { email: current.email };
  const conflicts: string[] = [];
  const restoring: string[] = [];
  for (const [key, before] of Object.entries(change.before_fields)) {
    const after = change.after_fields[key];
    if (same(before, after)) continue;
    if (change.superseded.includes(key) || !same(readField(current, key), after)) {
      conflicts.push(key);
      continue;
    }
    if (key === 'tags' && Array.isArray(before)) patch.tags = before;
    else if (key.startsWith('custom:')) (patch.customFields ??= {})[key.slice(7)] = before;
    else if (typeof before === 'string' && fields.some(name => name === key)) Object.assign(patch, { [key]: before });
    else throw new AppError(409, 'Review the saved field before restoring it.');
    restoring.push(key);
  }
  return {
    patch, conflicts, restoring,
    verified: (saved: Contact, key: string) => same(readField(saved, key), change.before_fields[key]),
  };
}

export async function finishChange(client: Sql, id: string, actor: Operator, row: number, restored: number, conflicts: string[], withdrawn: boolean) {
  // Keep field names for later provenance checks, but retire all saved values immediately.
  await client.query(
    `UPDATE contact_import_changes SET reviewed_at = now(), reviewed_by = $3, restored_fields = $4,
        conflicts = $5, withdrawn = $6, before_fields = '{}',
        after_fields = COALESCE((SELECT jsonb_object_agg(k, true) FROM jsonb_object_keys(after_fields) AS k), '{}')
      WHERE import_id = $1 AND row_number = $2`, [id, row, actor.id, restored, conflicts, withdrawn],
  );
}

export async function undoCounts(client: Sql, id: string): Promise<ImportUndoSummary> {
  const row = (await client.query<Omit<ImportUndoSummary, 'issues'>>(
    `SELECT count(*) FILTER (WHERE applied_at IS NOT NULL AND reviewed_at IS NULL)::int AS pending,
       count(*) FILTER (WHERE reviewed_at IS NOT NULL)::int AS reviewed,
       count(*) FILTER (WHERE was_created AND applied_at IS NOT NULL)::int AS created,
       count(*) FILTER (WHERE consent_event IS NOT NULL)::int AS granted,
       count(*) FILTER (WHERE applied_at IS NULL)::int AS uncertain,
       COALESCE(sum(restored_fields),0)::int AS "restoredFields",
       count(*) FILTER (WHERE cardinality(conflicts) > 0)::int AS conflicts,
       count(*) FILTER (WHERE withdrawn)::int AS withdrawn
     FROM contact_import_changes WHERE import_id = $1`, [id],
  )).rows[0];
  const issues = (await client.query<ImportUndoSummary['issues'][number]>(
    `SELECT row_number AS row, conflicts AS fields FROM contact_import_changes
      WHERE import_id = $1 AND cardinality(conflicts) > 0 ORDER BY row_number LIMIT 20`, [id],
  )).rows;
  return { ...row, issues };
}

export async function previousOutcome(id: string, row: number) {
  const prior = (await db.query<{ was_created: boolean; applied_at: Date | null }>(
    'SELECT was_created, applied_at FROM contact_import_changes WHERE import_id = $1 AND row_number = $2', [id, row],
  )).rows[0];
  if (prior && !prior.applied_at) throw new AppError(409, 'The previous attempt needs review. Check the contact before importing again.');
  return prior ? prior.was_created ? 'created' : 'updated' : undefined;
}
