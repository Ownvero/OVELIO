// C17 / C29. The receipt is private test data and includes a short-lived session cookie.
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { distinctStorage, installation, type Deployment, type Login, type Marker } from './stack';

type Receipt = { stack: Deployment; marker: Marker; cookie: string; media: string };
const [mode, version, checkout, commit] = process.argv.slice(2);
assert.ok(mode === 'snapshot' || mode === 'restored');
assert.ok(version === 'previous' || version === 'candidate');
const folder = process.env.OWNVERO_CRM_RECOVERY_SCRATCH;
assert.ok(folder && process.env.OWNVERO_CRM_TEST_ENV_FILE === join(folder, 'instance.env'));
const stack = installation(process.env.OWNVERO_CRM_TEST_ENV_FILE);
const observed = await stack.inspect(commit, checkout);
const file = (stage: string) => join(folder, stage + '.json');
const load = async (stage: string) => JSON.parse(await readFile(file(stage), 'utf8')) as Receipt;
const { persistenceLogin } = JSON.parse(await readFile('test-results/acceptance.json', 'utf8')) as { persistenceLogin: Login };

const { assignedDealId } = JSON.parse(await readFile('test-results/records.json', 'utf8')) as { assignedDealId: string };
assert.match(assignedDealId, /^[0-9a-f-]{36}$/);
assert.equal(stack.sql("SELECT u.role FROM deals d JOIN users u ON d.owner_id=u.id WHERE d.id='" + assignedDealId + "'"), 'admin');
async function checkRestrictedDeal(cookie: string) {
  if (version !== 'candidate') return;
  await stack.consoleRequest(cookie, 'sales/deals/' + assignedDealId, 404);
  console.log('C14 preserved the administrator assignment and denied the marketer access.');
}

if (mode === 'snapshot') {
  const cookie = await stack.signIn(persistenceLogin, 200);
  await checkRestrictedDeal(cookie);
  const marker = await stack.writeMarker(cookie);
  await stack.readMarker(cookie, marker, true);
  let media = randomBytes(16).toString('hex');
  if (version === 'previous') {
    stack.media(media, true);
  } else {
    const old = await load('previous');
    assert.notEqual(old.stack.images.app, observed.images.app, 'Upgrade did not switch application images');
    assert.equal(observed.mauticRoles, old.stack.mauticRoles, 'Mautic role permissions changed on upgrade');
    assert.ok(observed.categoryReferences >= old.stack.categoryReferences, 'Lost Mautic points category reference');
    assert.deepEqual(observed.clusters, old.stack.clusters, 'In-place upgrade must use the same databases');
    await stack.readMarker(cookie, old.marker, true);
    media = old.media;
  }
  stack.media(media, false);
  const receipt: Receipt = { stack: observed, marker, cookie, media };
  await writeFile(file(version), JSON.stringify(receipt), { flag: 'wx', mode: 0o600 });
  console.log('Confirmed ' + version + ' data before encryption, including nested files and upload ownership.');
} else {
  const source = await load(version);
  distinctStorage(source.stack, observed);
  assert.equal(observed.mauticRoles, source.stack.mauticRoles, 'Mautic roles changed on restore');
  assert.equal(observed.categoryReferences, source.stack.categoryReferences, 'Mautic category references changed on restore');
  assert.deepEqual(observed.images, source.stack.images, 'Restore did not use all original image IDs');
  assert.equal(stack.sql('SELECT count(*) FROM sessions'), '0', 'Restored database retained active sessions');
  await stack.consoleRequest(source.cookie, 'sales/deals', 401);
  const fresh = await stack.signIn(persistenceLogin, 200);
  await checkRestrictedDeal(fresh);
  await stack.readMarker(fresh, (await load('previous')).marker, true);
  await stack.readMarker(fresh, (await load('candidate')).marker, version === 'candidate');
  stack.media(source.media, false);
  console.log('Confirmed ' + version + ' image IDs, fresh storage, matching snapshot, stale-session denial and fresh login.');
}
