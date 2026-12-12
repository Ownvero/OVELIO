// C11/C12, on a disposable local installation with test data only. Creates and removes
// isolated analytics fixtures. No URLs are opened and no mailbox data is recorded.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { apiClient, testEnv } from '../test/integration/client';

const env = testEnv();
if (process.argv[2] !== '--local-fixture' || !['localhost', '127.0.0.1'].includes(new URL(env.origin).hostname) ||
    !env.email.endsWith('.test') || process.env.SMTP_RELAY_HOST !== 'mailpit') {
  throw new Error('Use --local-fixture with a synthetic local Mailpit installation.');
}
const api = await apiClient(env);
const fixtures: string[] = [];
const tag = 'Bench ' + randomUUID().slice(0, 8);
const samples: Record<string, number[]> = {};
const failures: Record<string, number[]> = {};
async function read(label: string, path: string) {
  const start = performance.now();
  const result = await api.response(path);
  const data = await result.arrayBuffer();
  if (!result.ok || !data.byteLength || (label === 'export' && !result.headers.get('content-type')?.includes('text/csv'))) {
    (failures[label] ??= []).push(result.status);
  } else {
    (samples[label] ??= []).push(Math.round(performance.now() - start));
  }
}
try {
  const paths = new Map<string, string>([['export', '/sales/inbox/export']]);
  for (const collection of ['links', 'pixels']) {
    const ids: string[] = [];
    for (let i = 0; i < 5; i++) {
      const { id } = await api.get<{ id: string }>('/' + collection, 'POST', {
        name: tag + '-' + i, ...(collection === 'links' ? { url: 'https://example.test/promo' } : {}),
      });
      assert.ok(id);
      fixtures.push('/' + collection + '/' + id);
      ids.push(id);
    }
    paths.set(collection, '/' + collection);
    paths.set(collection + '-charts', '/' + collection + '/charts?ids=' + ids.join(','));
  }
  const start = performance.now();
  for (let round = 0; round < 10; round++) {
    await Promise.all(Array.from(paths).flatMap(([label, path]) => [read(label, path), read(label, path)]));
  }
  const elapsed = Math.round(performance.now() - start);
  const latencyMs = Object.fromEntries(Object.entries(samples).map(([label, times]) => {
    times.sort((a, b) => a - b);
    return [label, { n: times.length, p50: times[Math.ceil(times.length * .5) - 1],
      p95: times[Math.ceil(times.length * .95) - 1], max: times.at(-1) }];
  }));
  console.log(JSON.stringify({ measuredAt: new Date(), requests: 100, concurrency: 10, elapsed, latencyMs, failures }, null, 2));
  assert.deepEqual(failures, {});
} finally {
  const results = await Promise.allSettled(fixtures.map(path => api.response(path, 'DELETE')));
  assert.ok(results.every(result => result.status === 'fulfilled' && result.value.ok), 'Check analytics fixture cleanup.');
}
