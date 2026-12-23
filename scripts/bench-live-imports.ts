import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import type { ImportPreview, ImportRun } from '../src/contracts';
import { type apiClient, eventually, testEnv } from '../test/integration/client';
import { fixtureSql } from '../test/integration/database';

// Invoked only by the controlled engine fixture. Retain synthetic contacts so
// that delayed reconciliation can finish in the same disposable deployment.
export async function liveImports(api: Awaited<ReturnType<typeof apiClient>>) {
  const env = testEnv();
  if (process.argv[2] !== '--local-fixture' || !['localhost', '127.0.0.1'].includes(new URL(env.origin).hostname) ||
      !env.email.endsWith('.test') || process.env.SMTP_RELAY_HOST !== 'mailpit' || process.env.OWNVERO_CRM_TEST_PSQL) {
    throw new Error('Use --local-fixture against a disposable local Compose project with Mailpit.');
  }

  const prefix = 'mixed-' + randomUUID().slice(0, 8) + '-';
  const evidence = 'Synthetic load, no opt-in or delivery.';
  const startedAt = new Date();
  const started = performance.now();
  const batches = 6;
  const size = 4;
  const intervalMs = 20_000;
  const failures: string[] = [];
  const submitted: number[] = [];
  async function ingest(i: number) {
    await delay(Math.floor(i / size) * intervalMs);
    submitted[i] = Math.round(performance.now() - started);
    const draft = await api.get<{run: ImportRun; preview: ImportPreview}>('/contacts/imports', 'POST', {
      csv: 'email,first_name\n' + prefix + i + '@example.test,Test\n',
      fileName: prefix + i + '.csv', evidence,
    });
    const path = '/contacts/imports/' + draft.run.id;
    await api.get(path + '/start', 'POST', { mapping: draft.preview.mapping, dryRun: false, updateExisting: false, evidence });
    const run = await eventually('committed CSV import', () => api.get<ImportRun>(path),
      result => result.status === 'done' || result.status === 'failed', 180_000);
    assert.deepEqual([run.status, run.created, run.errors, run.skipped], ['done', 1, 0, 0]);
    return Math.round(performance.now() - started - submitted[i]);
  }
  const results = await Promise.allSettled(Array.from({length: batches * size}, (_, i) => ingest(i)));
  const durationMs = Math.round(performance.now() - started);
  const finished: number[] = [];
  for (const result of results) {
    if (result.status === 'fulfilled') finished.push(result.value);
    else failures.push(result.reason instanceof Error ? result.reason.name : 'Error');
  }
  const details = JSON.parse(await fixtureSql(`
    WITH samples AS (
      SELECT i.status, extract(epoch from i.started_at - i.created_at)*1000 AS wait,
        extract(epoch from i.finished_at - i.started_at)*1000 AS service
      FROM contact_imports i
      WHERE i.file_name LIKE :'prefix' || '%'
    ), other AS (
      SELECT kind, status, count(*) AS n FROM jobs
      WHERE kind <> 'contact_import' AND finished_at >= :'start'::timestamptz GROUP BY kind,status
    )
    SELECT json_build_object(
      'rows',count(*),
      'done',count(*) FILTER(WHERE status='done'),
      'draftToStartMs',percentile_disc(ARRAY[0.5,0.95,1]) WITHIN GROUP(ORDER BY round(wait)),
      'serviceMs',percentile_disc(ARRAY[0.5,0.95,1]) WITHIN GROUP(ORDER BY round(service)),
      'otherCompletedJobs',(SELECT json_agg(other) FROM other)
    ) FROM samples;
  `, {prefix, start: startedAt.toISOString()}));
  finished.sort((a,b) => a-b);
  const percentile = (q: number) => finished[Math.ceil(q * finished.length) - 1];
  console.log(JSON.stringify({ id: 'LIVE-IMPORT', startedAt, durationMs, batches, size, intervalMs, submitted, details, failures,
    totalMs: { n: finished.length, p50: percentile(.5), p95: percentile(.95), max: percentile(1) } }, null, 2));
  assert.deepEqual(failures, []);
  assert.equal(details.rows, batches * size);
  assert.equal(details.done, batches * size);
  assert.ok(percentile(.95) <= 30_000 && percentile(1) <= 60_000, 'Live import latency budget exceeded.');
}
