import type { Contact, ContactInput, ImportUndoSummary, User } from '../contracts';
import { AppError, emailKey } from './config';
import { db, type Sql } from './db';
import { holdsImportLease, importOperator, type ImportTurn } from './contact-import-run';
import { checkOperator, ownsContact } from './crm/record-access';

type Operator = Pick<User, 'id' | 'role'>;
type Snapshot = Record<string, string | string[]>;
const fields = ['firstName', 'lastName', 'company', 'phone', 'position', 'city', 'country', 'website'] as const;

export type ImportPosition = { id: string; row: number; actor: Operator; turn?: ImportTurn };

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

export type PreparedChange = ImportPosition & { contactId: number | null; before: Snapshot; dispatched?: boolean };

// Commit this reservation before dispatching to the remote engine. If the worker
// loses a response, a retry must neither replay nor invent a new preimage.
export async function reserveChange(client: Sql, position: ImportPosition, current: Contact | null, input: ContactInput): Promise<PreparedChange> {
  const keys = [
    ...fields.filter(key => input[key] !== undefined),
    ...(input.tags ? ['tags'] : []),
    ...Object.keys(input.customFields ?? {}).map(key => 'custom:' + key),
  ];
  const before = snapshot(current, keys);
  const requested = Object.fromEntries(keys.map(key => {
    if (key === 'tags') return [key, [...(input.tags ?? [])].sort()];
    if (key.startsWith('custom:')) return [key, input.customFields?.[key.slice(7)] ?? ''];
    return [key, input[key as typeof fields[number]] ?? ''];
  }));
  const result = await client.query(
    `INSERT INTO contact_import_changes (import_id, row_number, email_key, contact_id, was_created, before_fields, requested_fields, reserved_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, clock_timestamp()) ON CONFLICT DO NOTHING RETURNING revision`,
    [position.id, position.row, emailKey(input.email), current?.id ?? null, !current, before, requested],
  );
  if (!result.rows.length) throw new AppError(409, 'The previous attempt needs review. Check the contact before importing again.');
  return { ...position, before, contactId: current?.id ?? null };
}

export async function recheckChange(client: Sql, plan: PreparedChange, current: Contact | null) {
  if (plan.turn) {
    if (!await holdsImportLease(client, plan.turn) || (await importOperator(client, plan.turn))?.id !== plan.actor.id) {
      throw new AppError(403, 'This run is no longer authorised.');
    }
  } else await checkOperator(client, plan.actor);
  if (plan.contactId !== (current?.id ?? null) || Object.entries(plan.before).some(([key, value]) => !same(readField(current, key), value))
    || (current && !await ownsContact(client, plan.actor, current.id))) {
    throw new AppError(409, 'The contact or its owner changed during import. Review the row.');
  }
}

export async function confirmChange(client: Sql, plan: PreparedChange, saved: Contact, consentEvent?: string) {
  const after = snapshot(saved, Object.keys(plan.before));
  const result = await client.query(
    `UPDATE contact_import_changes SET contact_id = $3, after_fields = $4, consent_event = $5, applied_at = clock_timestamp(), requested_fields = NULL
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
       ARRAY(SELECT DISTINCT jsonb_object_keys(COALESCE(later.after_fields,later.requested_fields,later.before_fields))
          FROM contact_import_changes later
          WHERE (later.contact_id = c.contact_id OR later.email_key = c.email_key)
            AND (later.applied_at > c.applied_at OR (later.applied_at IS NULL AND later.revision > c.revision))) AS superseded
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
        conflicts = $5, withdrawn = withdrawn OR $6, before_fields = '{}',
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

// A human must verify the engine history independently. Matching current
// values alone never turns a lost acknowledgement into an automatic write.
export async function confirmObservedChange(client: Sql, id: string, row: number, contact: Contact, actor: Operator) {
  const record = (await client.query<{
    before_fields: Snapshot; requested_fields: Snapshot | null; revision: string;
    applied_at: Date | null; reconciled_by: string | null;
  }>(`SELECT before_fields, requested_fields, revision, applied_at, reconciled_by FROM contact_import_changes
      WHERE import_id=$1 AND row_number=$2 AND email_key=$3 AND (contact_id IS NULL OR contact_id=$4)
      AND reserved_at IS NOT NULL FOR UPDATE`, [id, row, emailKey(contact.email), contact.id])).rows[0];
  if (record?.applied_at && record.reconciled_by === actor.id) return false;
  if (!record?.requested_fields || record.applied_at) throw new AppError(409, 'No unconfirmed change matches this contact and row.');
  const after = snapshot(contact, Object.keys(record.requested_fields));
  for (const [key, expected] of Object.entries(record.requested_fields)) {
    if (!same(after[key], expected) && !same(after[key], record.before_fields[key])) {
      throw new AppError(409, 'The contact has other edits. Keep this row for manual review.');
    }
  }
  const matched = await client.query(`UPDATE contact_import_changes c
      SET contact_id=$3, after_fields=$4, applied_at=reserved_at, requested_fields=NULL,
          reconciled_at=clock_timestamp(), reconciled_by=$5
      WHERE c.import_id=$1 AND c.row_number=$2 AND c.applied_at IS NULL AND NOT EXISTS (
        SELECT 1 FROM contact_import_changes later WHERE later.revision > c.revision
        AND (later.email_key=c.email_key OR later.contact_id=$3)
      ) RETURNING c.revision`, [id, row, contact.id, after, actor.id]);
  if (!matched.rows.length) throw new AppError(409, 'Another import touched this contact. Review it manually.');
  return true;
}
