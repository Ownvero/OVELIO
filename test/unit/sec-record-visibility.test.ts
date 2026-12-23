import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, test } from 'node:test';
import type { User } from '../../src/contracts';
import type { RecordMarks } from '../../src/contracts/workspace';

process.env.OWNVERO_CRM_DEV_PREVIEW = 'true';
delete process.env.DATABASE_URL;
delete process.env.STRIPE_SECRET_KEY;

const { db } = await import('../../src/server/db');
const { devPreviewTeam } = await import('../../src/server/dev-preview');
const { upsertContact, createCompany, linkContactToCompany } = await import('../../src/server/directory');
const { workspaceModule } = await import('../../src/server/platform/workspace');
const { crmModule } = await import('../../src/server/crm/module');
const { revenueModule } = await import('../../src/server/revenue/module');
const { hiddenEntityIds, visibleRecordIds } = await import('../../src/server/crm/record-access');
const { emitEvent, listEvents } = await import('../../src/server/events');
const [admin, rep] = devPreviewTeam();
after(() => db.close());

async function call<T = unknown>(user: User, method: string, url: string, data?: unknown): Promise<T> {
  const [path, query] = url.split('?');
  const entry = [...crmModule.endpoints, ...revenueModule.endpoints, ...workspaceModule.endpoints].find(e => e.method === method && e.path.test(path));
  assert.ok(entry, method + ' ' + path);
  const request = new Request('http://localhost/api/console/' + url, {
    method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(data),
  });
  const result = await entry.handler({ request, user, params: entry.path.exec(path)!.slice(1), query: new URLSearchParams(query) });
  if (!(result instanceof Response)) return result as T;
  return (result.headers.get('content-type')?.includes('application/json') ? await result.json() : await result.text()) as T;
}

const denied = (error: unknown) => [403, 404].includes((error as { status: number }).status);
const assign = (id: number, owner: User | null, object = 'contact') =>
  call(admin, 'POST', 'crm/owners', { object, ids: [id], ownerId: owner?.id ?? null });
async function customer(prefix: string) {
  return (await upsertContact({ email: prefix + '-' + randomUUID() + '@example.test', source: 'test' })).contact;
}
type Page = { items: { id: string }[]; total: number };
type Document = { id: string; number: string };

test('C14-06 CRM excludes hidden directory records before search, owner, lead, company and duplicate lookups', async () => {
  const prefix = 'scope' + randomUUID().slice(0, 6);
  const [mine, other] = await Promise.all([customer(prefix), customer(prefix)]);
  const company = await createCompany({ name: prefix + ' client' });
  await linkContactToCompany(mine.id, company.id);
  await linkContactToCompany(other.id, company.id);
  await call(admin, 'POST', 'crm/leads', { contactIds: [mine.id, other.id] });
  await assign(mine.id, rep);
  await assign(other.id, admin);
  assert.deepEqual(await visibleRecordIds(rep, 'contact', [other.id, mine.id]), [mine.id]);
  const list = await call<Page>(rep, 'GET', 'crm/contacts?q=' + prefix + '&limit=1');
  assert.equal(list.total, 1);
  assert.equal(Number(list.items[0].id), mine.id);
  assert.equal((await call<Page>(rep, 'GET', 'crm/contacts?q=' + prefix + '&ownerId=' + admin.id)).total, 0);
  assert.equal((await call<Page>(rep, 'GET', 'crm/leads?q=' + prefix)).total, 1);
  assert.deepEqual(await call(rep, 'GET', 'crm/owners?object=contact&ids=' + other.id), {});
  for (const path of ['crm/lookup/contacts?q=' + prefix, 'crm/duplicates', 'crm/companies/' + company.id + '/profile']) {
    assert.ok(!JSON.stringify(await call(rep, 'GET', path)).includes(other.email), path);
  }
  for (const path of ['crm/contacts/' + other.id + '/profile', 'crm/contacts/' + other.id + '/reviews', 'crm/leads/' + other.id]) {
    await assert.rejects(call(rep, 'GET', path), denied);
  }
  await assign(company.id, admin, 'company');
  assert.equal((await call<Page>(rep, 'GET', 'crm/companies?q=' + prefix)).total, 0);
  assert.deepEqual(await call(rep, 'GET', 'crm/lookup/companies?q=' + prefix), []);
  await assert.rejects(call(rep, 'GET', 'crm/companies/' + company.id + '/profile'), denied);
  assert.equal((await call<Page>(admin, 'GET', 'crm/contacts?q=' + prefix)).total, 2);
});

test('C14-07 ownership changes hide associated deals, tasks, activity, timelines and every board and CSV projection', async () => {
  const secret = 'private-' + randomUUID();
  const visible = await customer('public');
  const hidden = await customer('restricted');
  const deal = await call<Document>(rep, 'POST', 'sales/deals', { name: secret, amount: 920, contactId: visible.id });
  await call(rep, 'POST', 'sales/deals/' + deal.id + '/people', { contactId: hidden.id });
  const task = await call<Document>(rep, 'POST', 'sales/tasks', { title: secret, dealId: deal.id, contactId: visible.id });
  await call(rep, 'POST', 'crm/activities', { type: 'note', body: secret, contactId: visible.id, dealId: deal.id });
  assert.equal((await crmModule.search(secret, rep)).length, 2);
  assert.ok(JSON.stringify(await call(rep, 'GET', 'crm/contacts/' + visible.id + '/profile')).includes(secret));
  await assign(hidden.id, admin);
  assert.ok((await hiddenEntityIds(rep, 'deal')).has(deal.id));
  assert.ok((await hiddenEntityIds(rep, 'task')).has(task.id));
  assert.deepEqual(await crmModule.search(secret, rep), []);
  assert.equal((await call<Page>(rep, 'GET', 'sales/deals?q=' + secret)).total, 0);
  for (const path of ['sales/board', 'sales/deals/export', 'sales/tasks?view=all', 'crm/activities', 'crm/my-work',
    'crm/contacts/' + visible.id + '/profile', 'sales/forecast/deals?from=2020-01-01&to=2100-01-01']) {
    assert.ok(!JSON.stringify(await call(rep, 'GET', path)).includes(secret), path);
  }
  assert.equal((await listEvents({ dealId: deal.id }, rep.id)).length, 0);
  assert.ok((await listEvents({ dealId: deal.id }, admin.id)).length);
  await assert.rejects(call(rep, 'GET', 'sales/deals/' + deal.id), denied);
  await assert.rejects(call(rep, 'GET', 'sales/tasks/' + task.id), denied);
  await assert.rejects(call(rep, 'PATCH', 'sales/tasks/' + task.id, { dealId: null }), denied);
  await assert.rejects(call(rep, 'POST', 'sales/tasks/' + task.id + '/complete'), denied);
  await assert.rejects(call(rep, 'PATCH', 'sales/deals/' + deal.id, { contactId: null }), denied);
  await assert.rejects(call(rep, 'DELETE', 'sales/deals/' + deal.id + '/people/' + hidden.id), denied);
  await assign(hidden.id, null);
  assert.equal((await crmModule.search(secret, rep)).length, 2);
});

test('C14-08 shared contact timelines and deal cards cannot disclose a private task assigned to another user', async () => {
  const contact = await customer('timeline');
  const deal = await call<Document>(rep, 'POST', 'sales/deals', { name: 'Public deal', contactId: contact.id });
  const secret = randomUUID();
  const task = await call<Document>(admin, 'POST', 'sales/tasks', { title: secret, contactId: contact.id, dealId: deal.id });
  const profile = 'crm/contacts/' + contact.id + '/profile';
  const [own, shared] = await Promise.all([call(admin, 'GET', profile), call(rep, 'GET', profile)]);
  assert.ok(JSON.stringify(own).includes(secret));
  assert.ok(!JSON.stringify(shared).includes(secret));
  assert.ok(!JSON.stringify(await call(rep, 'GET', 'sales/deals/' + deal.id)).includes(secret));
  await assert.rejects(call(rep, 'PATCH', 'sales/tasks/' + task.id, { assigneeId: rep.id }), denied);
  await call(admin, 'PATCH', 'sales/tasks/' + task.id, { assigneeId: rep.id });
  assert.ok(JSON.stringify(await call(rep, 'GET', profile)).includes(secret));
});

test('C14-09 document, invoice, payment, search and accounting permissions follow the customer through handoff', async () => {
  const contact = await customer('handoff');
  const secret = 'estimate-' + randomUUID();
  const deal = await call<Document>(rep, 'POST', 'sales/deals', { name: secret, amount: 810, contactId: contact.id });
  const quote = await call<Document>(rep, 'POST', 'revenue/quotes', { dealId: deal.id });
  const lines = [{ name: secret, quantity: 1, unitPrice: 810 }];
  const invoice = await call<Document>(rep, 'POST', 'revenue/invoices', { quoteId: quote.id, lines });
  assert.ok((await call<string>(rep, 'GET', 'revenue/invoices/export')).includes(secret));
  await assign(contact.id, admin);
  for (const path of ['revenue/invoices', 'revenue/quotes', 'revenue/overview', 'revenue/receivables', 'revenue/invoices/export', 'revenue/receivables/export']) {
    const data = JSON.stringify(await call(rep, 'GET', path));
    assert.ok(!data.includes(secret) && !data.includes(invoice.number) && !data.includes(quote.number), path);
  }
  assert.deepEqual(await revenueModule.search(secret, rep), []);
  assert.deepEqual(await revenueModule.search(invoice.number, rep), []);
  assert.equal((await revenueModule.search(secret, admin)).length, 1);
  for (const path of ['revenue/quotes/' + quote.id, 'revenue/invoices/' + invoice.id, 'revenue/deals/' + deal.id + '/summary',
    'revenue/deals/' + deal.id + '/lines', 'revenue/deals/' + deal.id + '/estimates']) await assert.rejects(call(rep, 'GET', path), denied);
  for (const [path, data] of [
    ['revenue/quotes', { dealId: deal.id }], ['revenue/quotes/' + quote.id + '/send', { email: false }],
    ['revenue/quotes/' + quote.id + '/revise', {}], ['revenue/invoices', { quoteId: quote.id, lines }],
    ['revenue/invoices/' + invoice.id + '/payments', { amount: 810 }], ['revenue/invoices/' + invoice.id + '/void', {}],
    ['revenue/deals/' + deal.id + '/lines', { lines }],
  ] as const) await assert.rejects(call(rep, 'POST', path, data), denied);
  await assert.rejects(call(rep, 'PATCH', 'revenue/quotes/' + quote.id, { contactId: null }), denied);
  assert.equal((await call<{ amountPaid: number }>(admin, 'GET', 'revenue/invoices/' + invoice.id)).amountPaid, 0);
  await assign(contact.id, rep);
  assert.equal((await call<Document>(rep, 'GET', 'revenue/invoices/' + invoice.id)).number, invoice.number);
  await assert.rejects(call(rep, 'GET', 'revenue/orders'), denied);
});

test('C14-10 a stale actor cannot read CRM or revenue even through a direct handler', async () => {
  const id = randomUUID();
  const actor = { ...rep, id, email: id + '@example.test' };
  await db.query("INSERT INTO users (id,email,name,role,password_hash) VALUES ($1,$2,'Test','marketer','test')", [id, actor.email]);
  await call(actor, 'GET', 'sales/deals');
  await db.query("UPDATE users SET role='analyst' WHERE id=$1", [id]);
  await assert.rejects(call(actor, 'GET', 'sales/deals'), denied);
  await assert.rejects(call(actor, 'GET', 'revenue/invoices/export'), denied);
  await assert.rejects(crmModule.search('anything', actor), denied);
  await assert.rejects(revenueModule.search('anything', actor), denied);
});

test('C14-11 a representative can hand off a deal and a task once, then loses read and write access', async () => {
  const deal = await call<Document>(rep, 'POST', 'sales/deals', { name: 'Handoff ' + randomUUID() });
  const task = await call<Document>(rep, 'POST', 'sales/tasks', { title: 'Transfer ' + randomUUID() });
  await call(rep, 'PATCH', 'sales/deals/' + deal.id, { ownerId: admin.id });
  await call(rep, 'PATCH', 'sales/tasks/' + task.id, { assigneeId: admin.id });
  await assert.rejects(call(rep, 'GET', 'sales/deals/' + deal.id), denied);
  await assert.rejects(call(rep, 'GET', 'sales/tasks/' + task.id), denied);
  await assert.rejects(call(rep, 'PATCH', 'sales/deals/' + deal.id, { ownerId: rep.id }), denied);
  await assert.rejects(call(rep, 'PATCH', 'sales/tasks/' + task.id, { assigneeId: rep.id }), denied);
  assert.equal((await call<{ deal: { ownerId: string } }>(admin, 'GET', 'sales/deals/' + deal.id)).deal.ownerId, admin.id);
});

test('C14-12 reconciliation filters statement ownership, suggestions, candidates and payment targets', async () => {
  const lines = [{ name: 'Confidential work', quantity: 1, unitPrice: 174.25 }];
  const invoice = await call<Document>(admin, 'POST', 'revenue/invoices', { lines });
  const description = randomUUID();
  const path = 'revenue/reconciliation';
  await call(rep, 'POST', path + '/bank', {
    csv: 'Date,Description,Reference,Paid in,Paid out\n21/11/2026,' + description + ',transfer,174.25,', currency: 'GBP',
  });
  const page = await call<{ items: { id: string; description: string; suggestion: unknown }[] }>(rep, 'GET', path);
  const row = page.items.find(item => item.description === description);
  assert.ok(row);
  assert.equal(row.suggestion, null);
  const line = path + '/lines/' + row.id;
  const candidates = await call(rep, 'GET', line + '/candidates');
  assert.ok(!JSON.stringify(candidates).includes(invoice.number));
  await assert.rejects(call(rep, 'POST', line + '/match', { invoiceId: invoice.id, recordPayment: true }), denied);
  assert.equal((await call<{ amountPaid: number }>(admin, 'GET', 'revenue/invoices/' + invoice.id)).amountPaid, 0);
  await call(admin, 'POST', line + '/match', { invoiceId: invoice.id });
  await assert.rejects(call(rep, 'GET', line + '/candidates'), denied);
  await assert.rejects(call(rep, 'POST', line + '/unmatch'), denied);
  assert.ok(!JSON.stringify(await call(rep, 'GET', path)).includes(description));
});

test('C14-13 a visible contact cannot expose a restricted proposal through a message or email event', async () => {
  const contact = await customer('message');
  const secret = randomUUID();
  const deal = await call<Document>(admin, 'POST', 'sales/deals', { contactId: contact.id, name: secret, amount: 1520 });
  const quote = await call<Document>(admin, 'POST', 'revenue/quotes', { dealId: deal.id });
  const source = 'quote:' + quote.id;
  const message = (await db.query<{ id: string }>(
    `INSERT INTO messages (contact_id, category, status, source, subject, to_email, from_email, html)
      VALUES ($1, 'sales', 'sent', $2, $3, $4, $5, '') RETURNING id`, [contact.id, source, secret, contact.email, admin.email])).rows[0];
  await emitEvent({ type: 'email.sent', entityType: 'message', entityId: message.id, source, contactId: contact.id, properties: { subject: secret } });
  const path = 'crm/contacts/' + contact.id + '/profile';
  assert.ok(JSON.stringify(await call(admin, 'GET', path)).includes(secret));
  assert.ok(!JSON.stringify(await call(rep, 'GET', path)).includes(secret));
  assert.equal((await listEvents({ entityId: message.id }, rep.id)).length, 0);
});

async function markUser(): Promise<User> {
  const id = randomUUID();
  const actor = { ...rep, id, email: id + '@example.test' };
  await db.query("INSERT INTO users (id,email,name,role,password_hash) VALUES ($1,$2,'Test','marketer','test')", [id, actor.email]);
  return actor;
}

test('C14-14 starred and recent labels follow contact, company and secondary deal contact handoffs', async () => {
  const user = await markUser();
  const contact = await customer('star');
  const company = await createCompany({ name: 'Starred ' + randomUUID() });
  await assign(contact.id, user);
  await assign(company.id, user, 'company');
  const deal = await call<Document>(user, 'POST', 'sales/deals', { name: 'Private ' + randomUUID() });
  await call(user, 'POST', 'sales/deals/' + deal.id + '/people', { contactId: contact.id });
  const records = [
    { kind: 'contact', recordId: String(contact.id) },
    { kind: 'company', recordId: String(company.id) },
    { kind: 'deal', recordId: deal.id },
  ];
  for (const item of records) {
    await call(user, 'POST', 'platform/marks/star', item);
    await call(user, 'POST', 'platform/marks/recent', item);
  }
  const initial = await call<RecordMarks>(user, 'GET', 'platform/marks');
  assert.equal(initial.starred.length, 3);
  assert.equal(initial.recent.length, 3);
  await assign(contact.id, admin);
  await assign(company.id, admin, 'company');
  const empty = { starred: [], recent: [] };
  assert.deepEqual(await call(user, 'GET', 'platform/marks'), empty);
  for (const item of records) {
    await assert.rejects(call(user, 'POST', 'platform/marks/star', item), denied);
    assert.deepEqual(await call(user, 'POST', 'platform/marks/recent', item), empty);
    assert.deepEqual(await call(user, 'DELETE', 'platform/marks/star/' + item.kind + '/' + item.recordId), empty);
    const own = await call<RecordMarks>(admin, 'POST', 'platform/marks/star', item);
    assert.ok(own.starred.some(mark => mark.kind === item.kind && mark.recordId === item.recordId));
  }
  await assign(contact.id, null);
  assert.equal((await call<RecordMarks>(user, 'GET', 'platform/marks')).starred.length, 2);
  const result = await call<RecordMarks>(user, 'DELETE', 'platform/marks/star/deal/' + deal.id);
  assert.deepEqual(result.starred.map(m => m.kind), ['contact']);
});

test('C14-15 marks reject private deal lookups, filter stale labels before limiting and hide CRM from downgraded members', async () => {
  const user = await markUser();
  const contact = await customer('keep');
  await assign(contact.id, null);
  const own = { kind: 'contact', recordId: String(contact.id) };
  await call(user, 'POST', 'platform/marks/star', own);
  const privateDeal = await call<Document>(admin, 'POST', 'sales/deals', { name: 'Secret ' + randomUUID() });
  const hidden = { kind: 'deal', recordId: privateDeal.id };
  await assert.rejects(call(user, 'POST', 'platform/marks/star', hidden), denied);
  const recent = await call<RecordMarks>(user, 'POST', 'platform/marks/recent', hidden);
  assert.deepEqual(recent.recent, []);
  await db.query(`INSERT INTO user_record_marks (user_id,mark,kind,record_id,label,href,at)
    SELECT $1,'star','deal',gen_random_uuid()::text,'Stale','/sales/deals',now()+interval '1 second'
    FROM generate_series(1,61)`, [user.id]);
  const fresh = await call<RecordMarks>(user, 'GET', 'platform/marks');
  assert.deepEqual(fresh.starred.map(m => m.recordId), [own.recordId]);
  await db.query("UPDATE users SET role='analyst' WHERE id=$1", [user.id]);
  for (const actor of [user, { ...user, role: 'analyst' as const }]) {
    assert.deepEqual(await call(actor, 'GET', 'platform/marks'), { starred: [], recent: [] });
    await assert.rejects(call(actor, 'POST', 'platform/marks/star', own), denied);
  }
});

test('C14-16 Stripe imports and historic account data require an active administrator, including either side of a payout', async () => {
  const { importStripeBalance } = await import('../../src/server/revenue/reconciliation');
  const user = await markUser();
  const path = 'revenue/reconciliation';
  const since = '2026-11-01';
  await assert.rejects(call(user, 'POST', path + '/stripe', { since }), denied);
  let requests = 0;
  const fixture = async () => {
    requests++;
    return Response.json({ has_more: false, data: [
      { id: 'txn_' + randomUUID(), type: 'charge', currency: 'gbp', amount: 522, net: 522, fee: 0,
        description: 'Private account charge', created: 1795132800 },
      { id: 'txn_' + randomUUID(), type: 'payout', currency: 'gbp', amount: -37191, net: -37191, fee: 0,
        description: 'Private account payout', created: 1795132800 },
    ] });
  };
  await assert.rejects(importStripeBalance({ since }, user, fixture), denied);
  assert.equal(requests, 0);
  await call(user, 'POST', path + '/bank', {
    csv: 'Date,Description,Amount\n20/11/2026,Operator transfer,371.91\n20/11/2026,Operator bank,0.01', currency: 'GBP',
  });
  await db.query("UPDATE users SET role='admin' WHERE id=$1", [user.id]);
  process.env.STRIPE_SECRET_KEY = 'sk_test_fixture_only';
  try {
    const result = await importStripeBalance({ since }, user, fixture);
    assert.equal(result.inserted, 2);
    assert.equal(result.matched, 1);
  } finally { delete process.env.STRIPE_SECRET_KEY; }
  await db.query("UPDATE users SET role='marketer' WHERE id=$1", [user.id]);
  type Queue = import('../../src/contracts/revenue').Reconciliation;
  const full = await call<Queue>(admin, 'GET', path);
  const privateLines = full.items.filter(line => line.source === 'stripe' || line.description === 'Operator transfer');
  assert.equal(privateLines.length, 3);
  const scoped = await call<Queue>(user, 'GET', path);
  assert.deepEqual(scoped.items.map(line => line.description), ['Operator bank']);
  assert.deepEqual(scoped.imports.map(batch => batch.source), ['bank_csv']);
  assert.deepEqual(scoped.counts, { unmatched: 1, matched: 0, ignored: 0 });
  assert.deepEqual(scoped.unmatchedTotals, [{ currency: 'GBP', amount: 0.01 }]);
  for (const item of privateLines) {
    const line = path + '/lines/' + item.id;
    await assert.rejects(call(user, 'GET', line + '/candidates'), denied);
    await assert.rejects(call(user, 'POST', line + '/unmatch'), denied);
    await assert.rejects(call(user, 'POST', line + '/ignore', { reason: 'Test' }), denied);
  }
});

test('C14-17 loss of administrator rights during Stripe retrieval prevents persistence', async () => {
  const { importStripeBalance } = await import('../../src/server/revenue/reconciliation');
  const user = await markUser();
  await db.query("UPDATE users SET role='admin' WHERE id=$1", [user.id]);
  process.env.STRIPE_SECRET_KEY = 'sk_test_fixture_only';
  try {
    await assert.rejects(importStripeBalance({ since: '2026-11-01' }, user, async () => {
      await db.query("UPDATE users SET role='marketer' WHERE id=$1", [user.id]);
      return Response.json({ has_more: false, data: [] });
    }), denied);
  } finally { delete process.env.STRIPE_SECRET_KEY; }
  assert.equal((await db.query('SELECT 1 FROM rev_statement_imports WHERE created_by=$1', [user.id])).rows.length, 0);
});
