import assert from 'node:assert/strict';
import { after, before, mock, test } from 'node:test';
import type { Contact, ContactInput } from '../../src/contracts';
import {
  checkRecipient, createImportDraft, getImport, importIssuesCsv, listImports, runContactImport, saveContact, startImport,
  undoImport, undoIssuesCsv,
} from '../../src/server/audience';
import { db } from '../../src/server/db';
import { emailKey } from '../../src/server/config';
import { listmonk } from '../../src/server/listmonk';
import { mautic } from '../../src/server/mautic';
import { maintainJobs } from '../../src/server/jobs';

process.env.OWNVERO_CRM_EMBEDDED_DB = 'true';
delete process.env.OWNVERO_CRM_DEV_PREVIEW;
delete process.env.VERCEL;
delete process.env.DATABASE_URL;

const operator = { id: '10000000-0000-4000-8000-000000000001', role: 'marketer' as const };
const admin = { id: '10000000-0000-4000-8000-000000000002', role: 'admin' as const };
const records: Contact[] = [];
const blocked = new Set<string>();
const writes: ContactInput[] = [];
const lost = new Set<string>();

// Real migrations, SQL, permissions, import worker and suppression logic. Engine
// boundaries are fixtures. test/integration/continuation.test.ts exercises HTTP.
before(async () => {
  await db.query(`INSERT INTO users (id,email,name,role,password_hash) VALUES
    ($1,'operator@example.test','Operator','marketer','disabled'), ($2,'admin@example.test','Admin','admin','disabled')`, [operator.id, admin.id]);
  mock.method(mautic, 'fields', async () => [{ alias: 'membership', label: 'Membership', published: true }]);
  mock.method(mautic, 'checkContactFields', async () => {});
  mock.method(mautic, 'findContact', async (email: string) => structuredClone(records.find(row => row.email === email) ?? null));
  mock.method(mautic, 'contact', async (id: number) => structuredClone(records.find(row => row.id === id)));
  mock.method(mautic, 'createContact', async (input: ContactInput) => {
    writes.push(input);
    const contact = {
      id: records.length + 10, email: input.email, firstName: input.firstName ?? '', lastName: input.lastName ?? '',
      company: input.company ?? '', suppressed: false, tags: input.tags ?? [], points: 0, createdAt: null, updatedAt: null,
    };
    records.push(contact);
    if (lost.has(input.email)) throw new Error('Simulated transport interruption after creation');
    return structuredClone(contact);
  });
  mock.method(mautic, 'updateContact', async (id: number, input: ContactInput) => {
    writes.push(input);
    const found = records.find(row => row.id === id)!;
    const customFields = { ...found.customFields, ...input.customFields };
    Object.assign(found, Object.fromEntries(Object.entries(input).filter(([, value]) => value !== undefined)), { customFields });
    return structuredClone(found);
  });
  mock.method(listmonk, 'findSubscriber', async (email: string) => blocked.has(email)
    ? { email, id: 20, blocked: false, lists: [{ id: 7, status: 'unsubscribed' }] } : null);
});
after(async () => { mock.restoreAll(); await db.close(); });

async function prepare(csv: string, dryRun = false) {
  const { run, preview } = await createImportDraft(csv, 'people.csv', operator.id, 'Signup 2026-12-01');
  await startImport(run.id, { mapping: preview.mapping, dryRun, updateExisting: true }, operator);
  return run.id;
}
async function run(csv: string, dryRun = false) {
  const id = await prepare(csv, dryRun);
  await runContactImport(id);
  return getImport(id, operator);
}

test('C15 worker captures real after-images and undo restores mapped custom fields without reviving an upstream unsubscribe', async () => {
  const email = 'undo-existing@example.test';
  const person = await mautic.createContact({ email, firstName: 'First' });
  await mautic.updateContact(person.id, { email, customFields: { membership: 'old', other: 'preserve' } });
  const batch = await run('email,first_name,membership,consent\n' + email + ',New,upgrade,opted_in');
  assert.deepEqual([batch.updated, batch.errors], [1, 0], await importIssuesCsv(batch.id, operator));
  assert.equal(await checkRecipient(email), true);
  await mautic.updateContact(person.id, { email, firstName: 'Later' });
  blocked.add(email);
  const outcome = await undoImport(batch.id, operator, true);
  assert.deepEqual([outcome.reviewed, outcome.conflicts, outcome.restoredFields, outcome.withdrawn], [1, 1, 1, 0]);
  assert.deepEqual(writes.at(-1), { email, customFields: { membership: 'old' } });
  assert.deepEqual((await mautic.contact(person.id)).customFields, { membership: 'old', other: 'preserve' });
  assert.match(await undoIssuesCsv(batch.id, operator), /2,firstName/);
  blocked.delete(email);
  assert.equal(await checkRecipient(email), false);
  assert.equal((await run('email,consent\n' + email + ',opted_in')).errors, 1);
});

test('C15 only the current grant from this file is suppressed. Existing consent survives a profile update', async () => {
  const address = 'opt-in@example.test';
  const created = await run('email,first_name,consent\n' + address + ',Original,opted_in');
  assert.equal(await checkRecipient(address), true);
  const update = await run('email,first_name,consent\n' + address + ',New,opted_in');
  const later = await undoImport(update.id, operator, true);
  assert.equal(later.withdrawn, 0);
  assert.equal(await checkRecipient(address), true);
  const prior = await undoImport(created.id, operator, true);
  assert.equal(prior.withdrawn, 1);
  assert.equal(prior.conflicts, 1, 'later ownership of the field wins even when the value matches again');
  assert.equal((await mautic.findContact(address))?.firstName, 'Original');
  assert.equal(await checkRecipient(address), false);
  assert.equal((await run('email,consent\n' + address + ',opted_in')).errors, 1);
});

test('C15 worker rejects upstream unsubscribes and local withdrawal history before granting consent', async () => {
  const address = 'native-unsubscribe@example.test';
  blocked.add(address);
  const before = writes.length;
  for (const dryRun of [true, false]) {
    const result = await run('email,consent\n' + address + ',opted_in', dryRun);
    assert.equal(result.errors, 1);
    assert.match(await importIssuesCsv(result.id, operator), /suppressed/);
  }
  assert.equal((await listImports(operator, 1)).filter(row => row.errors > 0).length, 0);
  blocked.delete(address);
  await db.query("INSERT INTO consent_events (contact_id,email_key,action,evidence) VALUES (111,$1,'unsuppressed','Manual removal')", [emailKey(address)]);
  assert.equal((await run('email,consent\n' + address + ',opted_in')).errors, 1);
  assert.equal(writes.length, before);
});

test('A13 stale role, disabled membership, moved ownership, concurrent undo and expiry fail closed', async () => {
  const csv = 'email,first_name\nchanged-owner@example.test,Name';
  const id = await prepare(csv);
  const before = writes.length;
  await db.query("UPDATE users SET role = 'analyst' WHERE id = $1", [operator.id]);
  await runContactImport(id);
  assert.equal(writes.length, before);
  assert.equal((await getImport(id, admin)).status, 'failed');
  await assert.rejects(getImport(id, operator), { status: 404 });
  await db.query("UPDATE users SET role = 'marketer' WHERE id = $1", [operator.id]);
  const batch = await run(csv);
  assert.equal(batch.created, 1);
  assert.equal((await listImports(operator, 1))[0].id, batch.id);
  await db.query('UPDATE users SET disabled_at = now() WHERE id = $1', [operator.id]);
  await assert.rejects(undoImport(batch.id, operator, true), { status: 404 });
  assert.deepEqual(await listImports(operator, 1), []);
  await db.query('UPDATE users SET disabled_at = NULL WHERE id = $1', [operator.id]);
  const person = await mautic.findContact('changed-owner@example.test');
  await db.query("INSERT INTO record_owners (object,record_id,owner_id) VALUES ('contact',$1,$2)", [person!.id, admin.id]);
  const results = await Promise.all([undoImport(batch.id, operator, true), undoImport(batch.id, operator, true)]);
  assert.ok(results.every(row => row.conflicts === 1 && row.reviewed === 1 && row.restoredFields === 0));
  assert.equal((await run(csv)).errors, 1);
  assert.equal(writes.length, before + 1);
  await db.query("UPDATE contact_imports SET finished_at = now() - interval '8 days' WHERE id = $1", [batch.id]);
  await assert.rejects(undoImport(batch.id, admin, true), { status: 409 });
  await maintainJobs();
  assert.equal((await db.query('SELECT * FROM contact_import_changes WHERE import_id = $1', [batch.id])).rows.length, 0);
});

test('C15 unacknowledged remote creates are reported without replay, even after a worker restart', async () => {
  const email = 'interrupted@example.test';
  lost.add(email);
  const before = writes.length;
  const batch = await run('email,first_name\n' + email + ',Name');
  assert.equal(batch.errors, 1);
  assert.equal((await undoImport(batch.id, operator, true)).uncertain, 1);
  await db.query("UPDATE contact_imports SET status = 'running', processed = 0, csv = $1 WHERE id = $2", ['email,first_name\n' + email + ',Name', batch.id]);
  await runContactImport(batch.id);
  assert.equal(writes.length, before + 1);
  assert.match(await importIssuesCsv(batch.id, operator), /needs review/);
});

test('C15 fresh consent recorded outside the import supersedes the grant being undone', async () => {
  const email = 'fresh-consent@example.test';
  const batch = await run('email,consent\n' + email + ',opted_in');
  await saveContact({ email, consent: 'opted_in', evidence: 'New in-person grant' });
  const review = await undoImport(batch.id, operator, true);
  assert.equal(review.withdrawn, 0);
  assert.equal(await checkRecipient(email), true);
});

test('C15-11 a demotion followed by reinstatement never revives an existing upload', async () => {
  const id = await prepare('email\nretired-grant@example.test');
  const before = writes.length;
  await db.query("UPDATE users SET role='analyst' WHERE id=$1", [operator.id]);
  await db.query("UPDATE users SET role='marketer' WHERE id=$1", [operator.id]);
  await runContactImport(id);
  assert.equal((await getImport(id, operator)).status, 'failed');
  assert.equal(writes.length, before);
});

test('C28-04 released and reclaimed leases protect dispatch, checkpoints and bounded turns across stored pages', async () => {
  const { claimJob, finishJob } = await import('../../src/server/jobs');
  await db.query('DELETE FROM jobs');
  const data = Array.from({ length: 503 }, (_, i) => 'bad' + i);
  data[0] = 'first-row@example.test';
  data[501] = 'FIRST-row@example.test';
  const id = await prepare(['email', ...data].join('\n'));
  const countPages = async () => (await db.query('SELECT count(*)::int AS n FROM contact_import_pages WHERE import_id=$1', [id])).rows[0].n;
  assert.ok(await countPages() > 1);
  const before = writes.length;
  const stale = await claimJob('bulk');
  assert.ok(stale?.kind === 'contact_import');
  await db.query("UPDATE jobs SET locked_at=now()-interval '11 minutes' WHERE id=$1", [stale.id]);
  let job = await claimJob('bulk');
  assert.ok(job?.kind === 'contact_import');
  await runContactImport(id, Date.now, stale);
  assert.equal(writes.length, before);
  assert.equal((await getImport(id, operator)).processed, 0);
  await runContactImport(id, () => 0, job, 2);
  await finishJob(job);
  const part = await getImport(id, operator);
  assert.equal(part.processed, 40);
  await db.query("UPDATE contact_imports SET csv='broken source' WHERE id=$1", [id]);
  for (let i = 0; i < 20; i++) {
    job = await claimJob('bulk');
    if (!job) break;
    assert.ok(job.kind === 'contact_import');
    await runContactImport(id, () => 0, job, 2);
    await finishJob(job);
  }
  const end = await getImport(id, operator);
  assert.deepEqual([end.status, end.created, end.errors, end.skipped, end.processed], ['done', 1, 501, 1, 503]);
  assert.equal(writes.length, before + 1);
  assert.equal(await countPages(), 0);
  assert.match(await importIssuesCsv(id, operator), /Duplicate email in this upload. See row 2/);
});

test('C15-12 manual confirmation reconciles only the independently matched row, carries withdrawals and grants no opt-in', async () => {
  const { reconcileImport } = await import('../../src/server/audience');
  const email = 'lost-consent@example.test';
  lost.add(email);
  const batch = await run('email,first_name,consent\n' + email + ',Saved,opted_in');
  const contact = (await mautic.findContact(email))!;
  assert.equal((await undoImport(batch.id, operator)).uncertain, 1);
  await assert.rejects(reconcileImport(batch.id, operator, 2, contact.id - 1), { status: 409 });
  await mautic.updateContact(contact.id, { email, firstName: 'Later' });
  await assert.rejects(reconcileImport(batch.id, operator, 2, contact.id), { status: 409 });
  await mautic.updateContact(contact.id, { email, firstName: 'Saved' });
  blocked.add(email);
  const before = writes.length;
  const review = await reconcileImport(batch.id, operator, 2, contact.id);
  assert.deepEqual([review.uncertain, review.pending, review.granted], [0, 1, 0]);
  assert.equal((await reconcileImport(batch.id, operator, 2, contact.id)).pending, 1);
  assert.equal(writes.length, before);
  assert.equal((await db.query('SELECT reason FROM suppressions WHERE email_key=$1', [emailKey(email)])).rows[0]?.reason, 'unsubscribe');
  assert.equal((await undoImport(batch.id, operator, true)).restoredFields, 1);
  assert.equal((await mautic.contact(contact.id)).firstName, '');
  assert.equal(await checkRecipient(email), false);
});

test('C15-13 an earlier manual suppression cannot defeat an erasure tombstone on reimport', async () => {
  const { receiveSuppression } = await import('../../src/server/audience');
  const email = 'erased-after-manual@example.test';
  await receiveSuppression(email, 'manual', 'Do not contact');
  await receiveSuppression(email, 'erasure', 'Erased');
  const before = writes.length;
  const batch = await run('email,first_name\n' + email + ',No');
  assert.equal(batch.errors, 1);
  assert.equal(writes.length, before);
});

test('C28-05 elapsed budget yields after a single active group and terminal failure retains a reviewable journal', async () => {
  const { claimJob, finishJob, retryDeadJob } = await import('../../src/server/jobs');
  await db.query('DELETE FROM jobs');
  const id = await prepare('email,first_name\n' + Array.from({ length: 45 }, (_, n) => 'budget-' + n + '@example.test,Person').join('\n'));
  const job = await claimJob('bulk');
  assert.ok(job?.kind === 'contact_import');
  let now = 0;
  await runContactImport(id, () => now += 2_001, job, 2);
  assert.equal((await getImport(id, operator)).processed, 2);
  await db.query("UPDATE jobs SET attempts=7 WHERE id=$1", [job.id]);
  const final = await claimJob('bulk');
  assert.ok(final?.kind === 'contact_import');
  await finishJob(final, new Error('Simulated outage'));
  const failed = await getImport(id, operator);
  assert.deepEqual([failed.created, failed.processed, failed.status], [2, 2, 'failed']);
  assert.equal((await undoImport(id, operator)).pending, 2);
  await assert.rejects(retryDeadJob(final.id), { status: 404 });
  assert.equal((await db.query('SELECT 1 FROM contact_import_pages WHERE import_id=$1', [id])).rowCount, 0);
});

test('C15-14 a real import remembers an observed withdrawal even after the upstream flag disappears', async () => {
  const email = 'recent-withdrawal@example.test';
  await run('email,consent\n' + email + ',opted_in');
  blocked.add(email);
  await run('email,consent\n' + email + ',opted_in', true);
  const local = async () => (await db.query('SELECT 1 FROM suppressions WHERE email_key=$1', [emailKey(email)])).rowCount;
  assert.equal(await local(), 0, 'The dry run must not mutate local consent.');
  const result = await run('email,consent\n' + email + ',opted_in');
  assert.equal(result.errors, 1);
  assert.equal(await local(), 1);
  blocked.delete(email);
  assert.equal(await checkRecipient(email), false);
});

test('C15-15 changing and restoring user authority during an engine lookup fences the write', async t => {
  const id = await prepare('email\nchanging-authority@example.test');
  const before = writes.length;
  t.mock.method(mautic, 'findContact', async () => {
    await db.query('UPDATE users SET access_version=access_version+1 WHERE id=$1', [operator.id]);
    return null;
  }, { times: 1 });
  await runContactImport(id);
  assert.equal((await getImport(id, operator)).status, 'failed');
  assert.equal(writes.length, before);
});

test('C15-16 a lost acknowledgement during undo cannot roll back withdrawal or replay an already restored field', async t => {
  const email = 'interrupted-undo@example.test';
  const result = await run('email,first_name,consent\n' + email + ',Imported,opted_in');
  const before = writes.length;
  const patch = mautic.updateContact;
  t.mock.method(mautic, 'updateContact', async (id: number, input: ContactInput) => {
    await patch(id, input);
    throw new Error('Lost response');
  }, { times: 1 });
  await assert.rejects(undoImport(result.id, operator, true), { status: 409 });
  assert.equal(await checkRecipient(email), false);
  assert.match(await undoIssuesCsv(result.id, operator), /Unconfirmed undo/);
  const retry = await undoImport(result.id, operator, true);
  assert.deepEqual([retry.withdrawn, retry.reviewed, retry.pending], [1, 1, 0]);
  assert.equal(writes.length, before + 1);
  assert.equal((await mautic.findContact(email))?.firstName, '');
});

test('C28-06 recovery after the final full page checkpoint needs no more source rows', async () => {
  const id = await prepare(['email', ...Array.from({ length: 200 }, (_, i) => 'bad' + i)].join('\n'));
  await db.query("UPDATE contact_imports SET status='running', processed=total, errors=total WHERE id=$1", [id]);
  await runContactImport(id);
  const done = await getImport(id, operator);
  assert.deepEqual([done.status, done.errors, done.processed], ['done', 200, 200]);
  assert.equal((await db.query('SELECT 1 FROM contact_import_pages WHERE import_id=$1', [id])).rowCount, 0);
});

test('C15-17 upgrade maintenance retires orphaned legacy imports without touching current uploads', async () => {
  const legacy = await prepare('email\nlegacy-abandoned@example.test\nsecond@example.test');
  const current = await prepare('email\nactive@example.test');
  const before = writes.length;
  await db.query("UPDATE contact_imports SET status='running', created=1, processed=1, run_id=NULL, started_access_version=NULL WHERE id=$1", [legacy]);
  await db.query("DELETE FROM jobs WHERE payload->>'importId'=$1", [legacy]);
  await maintainJobs();
  const stopped = await getImport(legacy, operator);
  assert.deepEqual([stopped.status, stopped.created, stopped.processed], ['failed', 1, 1]);
  assert.equal((await db.query('SELECT csv FROM contact_imports WHERE id=$1', [legacy])).rows[0].csv, '');
  assert.equal((await getImport(current, operator)).status, 'queued');
  assert.equal(writes.length, before);
});
