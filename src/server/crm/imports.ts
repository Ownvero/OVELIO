// Both formats use the audience import contract. The browser converts XLSX to plain tabular data first.
// In preview only, run synchronously against the sample directory instead of the production worker.
import { z } from 'zod';
import type { User } from '@/contracts';
import {
  assertImportReady, checkImportMapping, createImportDraft, discardImport, duplicateImportRows, getImport, importIssuesCsv,
  importRecord, importRowInput, listImports, parseContactCsv, reconcileImport, startImport, undoImport, undoIssuesCsv,
} from '../audience';
import { AppError } from '../config';
import { transaction } from '../db';
import { devPreviewContacts, devPreviewSuppressed, isDevPreviewMode } from '../dev-preview';
import { upsertContact } from '../directory';
import { checkOperator, ownsContact } from './record-access';
import { confirmChange, reserveChange } from '../contact-import-changes';
import { json, readBody } from '../http';
import { page } from '../routes/shared';
import { route } from './record-route';
import type { Entry } from '../routes/shared';
import { uuid } from './shared';

const startInput = z.object({
  mapping: z.record(z.string().max(200), z.string().max(80)), dryRun: z.boolean(), updateExisting: z.boolean(), evidence: z.string().trim().max(500).optional(),
});

async function previewRun(id: string, input: z.infer<typeof startInput>, user: User) {
  await transaction(async client => {
    const current = await importRecord(id, user, client);
    assertImportReady(current);
    await checkOperator(client, user);
    await client.query('SELECT pg_advisory_xact_lock(64337002)');
    const parsed = parseContactCsv(current.csv);
    checkImportMapping(input.mapping, parsed.headers, []);
    const duplicates = duplicateImportRows(parsed, input.mapping);
    const column = parsed.headers.find(header => input.mapping[header] === 'email')!;
    const evidence = input.evidence || current.evidence || undefined;
    await client.query('DELETE FROM contact_import_issues WHERE import_id = $1', [id]);
    const counts = { created: 0, updated: 0, skipped: 0, errors: 0 };
    for (const [index, row] of parsed.rows.entries()) {
      const email = (row[column] ?? '').trim().toLowerCase();
      const issue = async (outcome: 'skipped' | 'error', message: string) => {
        counts[outcome === 'skipped' ? 'skipped' : 'errors']++;
        await client.query('INSERT INTO contact_import_issues (import_id, row_number, outcome, email, message) VALUES ($1, $2, $3, $4, $5)',
          [id, index + 2, outcome, email.slice(0, 254), message]);
      };
      try {
        if (parsed.malformed.has(index)) { await issue('error', 'Column count does not match the header.'); continue; }
        const duplicate = duplicates.get(index);
        if (duplicate) { await issue('skipped', duplicate.message); continue; }
        const fields = importRowInput(row, { mapping: input.mapping, evidence });
        const consent = fields.consent === 'opted_in' ? fields.consent : undefined;
        if (consent && !fields.evidence) { await issue('error', 'Record where and when the contact consented.'); continue; }
        const existing = devPreviewContacts().find(item => item.email === email);
        if (existing && !await ownsContact(client, user, existing.id)) { await issue('error', 'You cannot change this contact.'); continue; }
        if (existing && !input.updateExisting) { await issue('skipped', 'This contact already exists, so it was left as it is.'); continue; }
        if (consent && (existing?.suppressed || devPreviewSuppressed(email))) { await issue('error', 'This email address is suppressed.'); continue; }
        if (consent && existing?.consent === 'unknown' && existing.consentHistory?.length) { await issue('error', 'Record fresh consent outside the import.'); continue; }
        if (!input.dryRun) {
          const prior = existing?.consent;
          const plan = await reserveChange(client, { id, row: index + 2, actor: user }, existing ?? null, fields);
          const { contact } = await upsertContact({ ...fields, email, consent, source: 'Contact import' });
          const saved = devPreviewContacts().find(item => item.id === contact.id)!;
          const granted = prior !== 'opted_in' && saved.consent === 'opted_in' ? saved.consentHistory?.at(-1)?.id : undefined;
          await confirmChange(client, plan, saved, granted);
        }
        counts[existing ? 'updated' : 'created']++;
      } catch (error) {
        await issue('error', error instanceof AppError ? error.message : 'Check the email and field lengths.');
      }
    }
    await client.query(
      `UPDATE contact_imports SET status = 'done', dry_run = $2, mapping = $3, update_existing = $4, processed = total, created = $5, updated = $6,
         skipped = $7, errors = $8, started_by = $9, started_at = now(), finished_at = now(), csv = CASE WHEN $2 THEN csv ELSE '' END WHERE id = $1`,
      [id, input.dryRun, JSON.stringify(input.mapping), input.updateExisting, counts.created, counts.updated, counts.skipped, counts.errors, user.id],
    );
  });
  return getImport(id, user);
}

export const importEndpoints: Entry[] = [
  route('GET', /^crm\/imports$/, async ({ user, query }) => listImports(user, page(query)), 'marketer'),
  route('GET', /^crm\/imports\/([0-9a-f-]{36})\/undo\/issues$/, async ({ params, user }) =>
    new Response(await undoIssuesCsv(uuid.parse(params[0]), user), { headers: { 'Content-Type': 'text/csv; charset=utf-8', 'Cache-Control': 'no-store' } }), 'marketer'),
  route('GET', /^crm\/imports\/([0-9a-f-]{36})\/undo$/, async ({ params, user }) =>
    undoImport(uuid.parse(params[0]), user), 'marketer'),
  route('POST', /^crm\/imports\/([0-9a-f-]{36})\/undo\/reconcile$/, async ({ request, params, user }) => {
    const input = await readBody(request, z.strictObject({
      row: z.number().int().min(2).max(200001), contactId: z.number().int().positive(), confirm: z.literal(true),
    }));
    return reconcileImport(uuid.parse(params[0]), user, input.row, input.contactId);
  }, 'marketer'),
  route('POST', /^crm\/imports\/([0-9a-f-]{36})\/undo$/, async ({ request, params, user }) => {
    const { confirm } = await readBody(request, z.object({ confirm: z.boolean().optional() }));
    if (!confirm) throw new AppError(400, 'Confirm the import reversal before proceeding.');
    return undoImport(uuid.parse(params[0]), user, true);
  }, 'marketer'),
  route('POST', /^crm\/imports$/, async ({ request, user }) => {
    const body = await readBody(request, z.object({ csv: z.string().min(1).max(25_000_000), fileName: z.string().trim().max(200).optional(), evidence: z.string().trim().max(500).optional() }), 26_000_000);
    return json(await createImportDraft(body.csv, body.fileName ?? 'contacts.csv', user.id, body.evidence, isDevPreviewMode()), 201);
  }, 'marketer'),
  route('POST', /^crm\/imports\/([0-9a-f-]{36})\/start$/, async ({ request, params, user }) => {
    const input = await readBody(request, startInput);
    const run = isDevPreviewMode() ? previewRun : startImport;
    return json(await run(uuid.parse(params[0]), input, user), 202);
  }, 'marketer'),
  route('GET', /^crm\/imports\/([0-9a-f-]{36})$/, async ({ params, user }) => getImport(uuid.parse(params[0]), user), 'marketer'),
  route('GET', /^crm\/imports\/([0-9a-f-]{36})\/issues$/, async ({ params, user }) =>
    new Response(await importIssuesCsv(uuid.parse(params[0]), user), { headers: { 'Content-Type': 'text/csv; charset=utf-8', 'Cache-Control': 'no-store' } }), 'marketer'),
  route('DELETE', /^crm\/imports\/([0-9a-f-]{36})$/, async ({ params, user }) => {
    await discardImport(uuid.parse(params[0]), user.id);
    return new Response(null, { status: 204 });
  }, 'marketer'),
];
