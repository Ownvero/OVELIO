// C11 and C28. Use an isolated, disposable Compose deployment. Imports and
// synthetic contacts deliberately remain for worker and restore inspection.
import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import Papa from 'papaparse';
import type { ImportPreview, ImportRun } from '../src/contracts';
import { apiClient, eventually, testEnv } from '../test/integration/client';
import { fixtureSql } from '../test/integration/database';

const env = testEnv();
if (process.argv[2] !== '--local-fixture' || !['localhost', '127.0.0.1'].includes(new URL(env.origin).hostname) ||
    !env.email.endsWith('.test') || process.env.SMTP_RELAY_HOST !== 'mailpit' || process.env.OWNVERO_CRM_TEST_PSQL) {
  throw new Error('Use --local-fixture against a disposable local Compose project with Mailpit.');
}
const admin = await apiClient(env);
const mailbox = randomUUID();
const prefix = 'load-' + mailbox.slice(0, 8);
const member = { email: prefix + '-user@example.test', password: randomBytes(32).toString('hex') };
const user = await admin.get<{ id: string }>('/settings/team', 'POST', { ...member, name: prefix, role: 'marketer' });
const rows = 100_000;
const contacts: number[] = [];
const timings: Record<string, number[]> = {};
const outcomes = { grants: 0, revocations: 0, racingForbidden: 0, racingVisible: 0, racingEmpty: 0 };
const evidence = 'Synthetic benchmark. No opt-in or delivery.';
let importsInFlight = 0;
let concurrentExports = 0;
function record(label: string, start: number) {
  (timings[label] ??= []).push(Math.round(performance.now() - start));
}
async function access(granted: boolean) {
  const start = performance.now();
  const result = await admin.get<{ members: { userId: string }[] }>('/mailboxes/' + mailbox + '/members', 'PATCH',
    { userIds: granted ? [user.id] : [] });
  assert.deepEqual(result.members.map(item => item.userId), granted ? [user.id] : []);
  outcomes[granted ? 'grants' : 'revocations']++;
  record('changeAccess', start);
}
async function read(api: typeof admin, state: 'visible' | 'denied' | 'racing') {
  if (importsInFlight) concurrentExports++;
  const start = performance.now();
  const response = await api.response('/sales/inbox/export?q=' + prefix);
  const body = await response.text();
  if (response.status === 403 && state === 'racing') {
    assert.ok(!body.includes(prefix), 'access-change refusal must not include any fixture');
    outcomes.racingForbidden++;
  } else {
    assert.equal(response.status, 200);
    assert.match(response.headers.get('content-type') ?? '', /^text\/csv/);
    const parsed = Papa.parse<string[]>(body, { skipEmptyLines: true });
    assert.deepEqual(parsed.errors, []);
    const data = parsed.data.slice(1);
    if (state === 'racing') outcomes[data.length ? 'racingVisible' : 'racingEmpty']++;
    if (state === 'visible' || (state === 'racing' && data.length)) {
      assert.equal(data.length, contacts.length);
      assert.ok(data.every(row => row[2] === prefix));
      assert.equal(data.reduce((n, row) => n + Number(row[6]), 0), rows, 'complete authorized message count');
    } else {
      assert.equal(data.length, 0, 'denied export must have no records');
      assert.ok(!body.includes(prefix), 'denied export must have no mailbox content');
    }
  }
  record(state, start);
}
async function runImport(round: number) {
  const start = performance.now();
  const draft = await admin.get<{run: ImportRun; preview: ImportPreview}>('/contacts/imports', 'POST', {
    csv: 'email,first_name\n' + prefix + '-csv-' + round + '@example.test,Test\n',
    fileName: 'concurrent-' + round + '.csv', evidence,
  });
  const path = '/contacts/imports/' + draft.run.id;
  await admin.get(path + '/start', 'POST', { mapping: draft.preview.mapping, dryRun: false, updateExisting: false, evidence });
  importsInFlight++;
  try {
    const run = await eventually('committed CSV import', () => admin.get<ImportRun>(path),
      result => result.status === 'done' || result.status === 'failed', 180_000);
    assert.deepEqual([run.status, run.created, run.errors, run.skipped], ['done', 1, 0, 0]);
    record('import', start);
  } finally {
    importsInFlight--;
  }
}
try {
  const reader = await apiClient({ ...env, ...member });
  for (let i = 0; i < 4; i++) {
    const contact = await admin.get<{ id: number }>('/contacts', 'POST', {
      email: prefix + '-' + i + '@example.test', firstName: 'Mailbox',
    });
    contacts.push(contact.id);
  }
  await fixtureSql(`
    BEGIN;
    INSERT INTO crm_mailboxes(id, user_id, provider, email, refresh_token_enc, last_synced_at)
    VALUES (:'mailbox', :'owner', 'google', :'email', 'fixture-unused', now() + interval '1 hour');
    INSERT INTO activities (mailbox_id, contact_id, type, subject, body, direction, occurred_at)
    SELECT :'mailbox', ids[1 + i % cardinality(ids)], 'email', :'prefix', 'Local benchmark',
      'inbound', now() - i * interval '1 minute'
    FROM generate_series(1, :rows) AS i, (SELECT string_to_array(:'ids', ',')::bigint[] AS ids) AS people;
    COMMIT;
  `, { mailbox, owner: admin.user.id, prefix, email: prefix + '@example.test', rows, ids: contacts.join(',') });
  const started = performance.now();
  const runReads = async () => {
    for (let round = 0; round < 10; round++) {
      await access(true);
      await Promise.all([read(reader, 'visible'), read(admin, 'visible')]);
      await Promise.all([read(reader, 'racing'), read(reader, 'racing'), access(false)]);
      await Promise.all([read(reader, 'denied'), read(admin, 'visible')]);
    }
  };
  const results = await Promise.allSettled([runReads(), runImport(1), runImport(2)]);
  for (const result of results) if (result.status === 'rejected') throw result.reason;
  assert.ok(concurrentExports > 0, 'at least one export must overlap a queued or running import');
  const latencyMs = Object.fromEntries(Object.entries(timings).map(([label, samples]) => {
    samples.sort((a, b) => a - b);
    return [label, { n: samples.length, p50: samples[Math.ceil(.5 * samples.length) - 1],
      p95: samples[Math.ceil(.95 * samples.length) - 1], max: samples.at(-1) }];
  }));
  console.log(JSON.stringify({ measuredAt: new Date(), rows, contacts: contacts.length, concurrentExports,
    elapsed: Math.round(performance.now() - started), outcomes, latencyMs }, null, 2));
} finally {
  await fixtureSql(`
    BEGIN;
    DELETE FROM activities WHERE mailbox_id = :'mailbox';
    DELETE FROM crm_mailboxes WHERE id = :'mailbox';
    DELETE FROM users WHERE id = :'member';
    COMMIT;
  `, { mailbox, member: user.id });
}
