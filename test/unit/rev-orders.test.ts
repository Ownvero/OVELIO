import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, test } from 'node:test';
import type { Order, Orders, Course } from '../../src/contracts/orders';

process.env.OWNVERO_CRM_DEV_PREVIEW = 'true';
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

test('ORD-07 course discussion is private, moderated and closed to revoked members', async () => {
  const { input } = await setup();
  const first = await consoleCall<Order>('orders', { ...input, trialDays: 3 });
  const second = await consoleCall<Order>('orders', { ...input, contactId: other.id, trialDays: 3, requestId: randomUUID() });
  const writer = await signIn(first);
  const peer = await signIn(second);
  const data = { action: 'post', order: first.id, alias: 'Tulip', bio: 'Gardener', body: 'Plant <b>bulbs</b>', request: randomUUID() };
  assert.equal((await portal(writer, data)).status, 303);
  assert.equal((await portal(writer, data)).status, 303);
  assert.doesNotMatch(await (await portal(peer)).text(), /bulbs/);
  const pending = await consoleCall<{ items: { id: string }[] }>('discussion');
  assert.equal(pending.items.length, 1);
  const thread = pending.items[0].id;
  const reply = { ...data, order: second.id, alias: 'Rose', body: 'After winter?', parent: thread, request: randomUUID() };
  assert.equal((await portal(peer, reply)).status, 403);
  const moderate = (id: string, decision: string) => consoleCall('discussion/' + id, { decision });
  await moderate(thread, 'publish');
  const visible = await (await portal(peer)).text();
  assert.match(visible, /Plant &lt;b&gt;bulbs&lt;\/b&gt;/);
  assert.doesNotMatch(visible, new RegExp(contact.email));
  assert.equal((await portal(peer, reply)).status, 303);
  const [child] = (await consoleCall<typeof pending>('discussion')).items;
  await moderate(child.id, 'publish');
  assert.match(await (await portal(writer)).text(), /After winter\?/);
  await consoleCall('orders/' + first.id, { action: 'revoke' });
  assert.equal((await portal(writer, { ...data, request: randomUUID() })).status, 403);
  assert.doesNotMatch(await (await portal(writer)).text(), /After winter\?/);
  await moderate(thread, 'hide');
  assert.doesNotMatch(await (await portal(peer)).text(), /After winter\?|bulbs/);
});

test('ORD-08 reuse a hosted checkout until expiry and reconcile an older session after a later checkout', async () => {
  const { createCheckout, handleStripeEvent } = await import('../../src/server/revenue/stripe');
  const { input } = await setup();
  const order = await consoleCall<Order>('orders', input);
  const savedFetch = globalThis.fetch;
  const row = (await db.query<import('../../src/server/revenue/shared').InvoiceRow>('SELECT * FROM rev_invoices WHERE id = $1', [order.invoiceId])).rows[0];
  try {
    process.env.STRIPE_SECRET_KEY = 'sk_test_fixture';
    let attempts = 0;
    globalThis.fetch = async () => {
      const id = 'cs_' + ++attempts;
      return Response.json({ id, url: 'https://checkout.stripe.com/pay/' + id, expires_at: Math.floor(Date.now()/1000) + 3600 });
    };
    const [one, two] = await Promise.all([createCheckout(row), createCheckout(row)]);
    assert.equal(one, two);
    assert.equal(attempts, 1);
    await db.query("UPDATE rev_checkout_sessions SET expires_at = now() - interval '1 minute' WHERE invoice_id = $1", [row.id]);
    assert.notEqual(await createCheckout(row), one);
    const settle = (amount: number) => handleStripeEvent({ id: randomUUID(), type: 'checkout.session.completed', data: { object: {
      id: 'cs_1', payment_intent: 'pi_replay', currency: 'gbp', payment_status: 'paid', amount_total: amount, metadata: { invoice_id: row.id },
    } } });
    assert.match(await settle(2500), /mismatch/);
    assert.match(await settle(2000), /payment recorded/);
  } finally {
    globalThis.fetch = savedFetch;
    delete process.env.STRIPE_SECRET_KEY;
  }
});

test('ORD-09 opt-in order attribution, partner isolation, reviewed payouts and partial refund recovery', async () => {
  const { input } = await setup();
  const order = await consoleCall<Order>('orders', { ...input, courseId: null });
  const cookie = await signIn(order);
  const create = (contactId: number) => consoleCall<{ id: string }>('partners', {
    title: 'Referral programme', contactId, days: 30, percent: 12.5,
  });
  const mine = await create(contact.id);
  const affiliate = await create(other.id);
  const link = 'http://localhost/portal/access?ref=' + affiliate.id;
  const { GET } = await import('../../src/app/(public)/portal/access/route');
  const page = await GET(new Request(link, { headers: { cookie } }));
  assert.match(await page.text(), /Referral programme/);
  const claim = (ref: string) => portal(cookie, { action: 'refer', order: order.id, ref });
  assert.equal((await claim(mine.id)).status, 403);
  assert.equal((await claim(affiliate.id)).status, 303);
  assert.equal((await claim(affiliate.id)).status, 403);
  const ledger = async () => (await consoleCall<{ items: { id: string; earned: number; paid: number; balance: number }[] }>('commissions')).items.find(row => row.id === order.id)!;
  const record = (action: string, amount: number, reference?: string) => consoleCall('commissions/' + order.id, { action, amount, reference });
  assert.equal((await ledger()).earned, 0);
  await assert.rejects(record('approve', 2.5), /changed/);
  const invoice = await consoleCall<{ payments: { id: string }[] }>('invoices/' + order.invoiceId + '/payments', { amount: 20 });
  const refund = (amount: number) => consoleCall('payments/' + invoice.payments[0].id + '/refund', { amount });
  assert.equal((await ledger()).earned, 2.5);
  await assert.rejects(record('pay', 2.5, 'bank 100'), /approval/);
  await record('approve', 2.5);
  await refund(4);
  assert.equal((await ledger()).earned, 2);
  await assert.rejects(record('pay', 2, 'bank 100'), /approval/);
  await record('approve', 2);
  const results = await Promise.allSettled([record('pay', 2, 'bank 100'), record('pay', 2, 'bank 101')]);
  assert.equal(results.filter(r => r.status === 'fulfilled').length, 1);
  await refund(16);
  assert.equal((await ledger()).balance, -2);
  await record('recover', 2, 'recovery 1');
  assert.equal((await ledger()).balance, 0);
  assert.equal((await ledger()).paid, 0);
});

test('ORD-10 expired and disabled referrals cannot earn new commissions', async () => {
  const { input } = await setup();
  const order = await consoleCall<Order>('orders', { ...input, courseId: null });
  const cookie = await signIn(order);
  const affiliate = await consoleCall<{ id: string }>('partners', { title: 'Short offer', contactId: other.id, days: 1, percent: 10 });
  const ref = affiliate.id;
  assert.equal((await portal(cookie, { action: 'refer', order: order.id, ref })).status, 303);
  await db.query("UPDATE rev_referrals SET expires_at = now() - interval '1 hour' WHERE order_id = $1", [order.id]);
  await consoleCall('invoices/' + order.invoiceId + '/payments', { amount: 20 });
  const line = (await consoleCall<{ items: { id: string; earned: number }[] }>('commissions')).items.find(row => row.id === order.id)!;
  assert.equal(line.earned, 0);
  await consoleCall('partners/' + ref + '/stop', {});
  const otherOrder = await consoleCall<Order>('orders', { ...input, courseId: null, requestId: randomUUID() });
  assert.equal((await portal(cookie, { action: 'refer', order: otherOrder.id, ref })).status, 403);
});

test('ORD-11 inactive administrators, erasure and stale sessions cannot authorise membership operations', async () => {
  const { input } = await setup();
  const order = await consoleCall<Order>('orders', { ...input, trialDays: 1 });
  const cookie = await signIn(order);
  const { emailKey } = await import('../../src/server/config');
  const { recordPayment } = await import('../../src/server/revenue/invoices');
  await db.query('UPDATE users SET disabled_at = now() WHERE id = $1', [user.id]);
  try {
    await assert.rejects(invite(order), /active administrator/);
    await assert.rejects(recordPayment({ invoiceId: order.invoiceId, provider: 'manual', amount: 20, actorId: user.id }), /administrator/);
  } finally {
    await db.query('UPDATE users SET disabled_at = NULL WHERE id = $1', [user.id]);
  }
  await db.query("INSERT INTO suppressions (email_key,reason) VALUES ($1,'unsubscribe')", [emailKey(contact.email)]);
  assert.match(await (await portal(cookie)).text(), /First lesson/, 'Unsubscribing from marketing leaves purchases alone');
  await db.query("UPDATE suppressions SET reason = 'erasure' WHERE email_key = $1", [emailKey(contact.email)]);
  assert.doesNotMatch(await (await portal(cookie)).text(), /First lesson/);
  await assert.rejects(invite(order), /erasure/);
  await assert.rejects(consoleCall('orders', { ...input, courseId: null, requestId: randomUUID() }), /erasure/);
  const { retirePortal } = await import('../../src/server/revenue/privacy');
  await retirePortal(db, contact.id);
  await retirePortal(db, contact.id, true);
  await db.query('DELETE FROM suppressions WHERE email_key = $1', [emailKey(contact.email)]);
  assert.doesNotMatch(await (await portal(cookie)).text(), /First lesson/);
});

test('ORD-12 mixed basket uses checked prices, creates one itemised invoice and fulfils individual lines once', async () => {
  const { input } = await setup();
  const rates = await consoleCall<{ items: {id: string; name: string}[] }>('tax-rates', { name: 'Order tax', rate: 20 });
  const product = await consoleCall<{id: string}>('products', {
    name: 'Field guide', unitPrice: 3.75, currency: 'GBP', taxRateId: rates.items.find(r => r.name === 'Order tax')!.id,
  });
  const items = [{ productId: input.productId, total: 20 }, { productId: product.id, quantity: 3, total: 13.5 }];
  const cart = { items, contactId: buyer.id, currency: 'GBP', total: 33.5, requestId: randomUUID() };
  const [order, retry] = await Promise.all([consoleCall<Order>('orders', cart), consoleCall<Order>('orders', cart)]);
  assert.equal(order.invoiceId, retry.invoiceId);
  assert.equal(order.items.length, 2);
  assert.equal(order.items[1].quantity, 3);
  assert.equal(order.items[1].total, 13.5);
  await assert.rejects(consoleCall('orders', { ...cart, items: [...items].reverse() }), /different order/);
  await assert.rejects(consoleCall('orders', { ...cart, requestId: randomUUID(), items: [{...items[0], total: 21}, {...items[1], total: 12.5}] }), /price/);
  const { loadInvoice } = await import('../../src/server/revenue/invoices');
  const invoice = await loadInvoice(order.invoiceId);
  assert.equal(invoice.total, 33.5);
  assert.equal(invoice.taxTotal, 2.25);
  assert.deepEqual(invoice.lines.map(i => i.quantity), [1, 3]);
  const fulfil = (position?: number) => consoleCall('orders/' + order.id, { action: 'fulfil', position });
  await consoleCall('invoices/' + order.invoiceId + '/payments', { amount: 20 });
  await assert.rejects(fulfil(1), /settled/);
  await consoleCall('invoices/' + order.invoiceId + '/payments', { amount: 13.5 });
  await assert.rejects(fulfil(), /item/);
  await assert.rejects(fulfil(5), /item/);
  const results = await Promise.allSettled([fulfil(1), fulfil(1)]);
  assert.equal(results.filter(r => r.status === 'fulfilled').length, 1);
  const current = await consoleCall<Order>('orders', cart);
  assert.deepEqual(current.items.map(item => item.status), ['Ready to fulfil','Fulfilled']);
  await fulfil(0);
  assert.equal((await consoleCall<Order>('orders', cart)).status, 'Fulfilled');
});

test('ORD-13 each course follows its own trial, progress and revocation. Any refund stops remaining access', async () => {
  const first = await setup([{ ...lesson, title: 'Basic skills' }]);
  const second = await setup([{ ...lesson, title: 'Advanced skills' }]);
  const items = [first, second].map(({ input }, i) => ({
    productId: input.productId, courseId: input.courseId, total: 20, trialDays: i ? 1 : 0,
  }));
  const cart = { contactId: buyer.id, items, currency: 'GBP', total: 40, requestId: randomUUID() };
  const order = await consoleCall<Order>('orders', cart);
  const cookie = await signIn(order);
  const before = await (await portal(cookie)).text();
  assert.match(before, /Advanced skills/);
  assert.doesNotMatch(before, /Basic skills/);
  await assert.rejects(consoleCall('orders', { ...second.input, contactId: buyer.id }), /Renew after/);
  const complete = (position: string) => portal(cookie, { action: 'complete', lesson: '0', answer: 'four', order: order.id, position });
  assert.equal((await complete('0')).status, 403);
  assert.equal((await complete('1')).status, 303);
  assert.equal((await complete('2')).status, 403);
  const paid = await consoleCall<{payments: {id: string}[]}>('invoices/' + order.invoiceId + '/payments', { amount: 40 });
  const active = await (await portal(cookie)).text();
  assert.match(active, /Advanced skills · Completed/);
  assert.match(active, /Basic skills/);
  assert.doesNotMatch(active, /Basic skills · Completed/);
  await consoleCall('orders/' + order.id, { action: 'revoke', position: 1 });
  const revoked = await (await portal(cookie)).text();
  assert.doesNotMatch(revoked, /Advanced skills/);
  assert.match(revoked, /Basic skills/);
  await consoleCall('payments/' + paid.payments[0].id + '/refund', { amount: 1 });
  assert.doesNotMatch(await (await portal(cookie)).text(), /Basic skills|Advanced skills/);
  assert.equal((await complete('0')).status, 403);
  await assert.rejects(consoleCall('orders', { ...cart, requestId: randomUUID() }), /first order/);
});

test('ORD-14 reject invalid baskets before invoice creation, including duplicate membership and mixed currencies', async () => {
  const { input } = await setup();
  const other = await consoleCall<{id: string}>('products', { name: 'Foreign', currency: 'USD', unitPrice: 20 });
  const { productId, courseId, total } = input;
  const item = { productId, courseId, total };
  const basket = (items: unknown[]) => consoleCall('orders', { items, requestId: input.requestId, contactId: buyer.id, total: 40, currency: 'GBP' });
  await assert.rejects(basket([]));
  await assert.rejects(basket([item, item]));
  await assert.rejects(basket([{...item, quantity: 2}]));
  await assert.rejects(basket([{...item, courseId: null, quantity: -1}]));
  await assert.rejects(basket([item, {productId: other.id, total: 20}]), /currency/i);
  await assert.rejects(consoleCall('orders', {...input, items: [item]}));
  assert.equal((await db.query('SELECT id FROM rev_orders WHERE request_id = $1', [input.requestId])).rows.length, 0);
});

test('F14-01 report only counts current learners, including entered trials, and never returns answers', async () => {
  const { input, course } = await setup([lesson, { ...lesson, title: 'Advanced', day: 4 }]);
  const report = () => consoleCall<import('../../src/contracts/orders').CourseReport>('courses/' + course.id + '/report');
  assert.equal((await report()).learners, 0);
  const order = await consoleCall<Order>('orders', { ...input, trialDays: 1 });
  const cookie = await signIn(order);
  await portal(cookie, { action: 'complete', order: order.id, answer: 'five', lesson: '0' });
  await portal(cookie, { action: 'complete', order: order.id, answer: 'four', lesson: '0' });
  const data = await report();
  assert.equal(data.learners, 1);
  assert.equal(data.certificates, 0);
  assert.equal(data.lessons[0].attempts, 2);
  assert.equal(data.lessons[0].passed, 1);
  assert.equal(data.lessons[1].released, 0);
  assert.doesNotMatch(JSON.stringify(data), /four|Private|question/);
  await consoleCall('orders/' + order.id, { action: 'revoke' });
  assert.equal((await report()).learners, 0);
});

test('F14-02 multiple-choice grading and local reading materials require valid authoring and current access', async () => {
  const { input } = await setup();
  const { saveMedia } = await import('../../src/server/media');
  const file = await saveMedia({ filename: 'course-notes.pdf', bytes: Buffer.from('%PDF-1.5\n%%EOF') });
  const path = `/media/${file.uuid}/${file.filename}`;
  const create = (choices: string[], resource = path) => consoleCall<Course>('courses', {
    productId: input.productId, title: 'Arithmetic', days: 14, lessons: [{ ...lesson, choices, resource }],
  });
  await assert.rejects(create(['five', 'six']));
  await assert.rejects(create(['four', 'FOUR']));
  await assert.rejects(create(['four', 'five'], 'https://example.test/file.pdf'));
  await assert.rejects(create(['four', 'five'], `/media/${randomUUID()}/notes.pdf`));
  const course = await create(['four', 'five']);
  const order = await consoleCall<Order>('orders', { ...input, courseId: course.id, contactId: buyer.id, trialDays: 2 });
  const cookie = await signIn(order);
  const content = await (await portal(cookie)).text();
  assert.ok(content.includes(path));
  assert.match(content, /type="radio"/);
  await portal(cookie, { action: 'complete', order: order.id, answer: 'four', lesson: '0' });
  const report = await consoleCall<{ certificates: number }>('courses/' + course.id + '/report');
  assert.equal(report.certificates, 1);
  await consoleCall('orders/' + order.id, { action: 'revoke' });
  assert.ok(!(await (await portal(cookie)).text()).includes(path));
});
