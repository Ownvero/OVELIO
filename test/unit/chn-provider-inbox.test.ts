// Provider contract fixtures only. No remote provider is contacted.
import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { after, before, beforeEach, test } from 'node:test';
import type { User } from '../../src/contracts';

process.env.OWNVERO_CRM_DEV_PREVIEW = 'true';
delete process.env.DATABASE_URL;
process.env.APP_ORIGIN = 'https://crm.ownvero-crm.test';
process.env.MAILBOX_ENCRYPTION_KEY = randomBytes(32).toString('base64');

const { db } = await import('../../src/server/db');
const { channelsModule } = await import('../../src/server/channels/module');
const { setChannelFetch } = await import('../../src/server/channels/providers');
const { metaSignature, twilioSignature } = await import('../../src/server/channels/webhooks');
const { messengerWebhook } = await import('../../src/server/channels/messenger');
const { voiceWebhook } = await import('../../src/server/channels/voice');
const { DEV_PREVIEW_USER: owner } = await import('../../src/server/dev-preview');
const second = { ...owner, id: randomUUID() };
const secret = randomBytes(24).toString('hex');
const page = '12345678';
const person = '98765432';
const accountSid = 'AC' + 'a'.repeat(32);
const numberSid = 'PN' + 'b'.repeat(32);
const phone = '+447700900123';
const url = 'https://crm.ownvero-crm.test/api/public/channels/';
const calls: { url: string; init: RequestInit }[] = [];
let respond: (url: string, init: RequestInit) => Response = () => { throw new Error('Unexpected request'); };
const fixture: typeof fetch = async (input, init = {}) => {
  calls.push({ url: String(input), init });
  return respond(String(input), init);
};
before(async () => {
  await db.query("INSERT INTO users (id, name, email, role, password_hash) VALUES ($1, 'Other', 'other@test.invalid','admin', 'disabled')", [second.id]);
});
beforeEach(async () => {
  setChannelFetch(fixture);
  await db.query('DELETE FROM inbox_connections');
  calls.length = 0;
});
after(async () => { setChannelFetch(null); await db.close(); });

async function api(path: string, body?: unknown, user: User = owner, method = body ? 'POST' : 'GET') {
  const target = 'channels/providers' + path;
  const entry = channelsModule.endpoints.find(e => e.method === method && e.path.test(target));
  assert.ok(entry, target);
  assert.equal(entry.role, 'admin');
  const request = new Request('https://crm.ownvero-crm.test/api/console/' + target, { method, body: body ? JSON.stringify(body) : undefined });
  return await entry.handler({ user, request, params: target.match(entry.path)!.slice(1), query: new URLSearchParams() });
}

const messenger = { kind: 'messenger', page, accessToken: secret, appSecret: secret, verifyToken: secret };
function meta(mid: string, options: { at?: number; page?: string; secret?: string; echo?: boolean; metadata?: string } = {}) {
  const id = options.page ?? page;
  const raw = Buffer.from(JSON.stringify({
    object: 'page', entry: [{
      id, messaging: [{
        sender: { id: options.echo ? id : person }, recipient: { id: options.echo ? person : id }, timestamp: options.at ?? Date.now(),
        message: { mid, text: options.echo ? 'Here you go' : 'Can you help?', is_echo: options.echo, metadata: options.metadata },
      }]
    }]
  }));
  return messengerWebhook(new Request(url + 'messenger', {
    method: 'POST', body: raw,
    headers: { 'x-hub-signature-256': metaSignature(options.secret ?? secret, raw) }
  }));
}

test('E08-01 preview guards, sealed ownership, callback challenge, signature, page boundaries, replay and chronological threads', async () => {
  setChannelFetch(null);
  await assert.rejects(api('/connect', messenger), /preview/);
  setChannelFetch(fixture);
  respond = () => Response.json({ id: page });
  await api('/connect', messenger);
  const row = (await db.query('SELECT * FROM inbox_connections')).rows[0];
  assert.ok(!JSON.stringify(row).includes(secret));
  assert.ok(!JSON.stringify(await api('')).includes(secret));
  await assert.rejects(api('/connect', messenger, second), /owner|another/i);
  await assert.rejects(messengerWebhook(new Request(url + 'messenger?hub.mode=subscribe&hub.challenge=7&hub.verify_token=invalid')), /token/);
  assert.equal(await (await messengerWebhook(new Request(url + 'messenger?hub.mode=subscribe&hub.challenge=7&hub.verify_token=' + secret))).text(), '7');
  await assert.rejects(meta('1', { secret: 'wrong' }), /signature/);
  await meta('1', { page: '77777777' });
  assert.equal((await db.query('SELECT * FROM messenger_messages')).rows.length, 0);
  await meta('2');
  await meta('2');
  await meta('1', { at: Date.now() - 32 * 3600_000 });
  const state = await api('') as { threads: { id: string; messages: { body: string }[] }[] };
  assert.equal(state.threads.length, 1);
  assert.equal(state.threads[0].messages.length, 2);
  assert.equal(state.threads[0].messages[0].body, 'Can you help?');
  assert.doesNotMatch(JSON.stringify(await api('', undefined, second)), /Can you help/);
  await assert.rejects(api('/identify', { id: state.threads[0].id, label: 'Claire' }, second));
  await api('/identify', { id: state.threads[0].id, label: 'Claire', contact: 1 });
  assert.equal((await db.query('SELECT contact_id::integer AS contact FROM messenger_threads')).rows[0].contact, 1);
  assert.match(JSON.stringify(await api('')), /Claire/);
});

test('E08-02 hold uncertain replies, reconcile signed echo, preserve latest customer window and revoke inbound access', async () => {
  respond = () => Response.json({ id: page });
  await api('/connect', messenger);
  await meta('2');
  await meta('1', { at: Date.now() - 32 * 3600_000 });
  const id = (await db.query('SELECT id FROM messenger_threads')).rows[0].id;
  const send = { id, body: 'Here you go', key: randomUUID() };
  respond = () => { throw new Error('Connection lost'); };
  calls.length = 0;
  await assert.rejects(api('/reply', send, second));
  await assert.rejects(api('/reply', send), /uncertain|held/i);
  await assert.rejects(api('/reply', { ...send, key: randomUUID() }), /uncertain|held/i);
  assert.equal(calls.length, 1);
  const outgoing = JSON.parse(String(calls[0].init.body));
  assert.equal(outgoing.recipient.id, person);
  assert.equal(outgoing.messaging_type, 'RESPONSE');
  assert.equal(calls[0].init.redirect, 'error');
  await meta('3', { echo: true, metadata: outgoing.message.metadata });
  await meta('3', { echo: true, metadata: outgoing.message.metadata });
  await api('/reply', send);
  assert.equal(calls.length, 1);
  assert.equal((await db.query("SELECT * FROM messenger_messages WHERE status = 'sent'")).rows.length, 1);
  respond = () => Response.json({ recipient_id: person, message_id: '4' });
  await api('/reply', { ...send, key: randomUUID() });
  await meta('4', { echo: true });
  assert.equal((await db.query("SELECT * FROM messenger_messages WHERE status = 'sent'")).rows.length, 2);
  respond = () => Response.json({ error: 'Do not echo provider internals' }, { status: 403 });
  await assert.rejects(api('/reply', { ...send, key: randomUUID() }), /Provider refused/);
  assert.equal((await db.query("SELECT * FROM messenger_messages WHERE status = 'rejected'")).rows.length, 1);
  await db.query("UPDATE messenger_threads SET last_inbound=now() - interval '25 hours'");
  await assert.rejects(api('/reply', { ...send, key: randomUUID() }), /window/);
  assert.equal(calls.length, 3);
  await api('/disconnect', { kind: 'messenger' });
  await assert.rejects(meta('5'), /configured|connected/);
  assert.doesNotMatch(JSON.stringify(await api('')), /Can you help/);
});

function voice(step: string, extra: Record<string, string> = {}, token = secret) {
  const params = new URLSearchParams({
    AccountSid: accountSid, From: '+447700900999', To: phone, CallSid: 'CA' + 'c'.repeat(32), Direction: 'inbound', ...extra,
  });
  const target = url + 'voice/' + step;
  return voiceWebhook(step, new Request(target, {
    method: 'POST', body: params,
    headers: { 'x-twilio-signature': twilioSignature(token, target, params) }
  }));
}

test('E09-01 provision owned number only, signed calls and per-call consent before voicemail recording', async () => {
  const number = { account_sid: accountSid, sid: numberSid, phone_number: phone, capabilities: { voice: true } };
  respond = (_, init) => Response.json({ ...number, ...(init.method === 'POST' ? { voice_url: url + 'voice/start', status_callback: url + 'voice/status' } : {}) });
  calls.length = 0;
  const config = { kind: 'voice', accountSid, numberSid, authToken: secret, phone };
  await assert.rejects(api('/connect', { ...config, phone: '+447700900124', confirm: true }), /number/i);
  assert.equal(calls.length, 1);
  await api('/connect', { ...config, confirm: true });
  assert.equal(calls.length, 3);
  const form = new URLSearchParams(String(calls[2].init.body));
  assert.equal(form.get('VoiceUrl'), url + 'voice/start');
  assert.ok(!form.has('SmsUrl'));
  await assert.rejects(voice('start', {}, 'wrong'), /signature/);
  await assert.rejects(voice('start', { To: '+447700900125' }));
  const recording = { RecordingSid: 'RE' + '9'.repeat(32), RecordingStatus: 'completed', RecordingDuration: '10' };
  await assert.rejects(voice('recording', recording));
  const initial = await (await voice('start')).text();
  assert.match(initial, /Gather/);
  assert.doesNotMatch(initial, /<Record/);
  await assert.rejects(voice('recording', recording));
  assert.doesNotMatch(await (await voice('consent', { Digits: '2' })).text(), /<Record/);
  assert.doesNotMatch(await (await voice('consent', { Digits: '1' })).text(), /<Record/);
  const next = { CallSid: 'CA' + 'd'.repeat(32) };
  await voice('start', next);
  await voice('start', next);
  assert.match(await (await voice('consent', { ...next, Digits: '1' })).text(), /<Record /);
  await voice('status', { ...next, CallStatus: 'completed', CallDuration: '22' });
  await voice('recording', { ...next, ...recording });
  await voice('recording', { ...next, ...recording });
  const history = (await api('') as { calls: unknown[] }).calls;
  assert.equal(history.length, 2);
  assert.match(JSON.stringify(history), /RE999/);
  assert.doesNotMatch(JSON.stringify(await api('', undefined, second)), /RE999/);
});

test('E14-01 refresh grant, bounded pagination, moderation, stale edit protection, provider response and audit', async () => {
  const review = { reviewId: 'r_1', reviewer: { displayName: 'A customer' }, starRating: 'FOUR', comment: 'Great', updateTime: '2026-12-04T12:00:00Z' };
  const config = { kind: 'google', account: '12345', location: '67890', clientId: 'sample.apps.googleusercontent.com', clientSecret: secret, refreshToken: secret };
  calls.length = 0;
  respond = (path, init) => {
    if (path === 'https://oauth2.googleapis.com/token') return Response.json({ access_token: 'new-access' });
    if (path.endsWith('/reply')) return Response.json({ ...JSON.parse(String(init.body)), reviewReplyState: 'PENDING' });
    if (path.endsWith('/r_1')) return Response.json(review);
    return Response.json(path.includes('pageToken=') ? { reviews: [{ ...review, reviewId: 'r_2' }] } : { reviews: [review], nextPageToken: 'next' });
  };
  await api('/connect', config);
  await api('/sync', {});
  const state = await api('') as { reviews: { id: string; version: number }[] };
  assert.equal(state.reviews.length, 2);
  assert.ok(calls.some(c => c.url.includes('pageToken=next')));
  const first = (await db.query("SELECT id, version FROM inbox_reviews WHERE remote_id='r_1'")).rows[0];
  const draft = { ...first, body: 'Thank you!' };
  await assert.rejects(api('/moderate', draft, second));
  await api('/moderate', draft);
  await assert.rejects(api('/publish', first), /changed/i);
  const approved = { id: first.id, version: first.version + 1 };
  review.comment = 'Edited';
  await assert.rejects(api('/publish', approved), /changed/i);
  assert.ok(!calls.some(c => c.init.method === 'PUT'));
  review.comment = 'Great';
  await api('/publish', approved);
  await assert.rejects(api('/publish', approved));
  const puts = calls.filter(c => c.init.method === 'PUT');
  assert.equal(puts.length, 1);
  assert.equal(puts[0].url, 'https://mybusiness.googleapis.com/v4/accounts/12345/locations/67890/reviews/r_1/reply');
  assert.deepEqual(JSON.parse(String(puts[0].init.body)), { comment: 'Thank you!' });
  assert.match(JSON.stringify(await api('')), /PENDING/);
  assert.ok((await db.query("SELECT id FROM audit_log WHERE action='reviews.replied'")).rowCount);
});

test('E14-02 polling preserves drafts on page errors and stops after disconnect or lost authority', async () => {
  const config = { kind: 'google', account: '12345', location: '67890', clientId: 'sample.apps.googleusercontent.com', clientSecret: secret, refreshToken: secret };
  const review = { reviewId: 'r_3', starRating: 'FOUR', comment: 'Friendly', updateTime: '2026-12-04T12:00:00Z' };
  respond = path => path.includes('oauth2') ? Response.json({ access_token: 'access' }) : Response.json({ reviews: [review] });
  await api('/connect', config);
  await api('/sync', {});
  const first = (await db.query("SELECT id,version FROM inbox_reviews WHERE remote_id='r_3'")).rows[0];
  await api('/moderate', { ...first, body: 'Thanks.' });
  const connection = (await db.query("SELECT owner_id AS owner,revision FROM inbox_connections WHERE kind='google'")).rows[0];
  const handler = channelsModule.jobHandlers['channels.google_reviews'];
  assert.ok(handler);
  const before = (await db.query('SELECT id,version,draft FROM inbox_reviews ORDER BY id')).rows;
  respond = path => path.includes('oauth2') ? Response.json({ access_token: 'access' }) : Response.json({ nextPageToken: 'cycle' });
  await assert.rejects(api('/sync', {}), /Incomplete/);
  assert.deepEqual((await db.query('SELECT id,version,draft FROM inbox_reviews ORDER BY id')).rows, before);
  await db.query("UPDATE users SET role='analyst' WHERE id=$1", [owner.id]);
  calls.length = 0;
  await handler(connection, { attempt: 1 });
  await assert.rejects(api(''));
  assert.equal(calls.length, 0);
  await db.query("UPDATE users SET role='admin' WHERE id=$1", [owner.id]);
  // A role restoration must not bring back the previous OAuth credential.
  await assert.rejects(api('/disconnect', { kind: 'google' }), /No provider was configured/);
  await handler(connection, { attempt: 1 });
  assert.equal(calls.length, 0);
  respond = path => path.includes('oauth2') ? Response.json({ access_token: 'access' }) : Response.json({ reviews: [review] });
  await api('/connect', config);
  const current = (await db.query("SELECT owner_id AS owner,revision FROM inbox_connections WHERE kind='google'")).rows[0];
  assert.notEqual(current.revision, connection.revision);
  calls.length = 0;
  await handler(connection, { attempt: 1 });
  assert.equal(calls.length, 0);
  await api('/disconnect', { kind: 'google' });
  await handler(current, { attempt: 1 });
  assert.equal(calls.length, 0);
  const jobs = (await db.query("SELECT payload FROM jobs WHERE payload->>'handler'='channels.google_reviews'")).rows;
  assert.ok(jobs.length);
  assert.doesNotMatch(JSON.stringify(jobs), new RegExp(secret));
});
