// C17. Called only from rehearse-installer.sh inside the generated installation.
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { randomBytes } from 'node:crypto';
import { basename } from 'node:path';
import { installation } from './stack';

const [commit, project] = process.argv.slice(2);
assert.match(project, /^ov-installer-[0-9a-f]{16}$/);
assert.equal(basename(process.cwd()), project);
const stack = installation('.env', project);
const { OWNVERO_CRM_ADMIN_EMAIL: email, OWNVERO_CRM_ADMIN_PASSWORD: password } = stack.env;
const signIn = () => stack.signIn({ email, password }, 200);
async function noDeliveries() {
  const response = await fetch('http://127.0.0.1:' + stack.env.MAILPIT_PORT + '/api/v1/messages', {
    redirect: 'error', signal: AbortSignal.timeout(10000),
  });
  assert.equal(response.status, 200);
  assert.equal((await response.json()).total, 0, 'Unexpected messages in the local sink');
}

const first = await stack.inspect(commit, '.');
const session = await signIn();
const marker = await stack.writeMarker(session);
await stack.readMarker(session, marker, true);
const media = randomBytes(16).toString('hex');
stack.media(media, true);
await noDeliveries();
// Let the event loop retire old keep-alive sockets while Compose replaces the
// gateway. A synchronous child blocks its close events until the next request.
const docker = promisify(execFile);
for (const args of [['down'], ['up', '--no-build', '-d', '--wait', '--wait-timeout', '600']]) {
  await docker('docker', ['compose', '-p', project, ...args], { timeout: 720000 });
}
const restarted = await stack.inspect(commit, '.');
assert.deepEqual(restarted.images, first.images);
assert.deepEqual(restarted.clusters, first.clusters);
assert.equal(restarted.mauticRoles, first.mauticRoles);
assert.equal(restarted.categoryReferences, 1);
await stack.readMarker(await signIn(), marker, true);
stack.media(media, false);
await noDeliveries();
console.log('C17 native archive installation, fresh sign-in, restart, database and media persistence passed with zero Mailpit deliveries.');
