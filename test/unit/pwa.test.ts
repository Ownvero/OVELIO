import assert from 'node:assert/strict';
import { test } from 'node:test';
import manifest from '../../src/app/manifest';

test('G09 installed shortcuts contain only local entry points and no session information', () => {
  const app = manifest();
  assert.equal(app.display, 'standalone');
  assert.deepEqual(app.icons?.map(icon => icon.sizes), ['192x192', '512x512']);
  for (const link of [app.start_url, ...app.shortcuts!.map(item => item.url)]) assert.match(link!, /^\/[a-z/-]+$/);
});
