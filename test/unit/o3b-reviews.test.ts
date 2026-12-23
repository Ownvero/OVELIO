import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import type { ContactReviews } from '../../src/contracts/reviews';

process.env.OWNVERO_CRM_DEV_PREVIEW = 'true';
delete process.env.DATABASE_URL;
delete process.env.SMTP_GATEWAY_HOST;
delete process.env.SMTP_OWNVERO_CRM_PASSWORD;
const { db } = await import('../../src/server/db');
const { crmModule } = await import('../../src/server/crm/module');
const { devPreviewCompany } = await import('../../src/server/dev-preview');
const { setMailTransport } = await import('../../src/server/mailer');
const { assignOwner } = await import('../../src/server/crm/people');
const { upsertContact } = await import('../../src/server/directory');
setMailTransport(null);
after(async () => { setMailTransport(undefined); await db.close(); });

const admin = { id: '00000000-0000-4000-8000-000000000001', email: 'dev@ownvero-crm.test', name: 'Developer Test', role: 'admin' as const };
const marketer = { id: '00000000-0000-4000-8000-000000000002', email: 'maya@ownvero-crm.test', name: 'Maya Chen', role: 'marketer' as const };
const setting = 'crm/review-link';
const pathFor = (contact: number) => 'crm/contacts/' + contact + '/reviews';
const validUrl = 'https://reviews.ownvero.co.uk/write?place=1&channel=email';
async function call<T = unknown>(method: string, path: string, body?: unknown): Promise<T> {
  const endpoint = crmModule.endpoints.find(item => item.method === method && item.path.test(path));
  assert.ok(endpoint, method + ' ' + path);
  assert.equal(endpoint.role, path === setting ? 'admin' : 'marketer');
  const request = new Request('http://localhost/api/console/' + path, { method, body: body ? JSON.stringify(body) : undefined });
  return await endpoint.handler({
    request, user: path === setting ? admin : marketer, params: endpoint.path.exec(path)!.slice(1), query: new URLSearchParams(),
  }) as T;
}
const configure = (url: string) => call('PUT', setting, { url });
const view = (id: number) => call<ContactReviews>('GET', pathFor(id));
const send = (id: number, requestKey: string) => call<{ duplicate: boolean }>('POST', pathFor(id), { requestKey });

test('O3B-15 only administrators configure a public HTTPS review destination and sends require a postal address', async () => {
  for (const url of ['http://reviews.ownvero.co.uk', 'https://review:password@reviews.ownvero.co.uk', 'https://localhost/', 'https://127.0.0.1/', 'https://[::1]', 'https://x.local/', 'https://example.com', 'https://a.co.uk/{{contact.email}}']) {
    await assert.rejects(configure(url), { status: 400 });
  }
  await assignOwner('contact', [1, 2], marketer.id, admin);
  await configure('');
  await assert.rejects(send(1, (await view(1)).requestKey), { status: 409 });
  await configure(validUrl);
  const profile = devPreviewCompany();
  const saved = profile.postalAddress;
  try {
    profile.postalAddress = '';
    await assert.rejects(send(1, (await view(1)).requestKey), /postal address/);
  } finally { profile.postalAddress = saved; }
  const state = await view(1);
  await assert.rejects(call('POST', pathFor(1), { requestKey: state.requestKey, to: 'other@example.test' }), /Unrecognized key/);
  await assert.rejects(send(2, state.requestKey), { status: 409 });
  await configure('https://reviews.ownvero.co.uk/changed');
  await assert.rejects(send(1, state.requestKey), { status: 409 });
  assert.deepEqual((await view(1)).history, []);
  await assert.rejects(view(99999999), { status: 404 });
});

test('O3B-16 a review email respects consent, suppression and a missing relay, with an audited result and compliant footer', async () => {
  await configure(validUrl);
  await assignOwner('contact', [1], marketer.id, admin);
  const granted = (await view(1)).requestKey;
  await assignOwner('contact', [1], admin.id, admin);
  await assert.rejects(view(1), { status: 403 });
  await assert.rejects(send(1, granted), { status: 403 });
  await assignOwner('contact', [1, 2, 4, 5], marketer.id, admin);
  for (const contactId of [1, 4, 5]) {
    const first = await view(contactId);
    await send(contactId, first.requestKey);
    const { history } = await view(contactId);
    assert.equal(history.length, 1);
    assert.equal(history[0].status, contactId === 1 ? 'not_sent' : 'blocked');
    const message = (await db.query('SELECT * FROM messages WHERE source = $1 AND contact_id = $2', ['crm:review', contactId])).rows[0];
    assert.equal(message.category, 'marketing');
    assert.equal(message.created_by, marketer.id);
    assert.equal(message.to_email, first.email);
    assert.match(message.html, /\/u\/[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/);
    assert.ok(message.html.includes(devPreviewCompany().postalAddress));
    assert.equal((await db.query("SELECT 1 FROM audit_log WHERE action = $1 AND entity_type = 'contact' AND entity_id = $2 AND actor_id = $3",
      ['review_request.' + history[0].status, String(contactId), marketer.id])).rows.length, 1);
  }
  assert.equal((await view(2)).history.length, 0);
});

test('O3B-17 concurrent confirmations claim one send before relay and retries cannot double send', async () => {
  await configure(validUrl);
  const { contact } = await upsertContact({ email: 'review-test@example.test', consent: 'opted_in', source: 'test', evidence: 'Unit test' });
  const deliveries: string[] = [];
  setMailTransport({ sendMail: async (mail: { to: string }) => { deliveries.push(mail.to); return { messageId: '<local@test>' }; } } as never);
  try {
    const { requestKey } = await view(contact.id);
    const replies = await Promise.all([send(contact.id, requestKey), send(contact.id, requestKey)]);
    assert.equal(replies.filter(item => !item.duplicate).length, 1);
    assert.equal((await send(contact.id, requestKey)).duplicate, true);
    assert.deepEqual(deliveries, [contact.email]);
    const sent = await view(contact.id);
    assert.deepEqual(sent.history.map(item => item.status), ['sent']);
    setMailTransport({ sendMail: async () => { throw Object.assign(new Error('Local gateway rejected'), { responseCode: 552 }); } } as never);
    await send(contact.id, sent.requestKey);
    assert.deepEqual((await view(contact.id)).history.map(item => item.status), ['failed', 'sent']);
  } finally { setMailTransport(null); }
});
