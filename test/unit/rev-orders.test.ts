import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, test } from 'node:test';
import type { Order, Orders, Course } from '../../src/contracts/orders';

process.env.OVELIO_DEV_PREVIEW = 'true';
delete process.env.DATABASE_URL;
delete process.env.STRIPE_SECRET_KEY;

const { db } = await import('../../src/server/db');
const { revenueModule } = await import('../../src/server/revenue/module');
const { searchContacts } = await import('../../src/server/directory');
const { DEV_PREVIEW_USER: user } = await import('../../src/server/dev-preview');
after(() => db.close());

async function consoleCall<T>(path: string, body?: unknown): Promise<T> {
  const method = body === undefined ? 'GET' : 'POST';
  const entry = revenueModule.endpoints.find(item => item.method === method && item.path.test('revenue/' + path));
  assert.ok(entry, method + ' ' + path);
  const request = new Request('http://localhost/api/console/revenue/' + path, { method, body: body === undefined ? undefined : JSON.stringify(body) });
  const response = await entry.handler({ request, user, params: entry.path.exec('revenue/' + path)!.slice(1), query: new URLSearchParams() });
  return (response instanceof Response ? await response.json() : response) as T;
}

const lesson = { module: 'Introductions', title: 'First lesson', body: 'Private <script>example</script>', question: 'Two plus two?', answer: 'four', day: 0 };
const [contact, other, buyer] = await searchContacts('');

async function setup(lessons = [lesson]) {
  const product = await consoleCall<{ id: string }>('products', { name: 'Safety training', unitPrice: 20, currency: 'GBP' });
  const course = await consoleCall<Course>('courses', { title: 'Team training', productId: product.id, days: 30, lessons });
  const input = { productId: product.id, contactId: contact.id, courseId: course.id, requestId: randomUUID(), total: 20, currency: 'GBP' };
  return { input, course };
}

test('ORD-01 one order, one invoice and one settlement across repeated submissions', async () => {
  const { input } = await setup();
  input.contactId = buyer.id;
  const [order, retry] = await Promise.all([consoleCall<Order>('orders', input), consoleCall<Order>('orders', input)]);
  assert.equal(retry.id, order.id);
  assert.equal(order.status, 'Awaiting payment');
  await assert.rejects(consoleCall('orders', { ...input, contactId: other.id }), /different order/);
  await assert.rejects(consoleCall('orders', { ...input, requestId: randomUUID(), total: 1 }), /price/i);
  const pay = () => consoleCall('invoices/' + order.invoiceId + '/payments', { amount: 20 });
  const results = await Promise.allSettled([pay(), pay()]);
  assert.equal(results.filter(r => r.status === 'fulfilled').length, 1);
  const paid = (await consoleCall<{ items: Order[] }>('orders')).items.find(row => row.id === order.id)!;
  assert.equal(paid.status, 'Active');
  assert.equal(paid.paid, 20);
});

const portal = async (cookie = '', form?: Record<string, string>, origin = 'http://localhost') => {
  const { GET, POST } = await import('../../src/app/(public)/portal/access/route');
  const request = new Request('http://localhost/portal/access', {
    method: form ? 'POST' : 'GET', headers: { origin, cookie }, body: form ? new URLSearchParams(form) : undefined,
  });
  return form ? POST(request) : GET(request);
};

const invite = (order: Order) => consoleCall<{ code: string }>('orders/' + order.id, { action: 'invite' });
async function signIn(order: Order) {
  const { code } = await invite(order);
  const result = await portal('', { action: 'login', code });
  assert.equal(result.status, 303);
  const cookie = result.headers.get('set-cookie')!;
  assert.match(cookie, /HttpOnly/);
  assert.doesNotMatch(cookie, new RegExp(code));
  assert.equal((await portal('', { action: 'login', code })).status, 401);
  return cookie.split(';')[0];
}

test('ORD-02 unique login, private progress, no access before payment, no cross-member access or stale session', async () => {
  const { input } = await setup();
  const order = await consoleCall<Order>('orders', input);
  const cookie = await signIn(order);
  const hidden = await portal(cookie);
  assert.equal(hidden.headers.get('cache-control'), 'no-store');
  assert.doesNotMatch(await hidden.text(), /First lesson|Private/);
  const attempt = { action: 'complete', order: order.id, lesson: '0', answer: 'four' };
  assert.equal((await portal(cookie, attempt)).status, 403);
  await consoleCall('invoices/' + order.invoiceId + '/payments', { amount: 20 });
  const stranger = await consoleCall<Order>('orders', { ...input, requestId: randomUUID(), contactId: other.id });
  const wrong = await signIn(stranger);
  assert.doesNotMatch(await (await portal(wrong)).text(), new RegExp(order.invoiceNumber));
  assert.equal((await portal(wrong, attempt)).status, 403);
  assert.equal((await portal(cookie, attempt, 'https://other.example')).status, 403);
  const body = await (await portal(cookie)).text();
  assert.match(body, /Private &lt;script&gt;/);
  assert.doesNotMatch(body, /four|<script>/);
  assert.equal((await portal(cookie, { ...attempt, answer: 'five' })).status, 303);
  assert.doesNotMatch(await (await portal(cookie)).text(), /Certificate of completion/);
  await Promise.all([portal(cookie, attempt), portal(cookie, attempt)]);
  assert.match(await (await portal(cookie)).text(), /Certificate of completion/);
  await consoleCall('orders/' + order.id, { action: 'signout' });
  assert.doesNotMatch(await (await portal(cookie)).text(), /Certificate of completion|Private/);
  assert.equal((await portal(cookie, attempt)).status, 401);
});

test('ORD-03 unreleased lessons stay private, trials are single-use, renewals keep progress, revocation takes effect immediately', async () => {
  const { input } = await setup([{ ...lesson, title: 'Start today' }, { ...lesson, body: 'Not available today', title: 'Later', day: 10 }]);
  const order = await consoleCall<Order>('orders', { ...input, trialDays: 2 });
  assert.equal(order.status, 'Trial');
  const cookie = await signIn(order);
  assert.match(await (await portal(cookie)).text(), /Start today/);
  const attempt = { action: 'complete', order: order.id, lesson: '0', answer: 'four' };
  await portal(cookie, attempt);
  assert.equal((await portal(cookie, { ...attempt, lesson: '1' })).status, 403);
  assert.doesNotMatch(await (await portal(cookie)).text(), /Not available today/);
  await consoleCall('invoices/' + order.invoiceId + '/payments', { amount: 20 });
  await assert.rejects(consoleCall('orders', { ...input, requestId: randomUUID() }), /Renew after/);
  await db.query("UPDATE rev_invoices SET paid_at = now() - interval '31 days' WHERE id = $1", [order.invoiceId]);
  assert.doesNotMatch(await (await portal(cookie)).text(), /Start today/);
  await assert.rejects(consoleCall('orders', { ...input, requestId: randomUUID(), trialDays: 2 }), /first order/);
  const renewal = await consoleCall<Order>('orders', { ...input, requestId: randomUUID() });
  await consoleCall('invoices/' + renewal.invoiceId + '/payments', { amount: 20 });
  assert.match(await (await portal(cookie)).text(), /Start today · Completed/);
  await consoleCall('orders/' + renewal.id, { action: 'revoke' });
  assert.doesNotMatch(await (await portal(cookie)).text(), /Start today/);
  assert.equal((await portal(cookie, { ...attempt, order: renewal.id })).status, 403);
});

test('ORD-04 wrong currency and refund-before-payment never grant access, replayed cumulative refunds settle once', async () => {
  const { handleStripeEvent } = await import('../../src/server/revenue/stripe');
  const { input } = await setup([{ ...lesson, title: 'Settled orders only' }]);
  const order = await consoleCall<Order>('orders', input);
  const cookie = await signIn(order);
  const intent = 'pi_' + randomUUID();
  const paid = (currency: string) => ({ id: randomUUID(), type: 'checkout.session.completed', data: { object: {
    id: 'cs_order', payment_status: 'paid', payment_intent: intent, currency, amount_total: 2000, metadata: { invoice_id: order.invoiceId },
  } } });
  const refund = (amount: number) => ({ id: randomUUID(), type: 'charge.refunded', data: { object: {
    id: 'ch_order', payment_intent: intent, amount_refunded: amount, currency: 'gbp',
  } } });
  await handleStripeEvent(paid('eur'));
  assert.doesNotMatch(await (await portal(cookie)).text(), /Settled orders only/);
  await handleStripeEvent(refund(100));
  const charge = paid('gbp');
  await Promise.all([handleStripeEvent(charge), handleStripeEvent(charge)]);
  assert.doesNotMatch(await (await portal(cookie)).text(), /Settled orders only/);
  await Promise.all([handleStripeEvent(refund(300)), handleStripeEvent(refund(1000)), handleStripeEvent(refund(1000))]);
  const result = (await consoleCall<Orders>('orders')).items.find(o => o.id === order.id)!;
  assert.equal(result.status, 'Refunded');
  assert.equal(result.refunded, 10);
  assert.equal(result.paid, 20);
});

test('ORD-05 fulfilment requires payment, refunds block repeat fulfilment and session revocation survives replay', async () => {
  const { input } = await setup();
  const order = await consoleCall<Order>('orders', { ...input, courseId: null });
  const fulfil = () => consoleCall('orders/' + order.id, { action: 'fulfil' });
  await assert.rejects(fulfil(), /settled/);
  const paid = await consoleCall<{ payments: {id: string}[] }>('invoices/' + order.invoiceId + '/payments', { amount: 20 });
  await fulfil();
  await assert.rejects(fulfil(), /settled/);
  const { code } = await invite(order);
  const cookie = await signIn(order);
  assert.equal((await portal('', { action: 'login', code })).status, 401);
  await consoleCall('payments/' + paid.payments[0].id + '/refund', { amount: 20 });
  await assert.rejects(fulfil(), /settled/);
  assert.match(await (await portal(cookie)).text(), /Refunded/);
  await portal(cookie, { action: 'logout' });
  assert.doesNotMatch(await (await portal(cookie)).text(), new RegExp(order.invoiceNumber));
});
