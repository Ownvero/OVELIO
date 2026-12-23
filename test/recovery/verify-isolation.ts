// C14 / C17. Run after the synthetic acceptance suites while both installations are live.
import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { distinctSecrets, distinctStorage, installation, type Login } from './stack';

const commit = process.argv[2];
const first = installation('.env');
const second = installation('.env.isolated', 'ownvero-crm-isolated');
assert.notEqual(new URL(first.env.APP_ORIGIN).hostname, new URL(second.env.APP_ORIGIN).hostname);
assert.notEqual(first.env.MAILPIT_PORT, second.env.MAILPIT_PORT);
distinctSecrets(first.env, second.env);
const [a, b] = await Promise.all([first.inspect(commit, '.'), second.inspect(commit, '.')]);
distinctStorage(a, b);
assert.equal(a.categoryReferences, 1, 'Missing Mautic points category reference on clean install');
assert.equal(b.categoryReferences, 1, 'Missing Mautic points category reference on isolated install');
assert.deepEqual(a.images, b.images, 'Both installations must run the same images');

const { persistenceLogin } = JSON.parse(await readFile('test-results/acceptance.json', 'utf8')) as { persistenceLogin: Login };
const alternate = { email: 'isolation-' + randomUUID() + '@example.test', password: randomBytes(32).toString('hex') };
const admin = await second.signIn({ email: second.env.OWNVERO_CRM_ADMIN_EMAIL, password: second.env.OWNVERO_CRM_ADMIN_PASSWORD }, 200);
await second.consoleRequest(admin, 'settings/team', 201, { ...alternate, role: 'marketer', name: 'Isolation check' });
const [cookieA, cookieB] = await Promise.all([first.signIn(persistenceLogin, 200), second.signIn(alternate, 200)]);
await Promise.all([first.signIn(alternate, 401), second.signIn(persistenceLogin, 401)]);

// Replaying the peer cookie with the destination's correct Origin must still fail.
// A browser's host-only cookie handling would otherwise hide a shared session store.
await Promise.all([first.consoleRequest(cookieB, 'sales/deals', 401), second.consoleRequest(cookieA, 'sales/deals', 401)]);
const [one, two] = await Promise.all([first.writeMarker(cookieA), second.writeMarker(cookieB)]);
await Promise.all([
  first.readMarker(cookieA, one, true), first.readMarker(cookieA, two, false),
  second.readMarker(cookieB, two, true), second.readMarker(cookieB, one, false),
]);

const fileA = randomBytes(16).toString('hex');
const fileB = randomBytes(16).toString('hex');
first.media(fileA, true);
second.media(fileB, true);
first.media(fileA, false);
second.media(fileB, false);
async function deliveries(port: string) {
  const response = await fetch('http://127.0.0.1:' + port + '/api/v1/messages', { redirect: 'error' });
  assert.equal(response.status, 200);
  return (await response.json() as { total: number }).total;
}
assert.ok(await deliveries(first.env.MAILPIT_PORT) > 0, 'First installation must have received synthetic mail');
assert.equal(await deliveries(second.env.MAILPIT_PORT), 0, 'No deliveries must cross to the new sink');
console.log('C17 simultaneous projects passed both directions for account, session, concurrent write, storage and local delivery separation.');
