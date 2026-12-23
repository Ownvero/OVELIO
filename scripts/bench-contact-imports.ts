// Disposable native PostgreSQL only. Engine latency here is synthetic.
// See docs/release/IMPORTS.md for guardrails, scope and a reproduction command.
import assert from 'node:assert/strict';
import { mock } from 'node:test';
import { setTimeout as wait } from 'node:timers/promises';
import type { Contact, ContactInput } from '../src/contracts';
import { createImportDraft, getImport, propagateSuppression, receiveSuppression, runContactImport, startImport } from '../src/server/audience';
import { loadPage } from '../src/server/contact-import-run';
import { db } from '../src/server/db';
import { emailKey } from '../src/server/config';
import { claimJob, finishJob } from '../src/server/jobs';
import { listmonk } from '../src/server/listmonk';
import { mautic } from '../src/server/mautic';

const url = new URL(process.env.DATABASE_URL || '');
assert.equal(process.env.OWNVERO_CRM_IMPORT_BENCH, 'synthetic');
const ci = process.env.GITHUB_ACTIONS === 'true';
if (ci) {
  assert.equal(url.href, 'postgresql://ownvero_crm:bench-only@127.0.0.1:5432/bulk');
} else {
  assert.equal(url.hostname, 'localhost');
  assert.equal(url.pathname, '/bulk');
  assert.deepEqual([...url.searchParams.keys()], ['host']);
  assert.match(url.searchParams.get('host') ?? '', /^\/tmp\/ov-import\.[a-zA-Z0-9]+$/);
}
assert.ok(process.env.CONTACT_HMAC_KEY && !process.env.MAUTIC_URL && !process.env.LISTMONK_URL);
assert.ok(!process.env.OWNVERO_CRM_DEV_PREVIEW && !process.env.OWNVERO_CRM_PREVIEW_DB && !process.env.VERCEL);
const ms = (n: number) => Math.round(n * 10) / 10;
const stats = (times: number[]) => {
  const sorted = [...times].sort((a,b) => a-b);
  const pct = (p: number) => ms(sorted[Math.ceil(p * times.length) - 1]);
  return { n: times.length, p50: pct(.5), p95: pct(.95), max: pct(1) };
};

const contacts = new Map<number, Contact>();
const seen = new Set<string>();
const withdrawals = new Set<number>();
const single = new Map<string, number>();
const submission = new Map<number, number>();
const completion: number[] = [];
const suppressions: number[] = [];
let created = 0;
let claims = 0;
const bulkFinished = new Set<string>();
let submitting = true;
const size = 1_000;
const series = 4;
const pulses = 60;
const interval = 750;
const sample = (id: number, email: string): Contact =>
  ({ id, email, firstName: 'Sample', lastName: '', company: '', tags: [], points: 0, suppressed: false, createdAt: null, updatedAt: null });

try {
  const meta = (await db.query(`SELECT current_database() AS name, version(),inet_server_addr() AS ip,
    (SELECT count(*)::int FROM schema_migrations) AS migrations, (SELECT count(*)::int FROM users) AS people,
    (SELECT count(*)::int FROM jobs) AS jobs, (SELECT count(*)::int FROM contact_imports) AS uploads,
    (SELECT count(*)::int FROM contact_state) AS contacts`)).rows[0];
  assert.equal(meta.ip !== null, ci);
  assert.deepEqual([meta.name, meta.people, meta.jobs, meta.uploads, meta.contacts], ['bulk',1,0,0,0]);
  const owner = (await db.query("SELECT id FROM users WHERE email='owner@example.test' AND role='admin'")).rows[0].id;
  const actor = { id: owner, role: 'admin' as const };
  mock.method(globalThis, 'fetch', async () => { throw new Error('External IO forbidden'); });
  mock.method(mautic, 'fields', async () => []);
  mock.method(mautic, 'findContact', async () => { await wait(3); return null; });
  mock.method(mautic, 'createContact', async (input: ContactInput) => {
    assert.ok(!seen.has(input.email));
    seen.add(input.email);
    await wait(4);
    const row = sample(++created, input.email);
    contacts.set(created, row);
    return row;
  });
  mock.method(mautic, 'contact', async (id: number) => contacts.get(id));
  mock.method(mautic, 'setSuppressed', async (id: number) => { withdrawals.add(id); });
  mock.method(listmonk, 'findSubscriber', async () => null);
  const submit = async (rows: string[]) => {
    const { run, preview } = await createImportDraft(['email', ...rows].join('\n'), 'synthetic.csv', owner);
    await startImport(run.id, { mapping: preview.mapping, updateExisting: true, dryRun: false }, actor);
    return run.id;
  };

  // Shape a six-figure upload, inspect independent pages and intentionally
  // retire its grant before the first dispatch. This is an ingestion test.
  const bigStart = performance.now();
  const large = Array.from({ length: 100_000 }, (_, i) => 'large-' + i + '@example.test');
  large[99_999] = large[0];
  const big = await submit(large);
  const stageMs = ms(performance.now() - bigStart);
  const staged = await claimJob('bulk');
  assert.ok(staged?.kind === 'contact_import' && staged.payload.runId);
  const last = await loadPage(db, { id: big, runId: staged.payload.runId }, 99_999, { email: 'email' });
  assert.match(last.duplicates.get(199)!.message, /row 2/);
  await db.query('UPDATE users SET access_version=access_version+1 WHERE id=$1', [owner]);
  await runContactImport(big, Date.now, staged);
  await finishJob(staged);
  assert.equal((await getImport(big, actor)).status, 'failed');
  assert.equal(created, 0);

  for (let i = 1; i <= pulses; i++) {
    const id = 500_000 + i;
    const email = 'stop-' + i + '@example.test';
    contacts.set(id, sample(id, email));
    await db.query(`INSERT INTO contact_state(contact_id,email_key,consent) VALUES($1,$2,'unknown')`,
      [id, emailKey(email)]);
  }
  const start = performance.now();
  const batches: string[] = [];
  for (let i = 0; i < series; i++) batches.push(await submit(
    Array.from({ length: size }, (_, n) => 'batch-' + i + '-' + n + '@example.test')));
  const stale = await claimJob('bulk');
  assert.ok(stale?.kind === 'contact_import');
  await db.query("UPDATE jobs SET locked_at=now()-interval '11 minutes' WHERE id=$1", [stale.id]);
  const recovered = await claimJob('bulk');
  assert.ok(recovered?.kind === 'contact_import' && recovered.id === stale.id && recovered.lease_id !== stale.lease_id);
  await runContactImport(stale.payload.importId, Date.now, stale);
  await finishJob(stale);
  assert.equal(created, 0);
  await runContactImport(recovered.payload.importId, Date.now, recovered);
  await finishJob(recovered);

  const submitSmall = async () => {
    for (let i = 1; i <= pulses; i++) {
      const at = performance.now();
      const short = await submit(['one-' + i + '@example.test']);
      single.set(short, at);
      submission.set(500_000 + i, performance.now());
      await receiveSuppression('stop-' + i + '@example.test', 'unsubscribe', 'Synthetic withdrawal');
      await wait(interval);
    }
    submitting = false;
  };
  const consume = async (lane?: 'bulk' | 'interactive') => {
    let turn = 0;
    while (submitting || bulkFinished.size < series || completion.length < pulses || suppressions.length < pulses) {
      assert.ok(performance.now() - start < 600_000, 'Workload did not drain in ten minutes');
      const job = await claimJob(lane ?? turn++);
      if (!job) { await wait(interval); continue; }
      claims++;
      if (job.kind === 'contact_import') {
        const id = job.payload.importId;
        await runContactImport(id, Date.now, job, lane === 'bulk' ? 2 : 1);
        await finishJob(job);
        const run = await getImport(id, actor);
        assert.equal(run.errors, 0);
        if (run.status === 'done') {
          if (batches.includes(id)) { assert.equal(run.created, size); bulkFinished.add(id); }
          else completion.push(performance.now() - single.get(id)!);
        }
      } else {
        assert.equal(job.kind, 'suppress');
        await propagateSuppression(job.payload.contactId, job.payload.reason);
        await finishJob(job);
        suppressions.push(performance.now() - submission.get(job.payload.contactId)!);
      }
    }
  };
  await Promise.all([submitSmall(), consume('interactive'), consume('interactive'), consume('bulk'), consume()]);
  const final = (await db.query(`SELECT (SELECT count(*)::int FROM jobs WHERE status<>'done') AS outstanding,
    (SELECT count(*)::int FROM contact_import_pages) AS pages,
    (SELECT count(*)::int FROM contact_import_changes WHERE applied_at IS NOT NULL) AS journal`)).rows[0];
  assert.equal(created, series * size + pulses);
  assert.equal(withdrawals.size, pulses);
  assert.deepEqual([final.outstanding, final.pages, final.journal], [0, 0, created]);
  console.log(JSON.stringify({
    scope: 'PostgreSQL queue, worker services and journal. Synthetic engines. No HTTP server, real engines or email.',
    postgres: meta.version, migrations: meta.migrations,
    intakeOnly: { rows: large.length, stageMs, duplicateAcrossPages: true, revokedBeforeWrite: true },
    bulk: { batches: series, rowsPerBatch: size, recoveredLeases: 1 },
    elapsedMs: ms(performance.now() - start), intervalMs: interval, claims, confirmedRows: created,
    interactiveMs: stats(completion), suppressionMs: stats(suppressions), ...final,
  }, null, 2));
  assert.ok(stageMs <= 20_000, '100,000-row intake exceeded 20 s.');
  assert.ok(stats(completion).p95 <= 5000, 'Short upload p95 exceeded 5 s.');
  assert.ok(stats(suppressions).p95 <= 3000, 'Suppression p95 exceeded 3 s.');
  assert.ok(performance.now() - start <= 360_000, 'Queue did not drain within 6 minutes.');
} finally {
  mock.restoreAll();
  await db.close();
}
