// C11/C12, on a disposable local installation with test data only. Creates and removes
// isolated analytics fixtures. --active adds local Caddy tracking traffic. No
// public URL is followed and no mailbox data is recorded.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { liveImports } from './bench-live-imports';
import { randomUUID } from 'node:crypto';
import { setTimeout as wait } from 'node:timers/promises';
import { apiClient, testEnv } from '../test/integration/client';

const env = testEnv();
if (process.argv[2] !== '--local-fixture' || !['localhost', '127.0.0.1'].includes(new URL(env.origin).hostname) ||
    !env.email.endsWith('.test') || process.env.SMTP_RELAY_HOST !== 'mailpit') {
  throw new Error('Use --local-fixture with a synthetic local Mailpit installation.');
}
const active = process.argv.includes('--active');
const perCollection = active ? 100 : 5;
const chartBatchSize = 20; // Maximum IDs accepted by each chart route.
const mixed = process.argv.includes('--mixed');
if (mixed) assert.ok(active && process.env.CI === 'true' && process.env.COMPOSE_PROJECT_NAME === 'ownvero-crm-restored');
const operator = mixed ? JSON.parse(await readFile('test-results/acceptance.json', 'utf8')).persistenceLogin : null;
if (mixed) assert.ok(operator.email.endsWith('.test'));
const api = await apiClient(mixed ? { ...env, email: operator.email, password: operator.password } : env);
const probes = new Map<string, string[]>();
const chartIds = new Map<string, string[]>();
const chartCoverage = new Map<string, Set<string>>();
const traffic: Record<string, Record<number, number>> = {};
async function visit(kind: string, path: string) {
  const response = await fetch(env.origin + path, {
    redirect: 'manual', headers: { 'User-Agent': 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/140.0.0.0 Safari/537.36' },
  });
  await response.arrayBuffer();
  const counts = traffic[kind] ??= {};
  counts[response.status] = (counts[response.status] ?? 0) + 1;
  if (kind === 'links') {
    assert.ok(response.status >= 300 && response.status < 400);
    assert.equal(response.headers.get('location'), 'https://example.test/promo');
  } else {
    assert.equal(response.status, 200);
    assert.match(response.headers.get('content-type') ?? '', /^image\//);
  }
}
// Setup and cleanup share the console's normal 180 writes/minute allowance.
// Keep an explicit rolling budget outside the timed, read-only sample.
const writes: number[] = [];
async function reserveWrites(count: number): Promise<void> {
  const now = performance.now();
  while (writes.length && writes[0] <= now - 60_000) writes.shift();
  if (writes.length + count > (mixed ? 120 : 150)) {
    await wait(Math.max(1, writes[0] + 60_100 - now));
    return reserveWrites(count);
  }
  for (let i = 0; i < count; i++) writes.push(now);
}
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
    if (active && label.endsWith('-charts')) {
      const series = JSON.parse(new TextDecoder().decode(data)) as Record<string, { value: number | null }[]>;
      const populated = chartCoverage.get(label)!;
      for (const [id, points] of Object.entries(series)) {
        if (chartIds.get(label)!.includes(id) && points.some(point => (point.value ?? 0) > 0)) populated.add(id);
      }
    } else if (active && probes.has(label)) {
      const list = JSON.parse(new TextDecoder().decode(data)) as { id: string }[];
      const returned = new Set(list.map(row => row.id));
      assert.ok(chartIds.get(label + '-charts')!.every(id => returned.has(id)), 'missing ' + label + ' fixture');
    }
  }
}
try {
  const paths = new Map<string, string>([['export', '/sales/inbox/export']]);
  for (const collection of ['links', 'pixels']) {
    const ids: string[] = [];
    const pathsToVisit: string[] = [];
    for (let i = 0; i < perCollection; i++) {
      await reserveWrites(1);
      const { id, slug } = await api.get<{ id: string; slug: string }>('/' + collection, 'POST', {
        name: tag + '-' + i, ...(collection === 'links' ? { url: 'https://example.test/promo' } : {}),
      });
      assert.ok(id);
      fixtures.push('/' + collection + '/' + id);
      ids.push(id);
      assert.match(slug, /^[a-z0-9_-]+$/i);
      pathsToVisit.push((collection === 'links' ? '/q/' : '/p/') + slug);
    }
    if (active) {
      probes.set(collection, pathsToVisit);
      for (let i = 0; i < perCollection; i += 4) {
        await Promise.all(pathsToVisit.slice(i, i + 4).map(path => visit(collection, path)));
      }
    }
    paths.set(collection, '/' + collection);
    chartIds.set(collection + '-charts', ids);
    chartCoverage.set(collection + '-charts', new Set());
  }
  const imports = mixed ? liveImports(api).then(() => null, error => error) : null;
  const start = performance.now();
  const rounds = mixed ? 60 : 10;
  for (let round = 0; round < rounds; round++) {
    if (mixed && round) await wait(1800);
    for (const [label, ids] of chartIds) {
      const offset = (round * chartBatchSize) % ids.length;
      paths.set(label, '/' + label.replace('-charts', '') + '/charts?ids=' + ids.slice(offset, offset + chartBatchSize).join(','));
    }
    await Promise.all([
      ...Array.from(paths).flatMap(([label, path]) => [read(label, path), read(label, path)]),
      ...Array.from(probes, ([kind, targets]) => visit(kind, targets[round % targets.length])),
    ]);
  }
  const elapsed = Math.round(performance.now() - start);
  const latencyMs = Object.fromEntries(Object.entries(samples).map(([label, times]) => {
    times.sort((a, b) => a - b);
    return [label, { n: times.length, p50: times[Math.ceil(times.length * .5) - 1],
      p95: times[Math.ceil(times.length * .95) - 1], max: times.at(-1) }];
  }));
  console.log(JSON.stringify({ measuredAt: new Date(), perCollection, id: 'ACTIVE-READ', requests: rounds * 10, concurrency: active ? 12 : 10,
    elapsed, latencyMs, failures, traffic,
    chartCoverage: Object.fromEntries(Array.from(chartCoverage, ([label, ids]) => [label, ids.size])) }, null, 2));
  if (mixed) {
    const error = await imports;
    if (error) throw error;
    assert.equal(Object.keys(latencyMs).length, 5);
    for (const stat of Object.values(latencyMs)) {
      assert.equal(stat.n, 2 * rounds);
      assert.ok(stat.p95 <= 3000, 'Live console read latency budget exceeded.');
    }
  }
  assert.deepEqual(failures, {});
  if (active) {
    for (const label of ['links-charts', 'pixels-charts']) {
      assert.equal(chartCoverage.get(label)?.size, perCollection, label + ' should record every fixture');
    }
  }
} finally {
  const results: PromiseSettledResult<Response>[] = [];
  for (let i = 0; i < fixtures.length; i += 4) {
    const batch = fixtures.slice(i, i + 4);
    await reserveWrites(batch.length);
    results.push(...await Promise.allSettled(batch.map(path => api.response(path, 'DELETE'))));
  }
  assert.ok(results.every(result => result.status === 'fulfilled' && result.value.ok), 'Check analytics fixture cleanup.');
}
