import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';

process.env.OWNVERO_CRM_DEV_PREVIEW = 'true';
delete process.env.DATABASE_URL;
const { db } = await import('../../src/server/db');
const { upsertContact } = await import('../../src/server/directory');
const { setMailTransport, sendEmail } = await import('../../src/server/mailer');
const { listEvents } = await import('../../src/server/events');
before(async () => { await db.query('SELECT 1'); });
after(async () => { setMailTransport(undefined); await db.close(); });

async function message(key: string) {
  const { contact } = await upsertContact({ email: key + '@example.test', consent: 'opted_in', evidence: 'Synthetic fixture', source: 'test' });
  return { to: contact.email, subject: 'One invitation', html: '<p>Invitation</p>', category: 'marketing' as const, source: 'test', idempotencyKey: key };
}

test('B14-01 simultaneous workers claim a single handoff before SMTP and emit one acceptance', async () => {
  const input = await message('concurrent');
  const sent: string[] = [];
  setMailTransport({ async sendMail(mail: { messageId: string }) {
    sent.push(mail.messageId);
    await new Promise(resolve => setTimeout(resolve, 25));
    return { messageId: mail.messageId };
  } } as never);
  const results = await Promise.all(Array.from({ length: 8 }, () => sendEmail(input)));
  const id = results[0].messageId;
  assert.equal(sent.length, 1);
  assert.ok(sent[0].startsWith('<' + id + '@'));
  assert.ok(results.every(result => result.messageId === id));
  assert.equal(results.filter(result => !result.duplicate && result.status === 'sent').length, 1);
  assert.equal((await listEvents({ entityId: id, types: ['email.sent'] })).length, 1);
  assert.equal((await sendEmail(input)).status, 'sent');
  await assert.rejects(sendEmail({ ...input, to: 'wrong@example.test' }), { status: 409 });
});

test('B14-02 acknowledgement loss quarantines matching sends, including requests without a key', async () => {
  const input = await message('lost');
  let attempts = 0;
  setMailTransport({ async sendMail() {
    ++attempts;
    throw Object.assign(new Error('Internal password: fixture-secret'), { responseCode: 451 });
  } } as never);
  const first = await sendEmail(input);
  assert.equal(first.status, 'unconfirmed');
  assert.doesNotMatch(first.reason, /fixture-secret/);
  for (const idempotencyKey of [input.idempotencyKey, undefined, 'changed-key']) {
    const retry = await sendEmail({ ...input, idempotencyKey });
    assert.equal(retry.duplicate, true);
    assert.equal(retry.messageId, first.messageId);
  }
  assert.equal(attempts, 1);
  assert.equal((await listEvents({ entityId: first.messageId })).length, 0);
});

test('B13-01 signed delivery authoritatively reconciles ambiguous SMTP exactly once', async () => {
  const input = await message('signed');
  setMailTransport({ sendMail: async () => { throw new Error('Lost connection'); } } as never);
  const first = await sendEmail(input);
  const { POST } = await import('../../src/app/api/public/delivery/route');
  const { createHmac } = await import('node:crypto');
  const secret = 'Synthetic receipt signing secret for local tests';
  process.env.DELIVERY_WEBHOOK_SECRET = secret;
  const event = { eventId: 'provider:1', messageId: first.messageId, email: input.to, type: 'delivered', occurredAt: new Date().toISOString() };
  const post = (data = event, age = 0, key = secret) => {
    const body = JSON.stringify(data);
    const timestamp = String(Math.floor(Date.now() / 1000) - age);
    const signature = createHmac('sha256', key).update(timestamp + '.' + body).digest('hex');
    return POST(new Request('https://workspace.test/api/public/delivery', { method: 'POST', body,
      headers: { 'x-ownvero-crm-timestamp': timestamp, 'x-ownvero-crm-signature': 'sha256=' + signature } }));
  };
  assert.equal((await post(event, 301)).status, 401);
  assert.equal((await post(event, -303)).status, 401);
  assert.equal((await post(event, 0, 'other workspace')).status, 401);
  assert.equal((await post({ ...event, email: 'other@example.test' })).status, 404);
  assert.equal((await post({ ...event, type: 'open' })).status, 400);
  assert.equal((await sendEmail(input)).status, 'unconfirmed');
  const results = await Promise.all([post(), post()]);
  assert.deepEqual(results.map(res => res.status).sort(), [200, 202]);
  assert.equal((await post({ ...event, type: 'complaint' })).status, 409);
  assert.equal((await sendEmail(input)).status, 'sent');
  assert.deepEqual((await listEvents({ entityId: event.messageId })).map(e => e.type).sort(), ['email.delivered', 'email.sent']);
});

test('B14-03 policy gateway holds unresolved retries despite changed SMTP Message-Id and records one Listmonk recipient', async () => {
  const { relayEngineEmail } = await import('../../src/server/engine-email');
  const { applyEmailReceipt } = await import('../../src/server/email-receipts');
  const { canEmail } = await import('../../src/server/directory');
  const input = await message('engine');
  const packets: Buffer[] = [];
  const recipients = [input.to];
  const campaign = 'a0e2ea54-7c4e-46c6-873f-b8bfabef7150';
  const raw = (id: string) => Buffer.from('Message-Id: <' + id + '@example.test>\r\nX-Listmonk-Campaign: ' + campaign + '\r\nSubject: Example\r\n\r\nBody');
  const relay = async (data: Buffer) => { packets.push(data); throw new Error('ACK lost'); };
  await assert.rejects(relayEngineEmail('listmonk', recipients, raw('first'), relay), /ACK lost/);
  await assert.rejects(relayEngineEmail('listmonk', recipients, raw('retry'), relay), /confirmation/);
  assert.equal(packets.length, 1);
  const id = /^X-Ownvero-CRM-Delivery-Id: ([a-f0-9-]+)\r\n/.exec(packets[0].toString())?.[1];
  assert.ok(id);
  const event = { eventId: 'lm-1', email: input.to, messageId: id, occurredAt: new Date(), type: 'complaint' as const };
  assert.equal(await applyEmailReceipt(event), false);
  assert.equal(await applyEmailReceipt(event), true);
  assert.equal((await canEmail(input.to)).allowed, false);
  await relayEngineEmail('listmonk', recipients, raw('retry'), relay);
  assert.equal(packets.length, 1);
});

test('B14-04 current administrators can reconcile a stale reservation once, never a mailbox send', async () => {
  const { deliveryReport, reviewHandoff } = await import('../../src/server/studio/receipts');
  const { DEV_PREVIEW_USER } = await import('../../src/server/dev-preview');
  const actor = DEV_PREVIEW_USER.id;
  const input = await message('review');
  let sent = 0;
  setMailTransport({ sendMail: async () => { sent++; throw new Error('timeout'); } } as never);
  const { messageId } = await sendEmail(input);
  const review = () => reviewHandoff(actor, messageId, { decision: 'accepted', evidence: 'relay-log-7616' });
  await assert.rejects(review(), { status: 409 });
  await db.query("UPDATE messages SET created_at = now() - interval '20 minutes', mailbox_id = gen_random_uuid() WHERE id = $1", [messageId]);
  await assert.rejects(review(), { status: 409 });
  assert.ok(!(await deliveryReport(actor, 'pending', 1)).items.some(row => row.id === messageId));
  await db.query('UPDATE messages SET mailbox_id = NULL WHERE id = $1', [messageId]);
  await db.query('UPDATE users SET disabled_at = now() WHERE id = $1', [actor]);
  try {
    await assert.rejects(review(), { status: 403 });
    await assert.rejects(deliveryReport(actor, 'pending', 1), { status: 403 });
  } finally { await db.query('UPDATE users SET disabled_at = NULL WHERE id = $1', [actor]); }
  assert.ok((await deliveryReport(actor, 'pending', 1)).items.some(row => row.id === messageId));
  const results = await Promise.allSettled([review(), review()]);
  assert.equal(results.filter(result => result.status === 'fulfilled').length, 1);
  assert.equal((await sendEmail(input)).status, 'sent');
  assert.equal(sent, 1);
  assert.deepEqual((await listEvents({ entityId: messageId })).map(e => e.type), ['email.sent']);
  const { rows } = await db.query('SELECT * FROM audit_log WHERE entity_id = $1 AND actor_id = $2', [messageId, actor]);
  assert.equal(rows.length, 1);
});

test('B13-02 targeted adverse receipts suppress once, including when delivery is reported later', async () => {
  const { applyEmailReceipt } = await import('../../src/server/email-receipts');
  const { canEmail } = await import('../../src/server/directory');
  const { deliveryReport } = await import('../../src/server/studio/receipts');
  const { DEV_PREVIEW_USER } = await import('../../src/server/dev-preview');
  setMailTransport({ sendMail: async () => ({}) } as never);
  for (const type of ['unsubscribe', 'complaint', 'bounce'] as const) {
    const input = await message(type);
    const { messageId } = await sendEmail(input);
    const event = { eventId: 'event:' + type, type, email: input.to, messageId, occurredAt: new Date() };
    assert.equal(await applyEmailReceipt(event), false);
    assert.equal(await applyEmailReceipt({ ...event, eventId: event.eventId + ':copy' }), true);
    await applyEmailReceipt({ ...event, type: 'delivered', eventId: event.eventId + ':delivered' });
    assert.equal((await canEmail(input.to)).allowed, false);
    assert.equal((await sendEmail({ ...input, idempotencyKey: 'after:' + type })).status, 'blocked');
    const list = await deliveryReport(DEV_PREVIEW_USER.id, type, 1);
    assert.equal(list.items.filter(item => item.id === messageId).length, 1);
    assert.ok(!JSON.stringify(list).includes(input.to));
  }
});

test('B14-05 the gateway retries explicit temporary rejections but waits after a dropped connection', async () => {
  const { relayEngineEmail } = await import('../../src/server/engine-email');
  const input = await message('temporary');
  const raw = (id: string) => Buffer.from('Message-ID: <' + id + '@example.test>\r\nSubject: Monthly update\r\n\r\nA');
  const send = async (id: string, send: () => Promise<unknown>) => relayEngineEmail('mautic', [input.to], raw(id), send);
  await assert.rejects(send('first', async () => { throw Object.assign(new Error('temporary'), { responseCode: 452 }); }), /temporary/);
  await assert.rejects(send('first', async () => { throw new Error('dropped'); }), /dropped/);
  await assert.rejects(send('another', async () => assert.fail('unexpected replay')), /confirmation/);
});

test('B15-01 campaign delivery totals require signed evidence and exclude test and private messages', async () => {
  const { applyEmailReceipt } = await import('../../src/server/email-receipts');
  const { campaignPerformance } = await import('../../src/server/journeys/campaigns');
  const { rows: [campaign] } = await db.query("INSERT INTO marketing_campaigns (name, utm_campaign) VALUES ('Synthetic attribution', 'b15-attribution') RETURNING id");
  const input = { ...await message('campaign'), campaignId: campaign.id };
  setMailTransport({ sendMail: async () => ({}) } as never);
  const { messageId } = await sendEmail(input);
  assert.equal((await campaignPerformance(campaign.id)).emails.delivered, 0);
  const event = { eventId: 'campaign:receipt', type: 'delivered' as const, email: input.to, messageId, occurredAt: new Date() };
  await applyEmailReceipt(event);
  await applyEmailReceipt(event);
  assert.equal((await campaignPerformance(campaign.id)).emails.delivered, 1);
  await db.query("UPDATE messages SET category = 'test' WHERE id = $1", [messageId]);
  assert.equal((await campaignPerformance(campaign.id)).emails.delivered, 0);
  await db.query("UPDATE messages SET category = 'sales', mailbox_id = gen_random_uuid() WHERE id = $1", [messageId]);
  assert.equal((await campaignPerformance(campaign.id)).emails.delivered, 0);
  await assert.rejects(applyEmailReceipt(event), { status: 404 });
});

test('B15-02 studio test messages are creator-only even for administrators and become inaccessible on revocation', async () => {
  const { studioModule } = await import('../../src/server/studio/module');
  const { devPreviewTeam } = await import('../../src/server/dev-preview');
  const [admin, owner] = devPreviewTeam();
  const designId = (await db.query("SELECT id FROM designs WHERE kind='email' LIMIT 1")).rows[0].id;
  const path = 'studio/designs/' + designId + '/messages';
  const { messageId } = await sendEmail({ ...await message('owned'), createdBy: owner.id, category: 'test', designId });
  const read = async (path: string, actor: typeof owner) => {
    const entry = studioModule.endpoints.find(endpoint => endpoint.method === 'GET' && endpoint.path.test(path))!;
    return entry.handler({ user: actor, request: new Request('https://workspace.test/' + path), params: entry.path.exec(path)!.slice(1), query: new URLSearchParams() });
  };
  const detail = 'studio/messages/' + messageId;
  await read(detail, owner);
  await assert.rejects(read(detail, admin), { status: 404 });
  assert.deepEqual(await read(path, admin), { items: [] });
  await db.query('UPDATE users SET disabled_at = now() WHERE id = $1', [owner.id]);
  try { await assert.rejects(read(detail, owner), { status: 404 }); }
  finally { await db.query('UPDATE users SET disabled_at = NULL WHERE id = $1', [owner.id]); }
});

test('C14-05 a sender losing record access during message preparation is blocked before relay', async () => {
  const input = await message('reassigned');
  let checks = 0;
  let attempts = 0;
  setMailTransport({ async sendMail() { attempts++; } } as never);
  const result = await sendEmail({ ...input, verifyAuthority: async () => {
    checks++;
    const reserved = await db.query("SELECT 1 FROM messages WHERE idempotency_key=$1 AND status='unconfirmed'", [input.idempotencyKey]);
    assert.equal(reserved.rows.length, 1);
    return false;
  } });
  assert.equal(checks, 1);
  assert.equal(result.status, 'blocked');
  assert.equal((await sendEmail(input)).status, 'blocked');
  assert.equal(attempts, 0);
});
