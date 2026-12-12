// Run after the synthetic Compose journeys, on a disposable local installation only.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import type { DrillResult, FunnelsReport } from '../../src/contracts/insights';
import { apiClient, testEnv } from './client';

const env = testEnv();
assert.ok(['127.0.0.1', 'localhost'].includes(new URL(env.origin).hostname));
const state = JSON.parse(await readFile('test-results/acceptance.json', 'utf8')) as {
  persistenceLogin: { id: string; email: string; password: string };
};
const api = await apiClient({ ...env, ...state.persistenceLogin });
assert.equal(api.user.id, state.persistenceLogin.id);
assert.equal(api.user.role, 'marketer');
const end = Date.now();
const period = 'startAt=' + (end - 30 * 86400000) + '&endAt=' + end;
const { lifecycle } = await api.get<FunnelsReport>('/insights/funnels?' + period);
assert.deepEqual(lifecycle.steps.map(s => s.drill?.metric), ['leads', 'leads_with_deal', 'leads_with_win']);
assert.ok(lifecycle.steps[0].visitors > 0, 'A populated synthetic stack is required');
let previous: Set<string> | undefined;
for (const step of lifecycle.steps) {
  const params = period + '&metric=' + step.drill!.metric;
  const seen = new Set<string>();
  assert.ok(step.visitors <= 1000, 'Use the synthetic fixture within the CSV export limit');
  for (let page = 1; page <= Math.max(1, Math.ceil(step.visitors / 25)); page++) {
    const data = await api.get<DrillResult>('/insights/drill?' + params + '&page=' + page);
    assert.equal(data.total, step.visitors);
    assert.equal(data.kind, 'contacts');
    for (const row of data.rows) {
      assert.ok(row.href && /^\/crm\/contacts\/\d+$/.test(row.href));
      assert.ok(!previous || previous.has(row.href), 'Each step is a subset of its predecessor');
      assert.ok(!seen.has(row.href), 'Contact appeared more than once');
      seen.add(row.href);
    }
  }
  assert.equal(seen.size, step.visitors);
  const response = await api.response('/insights/export/drill?' + params);
  assert.equal(response.status, 200);
  assert.match(response.headers.get('content-type') ?? '', /^text\/csv/);
  assert.equal(response.headers.get('cache-control'), 'no-store');
  const csv = await response.text();
  const paths = Array.from(csv.matchAll(/,(\/crm\/contacts\/\d+)\r\n/g), m => m[1]);
  assert.deepEqual(paths, [...seen]);
  previous = seen;
  console.log(step.label, seen.size, 'unique contact links matched in list and CSV');
}
