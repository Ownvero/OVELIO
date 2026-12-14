// A14: creation-only. The browser retains the source file. Re-resolve contacts through
// the directory and revalidate every mapped value against the reviewed digest at commit.
import { createHash } from 'node:crypto';
import { z } from 'zod';
import type { DealImportBatch, DealImportInput, DealImportPreview } from '@/contracts/deal-imports';
import { dealImportLimit } from '@/contracts/deal-imports';
import type { DirectoryContact } from '@/contracts/platform';
import { AppError } from '../config';
import { db, transaction, type Sql } from '../db';
import { findContactByEmail } from '../directory';
import { audit } from '../events';
import { readBody } from '../http';
import { insertImportedDeal } from '../records';
import { page, type Entry } from '../routes/shared';
import { requestVisible, route } from './record-route';
import { missingRequirements } from './deals';
import { loadPipeline, uuid } from './shared';

const value = z.string().trim().max(300).refine(text => !text.includes('\0'), 'Remove null characters.');
const requestSchema = z.strictObject({
  pipelineId: uuid, fileName: value.refine(name => name.length > 0 && name.length <= 200, 'Check the file name.'),
  stages: z.array(z.strictObject({ from: value, to: uuid })).min(1).max(dealImportLimit),
  rows: z.array(z.strictObject({
    name: value, stage: value, email: value.toLowerCase(), amount: value.optional(), currency: value.optional(),
    probability: value.optional(), expectedCloseDate: value.optional(),
  })).min(1).max(dealImportLimit),
});

const stale = () => new AppError(409, 'The preview expired or the data changed. Preview this file again.');

async function requireMember(client: Sql, actorId: string, lock = false) {
  const found = await client.query(`SELECT 1 FROM users WHERE id = $1 AND role IN ('marketer', 'admin')
    AND disabled_at IS NULL ${lock ? 'FOR SHARE' : ''}`, [actorId]);
  if (!found.rows.length) throw new AppError(403, 'You no longer have access to deal imports.');
}

type BatchRow = {
  id: string; file_name: string; pipeline_name: string; row_count: number;
  committed_at: Date | null; reversed_at: Date | null; digest: string; skipped_rows: number[];
};

function receipt(row: BatchRow): DealImportBatch {
  if (!row.committed_at) throw stale();
  return {
    id: row.id, fileName: row.file_name, count: row.row_count, pipeline: row.pipeline_name,
    committedAt: row.committed_at.toISOString(), reversedAt: row.reversed_at?.toISOString() ?? null,
    archived: row.reversed_at ? row.row_count - row.skipped_rows.length : 0, skippedRows: row.skipped_rows,
  };
}

async function batch(client: Sql, actorId: string, id: string, lock = false) {
  const row = (await client.query<BatchRow>(`SELECT * FROM crm_deal_imports WHERE id = $1 AND actor_id = $2
    AND (committed_at IS NOT NULL OR created_at > now() - interval '30 minutes') ${lock ? 'FOR UPDATE' : ''}`, [id, actorId])).rows[0];
  if (!row) throw new AppError(404, 'Import not found or expired. Preview the file again.');
  return row;
}

// No database locks during engine calls. Bound fan-out and resolve an email only once per request.
async function resolveContacts(input: DealImportInput) {
  const emails = [...new Set(input.rows.map(row => row.email))].filter(email => z.email().max(254).safeParse(email).success);
  const contacts = new Map<string, DirectoryContact>();
  for (let start = 0; start < emails.length; start += 6) {
    await Promise.all(emails.slice(start, start + 6).map(async email => {
      try {
        const contact = await findContactByEmail(email);
        if (contact?.email.toLowerCase() === email) contacts.set(email, contact);
      } catch (error) {
        if (![403, 409].includes((error as { status?: number }).status ?? 0)) throw error;
        // Ambiguous results are unresolved, just like an unavailable contact.
      }
    }));
  }
  return contacts;
}

async function review(client: Sql, actorId: string, input: DealImportInput, contacts: Map<string, DirectoryContact>) {
  const pipeline = await loadPipeline(input.pipelineId, client);
  if (pipeline.archived) throw new AppError(409, 'Choose an active pipeline.');
  const stages = new Map(input.stages.map(stage => [stage.from, stage.to]));
  if (stages.size !== input.stages.length) throw new AppError(400, 'Map each source stage only once.');
  const ids = [...contacts.values()].map(contact => contact.id);
  const unavailable = new Set((await client.query<{ record_id: string }>(`SELECT record_id FROM record_owners
    WHERE object = 'contact' AND record_id = ANY($1::bigint[]) AND owner_id <> $2`, [ids, actorId])).rows.map(row => Number(row.record_id)));
  const allowed = input.rows.flatMap(({ email, name }) => {
    const id = contacts.get(email)?.id;
    return id && !unavailable.has(id) ? [{ id, name }] : [];
  });
  // Check for matching names in this pipeline. Never return another owner's deal or contact details.
  const key = (id: number, name: string) => id + ':' + name.trim().toLowerCase();
  const seen = new Set((await client.query<{ contact_id: string; name: string }>(`SELECT candidate.id AS contact_id, candidate.name
    FROM unnest($2::bigint[], $3::text[]) AS candidate(id, name)
    WHERE EXISTS (SELECT 1 FROM deals d WHERE d.pipeline_id = $1 AND d.contact_id = candidate.id
      AND ${requestVisible({ dealId: 'd.id' })} AND lower(trim(d.name)) = lower(candidate.name) AND d.archived_at IS NULL)`,
    [pipeline.id, allowed.map(item => item.id), allowed.map(item => item.name)]))
    .rows.map(row => key(Number(row.contact_id), row.name)));
  const issues: DealImportPreview['issues'] = [];
  const items: DealImportPreview['items'] = [];
  const changes = [];
  for (const [index, record] of input.rows.entries()) {
    const row = index + 2;
    const issue = (message: string) => issues.push({ row, message });
    const { name, email, expectedCloseDate, amount, probability } = record;
    const stage = pipeline.stages.find(item => item.id === stages.get(record.stage) && item.outcome === 'open');
    const contact = contacts.get(email);
    if (!name || name.length > 200) issue('Enter a deal name of 1–200 characters.');
    if (!record.stage || !stage) issue('Map this stage to an open stage in the selected pipeline.');
    if (!contact || unavailable.has(contact.id)) issue('Use the unique email of an existing contact assigned to you or unassigned.');
    if (amount && !/^\d{1,12}(\.\d{1,2})?$/.test(amount)) issue('Use a positive amount or zero, with up to two decimal places.');
    if (record.currency && record.currency.toUpperCase() !== pipeline.currency) issue(`Use ${pipeline.currency}. Import other currencies in their own pipeline.`);
    if (probability && !/^(100|\d{1,2})$/.test(probability)) issue('Use a whole number from 0 to 100 for probability.');
    if (expectedCloseDate && (!z.iso.date().safeParse(expectedCloseDate).success || expectedCloseDate.startsWith('0000'))) issue('Use a valid close date in YYYY-MM-DD format.');
    if (!contact || !stage || issues.at(-1)?.row === row) continue;
    const identity = key(contact.id, name);
    if (seen.has(identity)) { issue('This deal name and contact already occur in the pipeline or file.'); continue; }
    seen.add(identity);
    const deal = {
      name, stageId: stage.id, pipelineId: pipeline.id, amount: Number(amount || '0'), currency: pipeline.currency,
      expectedCloseDate: expectedCloseDate || null, probability: probability ? Number(probability) : null,
    };
    const missing = missingRequirements({ ...deal, contactId: contact.id, companyId: null }, stage.requiredFields ?? []);
    if (missing.length) { issue(`${stage.name} requires ${missing.join(' and ')}. Add the values or choose a different stage.`); continue; }
    items.push({
      row, name, email, contact: contact.name, stage: stage.name, amount: deal.amount, currency: deal.currency,
      expectedCloseDate: deal.expectedCloseDate, probability: deal.probability ?? stage.probability,
    });
    changes.push({ row, deal, contact });
  }
  // Deliberately exclude consent fields. Imports never write them or trigger sends.
  const identities = changes.map(({ contact }) => [contact.id, contact.company]);
  const digest = createHash('sha256').update(JSON.stringify({ input, pipeline: pipeline.name, items, identities })).digest('hex');
  return { pipeline, digest, issues, items, changes };
}

async function preview(actorId: string, input: DealImportInput): Promise<DealImportPreview> {
  await requireMember(db, actorId);
  const contacts = await resolveContacts(input);
  return transaction(async client => {
    await requireMember(client, actorId, true);
    const { issues, items, digest, pipeline } = await review(client, actorId, input, contacts);
    if (issues.length) return { id: null, items, issues };
    await client.query(`DELETE FROM crm_deal_imports WHERE committed_at IS NULL AND created_at < now() - interval '30 minutes'`);
    const result = await client.query<{ id: string }>(`INSERT INTO crm_deal_imports
      (actor_id, file_name, pipeline_name, row_count, digest) VALUES ($1, $2, $3, $4, $5) RETURNING id`,
    [actorId, input.fileName, pipeline.name, items.length, digest]);
    return { id: result.rows[0].id, items, issues };
  });
}

// Covers changes even when another writer did not advance the application timestamp.
const fingerprint = `sha256(convert_to(to_jsonb(d)::text, 'UTF8'))`;

async function commit(actorId: string, id: string, input: DealImportInput) {
  await requireMember(db, actorId);
  const initial = await batch(db, actorId, id);
  if (initial.committed_at) return receipt(initial);
  const contacts = await resolveContacts(input);
  return transaction(async client => {
    await requireMember(client, actorId, true);
    const current = await batch(client, actorId, id, true);
    if (current.committed_at) return receipt(current);
    // Serialize imports into the same pipeline. Freeze stage rules and ownership until commit,
    // including unassigned contacts for which no record_owners row exists yet.
    await client.query('SELECT id FROM pipelines WHERE id = $1 FOR UPDATE', [input.pipelineId]);
    await client.query('SELECT id FROM pipeline_stages WHERE pipeline_id = $1 FOR SHARE', [input.pipelineId]);
    await client.query('LOCK TABLE record_owners IN SHARE MODE');
    const { issues, digest, changes } = await review(client, actorId, input, contacts);
    if (issues.length || digest !== current.digest) throw stale();
    for (const { row, deal, contact } of changes) {
      const imported = await insertImportedDeal(client, deal, contact, actorId, id);
      await client.query(`INSERT INTO crm_deal_import_rows (batch_id, row_number, deal_id, fingerprint)
        SELECT $1, $2, d.id, ${fingerprint} FROM deals d WHERE d.id = $3`, [id, row, imported.id]);
    }
    await audit(actorId, 'import', 'deal_import', id, `${changes.length} open deals`, client);
    return receipt((await client.query<BatchRow>('UPDATE crm_deal_imports SET committed_at = now() WHERE id = $1 RETURNING *', [id])).rows[0]);
  });
}

async function undo(actorId: string, id: string) {
  return transaction(async client => {
    await requireMember(client, actorId, true);
    const current = await batch(client, actorId, id, true);
    if (!current.committed_at) throw new AppError(409, 'This batch has not been imported.');
    if (current.reversed_at) return receipt(current);
    await client.query('LOCK TABLE record_owners IN SHARE MODE');
    // Lock before checking dependent records. Foreign key inserts already in progress
    // finish first and are visible to the following statement. No hard delete or cascade.
    await client.query(`SELECT d.id FROM crm_deal_import_rows r JOIN deals d ON d.id = r.deal_id
      WHERE r.batch_id = $1 ORDER BY d.id FOR UPDATE OF d`, [id]);
    const rows = await client.query<{ row_number: number; deal_id: string; safe: boolean }>(
      `SELECT r.row_number, r.deal_id, (
        d.owner_id = $2 AND d.created_by = $2 AND d.archived_at IS NULL AND r.fingerprint = ${fingerprint}
        AND NOT EXISTS (SELECT 1 FROM record_owners WHERE object = 'contact' AND record_id = d.contact_id AND owner_id <> $2)
        AND NOT EXISTS (SELECT 1 FROM tasks WHERE deal_id = d.id)
        AND NOT EXISTS (SELECT 1 FROM activities WHERE deal_id = d.id)
        AND NOT EXISTS (SELECT 1 FROM events WHERE deal_id = d.id)
        AND NOT EXISTS (SELECT 1 FROM deal_contacts WHERE deal_id = d.id)
        AND NOT EXISTS (SELECT 1 FROM deal_line_items WHERE deal_id = d.id)
        AND NOT EXISTS (SELECT 1 FROM rev_quotes WHERE deal_id = d.id)
        AND NOT EXISTS (SELECT 1 FROM rev_invoices WHERE deal_id = d.id)
        AND NOT EXISTS (SELECT 1 FROM rev_subscriptions WHERE deal_id = d.id)
        AND NOT EXISTS (SELECT 1 FROM calendar_appointments WHERE deal_id = d.id)
        AND NOT EXISTS (SELECT 1 FROM lead_qualifications WHERE converted_deal_id = d.id)
        AND NOT EXISTS (SELECT 1 FROM journey_enrolments WHERE deal_id = d.id)
        AND NOT EXISTS (SELECT 1 FROM crm_sequence_enrolments WHERE deal_id = d.id)
      ) AS safe FROM crm_deal_import_rows r JOIN deals d ON d.id = r.deal_id
      WHERE r.batch_id = $1 ORDER BY r.row_number`, [id, actorId]);
    const archive = rows.rows.filter(row => row.safe).map(row => row.deal_id);
    const skipped = rows.rows.filter(row => !row.safe).map(row => row.row_number);
    await client.query('UPDATE deals SET archived_at = now(), updated_at = now() WHERE id = ANY($1::uuid[])', [archive]);
    for (const dealId of archive) await audit(actorId, 'archive', 'deal', dealId, 'Undo import ' + id, client);
    await audit(actorId, 'undo', 'deal_import', id, `${archive.length} archived, ${skipped.length} kept`, client);
    return receipt((await client.query<BatchRow>(`UPDATE crm_deal_imports SET reversed_at = now(), skipped_rows = $2
      WHERE id = $1 RETURNING *`, [id, skipped])).rows[0]);
  });
}

export const dealImportEndpoints: Entry[] = [
  route('GET', /^sales\/imports$/, async ({ user, query }) => {
    await requireMember(db, user.id);
    const rows = await db.query<BatchRow>(`SELECT * FROM crm_deal_imports WHERE actor_id = $1 AND committed_at IS NOT NULL
      AND EXISTS (SELECT 1 FROM users WHERE id = $1 AND disabled_at IS NULL AND role IN ('marketer', 'admin'))
      ORDER BY committed_at DESC, id LIMIT 11 OFFSET $2`, [user.id, (page(query) - 1) * 10]);
    return { items: rows.rows.slice(0, 10).map(receipt), more: rows.rows.length > 10 };
  }, 'marketer'),
  route('POST', /^sales\/imports\/preview$/, async ({ user, request }) => preview(user.id, await readBody(request, requestSchema)), 'marketer'),
  route('POST', /^sales\/imports\/([0-9a-f-]{36})\/commit$/, async ({ user, request, params }) =>
    commit(user.id, uuid.parse(params[0]), await readBody(request, requestSchema)), 'marketer'),
  route('POST', /^sales\/imports\/([0-9a-f-]{36})\/undo$/, async ({ user, request, params }) => {
    await readBody(request, z.strictObject({ confirm: z.literal(true) }));
    return undo(user.id, uuid.parse(params[0]));
  }, 'marketer'),
];
