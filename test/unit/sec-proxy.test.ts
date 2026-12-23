import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { NextRequest } from 'next/server';
import { proxy } from '../../src/proxy';

const config = readFileSync('deploy/Caddyfile', 'utf8');

test('H04-04 the proxy allows an authenticated 8 MiB upload plus bounded multipart overhead', () => {
  assert.match(config, /@mediaUpload \{\s*method POST\s*path \/api\/console\/media\s*\}/);
  assert.match(config, /handle @mediaUpload \{\s*request_body \{\s*max_size 8454144\s*\}\s*reverse_proxy app:3000\s*\}/);
  assert.match(config, /handle \{\s*request_body \{\s*max_size 5MB/);
});

test('E08-EDGE the proxy passes provider callbacks with signed payloads and no session', async () => {
  assert.match(config, /@channelHooks path \/api\/public\/channels\/\*/);
  assert.match(config, /handle @channelHooks \{\s*request_body \{\s*max_size 262144\s*\}\s*reverse_proxy app:3000 \{\s*header_up -Authorization\s*header_up -Cookie\s*header_down -Set-Cookie\s*header_up X-Ownvero-CRM-Client-Ip \{remote_host\}/);
  assert.match(config, /not path \/api\/public\/hooks\/\* \/api\/public\/channels\/\*/);
  const original = process.env.APP_ORIGIN;
  process.env.APP_ORIGIN = 'https://console.example.test';
  try {
    for (const path of ['messenger', 'voice/start', 'voice/consent', 'voice/recording', 'voice/end', 'whatsapp', 'twilio/inbound', 'twilio/status']) {
      for (const host of ['console.example.test', 'publishing.example.test']) {
        const req = new NextRequest('https://' + host + '/api/public/channels/' + path, { method: 'POST', headers: { host } });
        const result = await proxy(req);
        assert.equal(result.headers.get('x-middleware-next'), '1', path);
      }
    }
  } finally {
    if (original === undefined) delete process.env.APP_ORIGIN;
    else process.env.APP_ORIGIN = original;
  }
});
