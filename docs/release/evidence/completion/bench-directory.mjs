import assert from 'node:assert/strict';

const base = 'http://127.0.0.1:3000';
const { APP_ORIGIN: origin, OVELIO_ADMIN_EMAIL: email, OVELIO_ADMIN_PASSWORD: password } = process.env;
assert.ok(process.argv.includes('--synthetic-copy') && email && password && origin);
const health = await (await fetch(base + '/api/health')).json();
assert.equal(health.mode, 'deployment');
assert.equal(health.storage, 'postgresql');
const login = await fetch(base + '/api/auth/login', {
  method: 'POST', headers: { origin, 'content-type': 'application/json' }, body: JSON.stringify({ email, password }),
});
assert.equal(login.status, 200);
const cookie = login.headers.getSetCookie().find(s => s.startsWith('ovelio_session='))?.split(';', 1)[0];
assert.ok(cookie);
await login.arrayBuffer();

const runs = [];
let failures = 0;
async function read(path, expected, address) {
  const start = performance.now();
  const response = await fetch(base + '/api/console/contacts?' + path, {
    headers: { origin, cookie }, signal: AbortSignal.timeout(30000),
  });
  assert.equal(response.status, 200);
  const data = await response.json();
  const elapsed = performance.now() - start;
  assert.equal(data.total, expected);
  assert.equal(data.items.length, Math.min(expected, 25));
  assert.equal(new Set(data.items.map(c => c.id)).size, data.items.length);
  if (address) assert.equal(data.items[0].email, address);
  return Math.round(elapsed * 10) / 10;
}
async function series(name, inputs, parallel = 1) {
  const warmupMs = await read(...inputs(0));
  const times = [];
  const errors = [];
  const start = performance.now();
  for (let batch = 0; batch < 20; batch += parallel) {
    await Promise.all(Array.from({ length: parallel }, async (_, j) => {
      try {
        times.push(await read(...inputs(batch + j + 1)));
      } catch (err) {
        failures++;
        errors.push(err.name + ' ' + (err.code || 'request'));
      }
    }));
  }
  const durationMs = Math.round(performance.now() - start);
  const sorted = [...times].sort((a, b) => a - b);
  const rank = q => sorted[Math.ceil(q * times.length) - 1];
  runs.push({ name, parallel, warmupMs, durationMs, successes: times.length, errors,
    p50Ms: rank(0.5), p95Ms: rank(0.95), maximumMs: rank(1), readsPerSecond: +(1000 * times.length / durationMs).toFixed(2), times });
  console.error(name, times.length, 'passed, p95', rank(0.95));
}
const population = Number(process.env.VISIBLE_TOTAL);
assert.ok(population >= 100000);
const search = i => {
  const address = 'ovbench' + String((i * 4567) % 99999 + 1).padStart(6, '0') + '@example.test';
  return ['q=' + encodeURIComponent(address), 1, address];
};
await series('First page', () => ['page=1&limit=25', population]);
await series('Page 3900', () => ['page=3900&limit=25', population]);
await series('Single address', search);
await series('Four concurrent address reads', search, 4);
console.log(JSON.stringify({ commit: health.commit, population, syntheticContacts: 100000, failures, runs }, null, 2));
if (failures) process.exitCode = 1;
