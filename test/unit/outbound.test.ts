import assert from 'node:assert/strict';
import { test } from 'node:test';
import { checkLink, isPublicAddress } from '../../src/server/studio/deliverability';

test('SEC-C04 links reject embedded credentials and special network address ranges before connecting', async () => {
  for (const address of ['::127.0.0.1', '2002:7f00:1::', '64:ff9b:1::1', '::ffff:7f00:1', '2001::1', '3fff::1', '192.88.99.1']) {
    assert.equal(isPublicAddress(address), false, address);
  }
  assert.equal((await checkLink('https://user:pw@localhost')).status, 'skipped');
});

test('SEC-C04 production workflows require an exact HTTPS origin and reject private overrides', async () => {
  const { webhookPolicy, postWebhook } = await import('../../src/server/outbound');
  const before = process.env;
  try {
    process.env = { ...before, OWNVERO_CRM_ENV: 'production', OWNVERO_CRM_WEBHOOK_ORIGINS: '', OWNVERO_CRM_WEBHOOK_ALLOW_PRIVATE: 'true' };
    const url = new URL('https://hooks.example.test/v1');
    assert.throws(() => webhookPolicy(url), /approve/);
    process.env.OWNVERO_CRM_WEBHOOK_ORIGINS = 'https://hooks.example.test,https://127.0.0.1';
    assert.doesNotThrow(() => webhookPolicy(url));
    for (const raw of ['https://hooks.example.test.invalid', 'http://hooks.example.test', 'https://hooks.example.test:444',
      'https://user@hooks.example.test', 'https://127.0.0.1', 'https://[::ffff:7f00:1]']) {
      assert.throws(() => webhookPolicy(new URL(raw)));
    }
    process.env.OWNVERO_CRM_WEBHOOK_ORIGINS = 'https://localhost';
    await assert.rejects(postWebhook(new URL('https://localhost/'), '{}', {}), /private or reserved/);
  } finally {
    process.env = before;
  }
});
