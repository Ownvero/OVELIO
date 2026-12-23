import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test, after } from 'node:test';

process.env.OWNVERO_CRM_DEV_PREVIEW = 'true';
delete process.env.DATABASE_URL;
const { db } = await import('../../src/server/db');
const { createClient, changeClient, clientBoard, portfolio } = await import('../../src/server/agency');
const { devPreviewTeam } = await import('../../src/server/dev-preview');
const [admin, employee, analyst] = devPreviewTeam();
const { issueInvoice, recordPayment, recordRefund } = await import('../../src/server/revenue/invoices');
const { priceLine } = await import('../../src/contracts/revenue');
const { changeUser } = await import('../../src/server/auth');
after(() => db.close());

const create = (name: string) => createClient(admin.id, { name, currency: 'GBP' });
const grant = { kind: 'member', user: employee.id, access: 'contractor', hourly: 42 };
const work = { kind: 'task', project: 'Launch', title: 'Homepage', due: '2027-06-01', estimate: 90, assignee: employee.id };
const change = (id: string, revision: number, op: unknown, actor = admin.id) => changeClient(actor, id, { revision, op });

test('F02-31 client records and personal links are isolated, including between admins', async () => {
  const second = (await db.query("INSERT INTO users(name,role,email,password_hash) VALUES('Another','admin','admin2@example.test','disabled') RETURNING id")).rows[0].id;
  const link = (await db.query("INSERT INTO workspace_links(owner_id,label,origin) VALUES($1,'Studio','https://studio.test') RETURNING id", [admin.id])).rows[0].id;
  const input = { name: 'Studio', currency: 'GBP', link };
  await assert.rejects(createClient(employee.id, input), /administrator/);
  await assert.rejects(createClient(second, input), /link/i);
  const { id } = await createClient(admin.id, input);
  await assert.rejects(createClient(admin.id, input), /already/);
  assert.equal((await clientBoard(admin.id, id)).client.origin, 'https://studio.test');
  for (const user of [employee.id, analyst.id, second]) {
    assert.equal((await portfolio(user)).clients.length, 0);
    await assert.rejects(clientBoard(user, id), /not found/);
    await assert.rejects(change(id, 1, grant, user), /not found/);
  }
  await change(id, 1, grant);
  const view = await clientBoard(employee.id, id);
  assert.equal(view.client.origin, null);
  assert.equal(view.client.finances, null);
  assert.deepEqual(view.invoices, []);
  assert.deepEqual(view.members, []);
  await assert.rejects(change(id, 2, { ...grant, user: analyst.id }), /team member/);
  await assert.rejects(change(id, 2, grant, employee.id), /owner/);
  await change(id, 2, { kind: 'revoke', user: employee.id });
  await assert.rejects(clientBoard(employee.id, id), /not found/);
});

test('F03-31 assignment boundaries, dependency order, stale edits, time and labour snapshots', async () => {
  const { id } = await create('Market');
  await assert.rejects(change(id, 1, work), /team member/);
  await change(id, 1, grant);
  const { item } = await change(id, 2, work);
  await change(id, 3, { ...work, title: 'Publish', assignee: admin.id, after: item });
  const secret = (await clientBoard(admin.id, id)).tasks.find(t => t.title === 'Publish')!;
  const stranger = await create('Outside');
  await assert.rejects(change(stranger.id, 1, { ...work, assignee: admin.id, after: item }), /dependency/);
  const done = { kind: 'done', task: secret.id };
  await assert.rejects(change(id, 4, done, employee.id), /task/i);
  await assert.rejects(change(id, 4, done), /dependency/);
  assert.equal((await clientBoard(employee.id, id)).tasks.length, 1);
  assert.equal((await portfolio(employee.id)).clients[0].open, 1);
  const log = () => change(id, 4, { kind: 'time', task: item, minutes: 30 }, employee.id);
  assert.equal((await Promise.allSettled([log(), log()])).filter(r => r.status === 'fulfilled').length, 1);
  await change(id, 5, { ...grant, hourly: 60 });
  await change(id, 6, { kind: 'done', task: item }, employee.id);
  await change(id, 7, done);
  assert.equal((await clientBoard(admin.id, id)).client.finances?.labour, 21);
  assert.equal((await clientBoard(admin.id, id)).client.open, 0);
  await changeUser(employee.id, { disabled: true });
  await changeUser(employee.id, { disabled: false });
  await assert.rejects(clientBoard(employee.id, id), /not found/);
});

test('F02-32 linked invoices retain a single client, currency, net collections, refunds and costs', async () => {
  const { id } = await create('Publisher');
  const inv = (currency: string) => issueInvoice({ kind: 'manual', description: 'Package', currency, actorId: admin.id,
    lines: [priceLine({ name: 'Service', quantity: 1, unitPrice: 100, taxRate: 20 })] });
  const invoice = await inv('GBP');
  const op = { kind: 'invoice', number: invoice.number };
  await assert.rejects(change(id, 1, { ...op, number: (await inv('USD')).number }), /invoice/i);
  await change(id, 1, op);
  await assert.rejects(change((await create('Other')).id, 1, op), /invoice/i);
  await change(id, 2, { kind: 'cost', category: 'advertising', amount: 12.50, note: 'Search budget' });
  const payment = await recordPayment({ invoiceId: invoice.id, provider: 'manual', amount: 60 });
  await recordRefund({ paymentId: payment!.paymentId, providerRef: randomUUID(), amount: 6, reason: 'Partial' });
  const finances = (await portfolio(admin.id)).clients.find(c => c.id === id)!.finances!;
  assert.equal(finances.outstanding, 60);
  assert.equal(finances.received, 54);
  assert.equal(finances.net, 45);
  assert.equal(finances.advertising, 12.5);
  assert.equal(finances.profit, 32.5);
});

test('F02-33 portal approval binds a version to the paid order and closes on refund or client suspension', async () => {
  const { revenueModule } = await import('../../src/server/revenue/module');
  const { GET, POST } = await import('../../src/app/(public)/portal/access/route');
  const [buyer, wrong] = await (await import('../../src/server/directory')).searchContacts('');
  async function post<T>(part: string, body: unknown) {
    const path = 'revenue/' + part;
    const route = revenueModule.endpoints.find(r => r.method === 'POST' && r.path.test(path))!;
    const response = await route.handler({ user: admin, params: route.path.exec(path)!.slice(1), query: new URLSearchParams(),
      request: new Request('http://localhost', { method: 'POST', body: JSON.stringify(body) }) });
    return (response instanceof Response ? await response.json() : response) as T;
  }
  const portal = (cookie: string, form?: Record<string,string>) => {
    const request = new Request('http://localhost/portal/access', { method: form ? 'POST' : 'GET', headers: { cookie, origin: 'http://localhost' },
      body: form ? new URLSearchParams(form) : undefined });
    return form ? POST(request) : GET(request);
  };
  const product = await post<{ id: string }>('products', { name: 'Client package', unitPrice: 120, currency: 'GBP' });
  async function order(contactId: number) {
    const order = await post<{ id: string; invoiceId: string; invoiceNumber: string }>('orders',
      { requestId: randomUUID(), productId: product.id, contactId, total: 120, currency: 'GBP' });
    const { code } = await post<{ code: string }>('orders/' + order.id, { action: 'invite' });
    const login = await portal('', { action: 'login', code });
    return { ...order, cookie: login.headers.get('set-cookie')!.split(';')[0] };
  }
  const paid = await order(buyer.id);
  const other = await order(wrong.id);
  const { id } = await createClient(admin.id, { name: 'Private launch', currency: 'GBP', stage: 'Active' });
  const { item: task } = await change(id, 1, { ...work, type: 'Deliverable', assignee: admin.id });
  await change(id, 2, { kind: 'invoice', number: paid.invoiceNumber });
  const review = { kind: 'review', task, number: paid.invoiceNumber, recipient: buyer.email.toLowerCase(), body: 'Client copy <script>test</script>' };
  await assert.rejects(change(id, 3, review), /paid/);
  const payment = await recordPayment({ invoiceId: paid.invoiceId, provider: 'manual', amount: 120, actorId: admin.id });
  await assert.rejects(change(id, 3, { ...review, recipient: wrong.email }), /recipient/);
  const { item: version } = await change(id, 3, review);
  await assert.rejects(change(id, 4, { kind: 'done', task }), /portal/);
  const body = await (await portal(paid.cookie)).text();
  assert.match(body, /Client copy &lt;script&gt;/);
  assert.doesNotMatch(body, /Private launch|Homepage/);
  assert.doesNotMatch(await (await portal(other.cookie)).text(), /Client copy/);
  const request = { action: 'review', order: paid.id, review: version!, decision: 'Changes', feedback: 'Second draft please' };
  assert.equal((await portal(other.cookie, request)).status, 403);
  assert.equal((await portal(paid.cookie, request)).status, 303);
  const { item: second } = await change(id, 5, { ...review, body: 'Revised' });
  assert.equal((await portal(paid.cookie, { ...request, decision: 'Approved' })).status, 403);
  const profile = { kind: 'profile', stage: 'Paused', health: 'Watch', renewal: null, objective: '', hourly: 0 };
  await change(id, 6, profile);
  assert.doesNotMatch(await (await portal(paid.cookie)).text(), /Revised/);
  await change(id, 7, { ...profile, stage: 'Active' });
  assert.equal((await portal(paid.cookie, { ...request, review: second!, decision: 'Approved' })).status, 303);
  assert.equal((await clientBoard(admin.id, id)).client.open, 0);
  await recordRefund({ paymentId: payment!.paymentId, providerRef: randomUUID(), amount: 1, actorId: admin.id, reason: 'Refund' });
  assert.doesNotMatch(await (await portal(paid.cookie)).text(), /Revised|Client copy/);
});

test('F03-32 reactivation cannot resurrect stale assignments, contractor history or earlier edit forms', async () => {
  for (const who of [employee, admin]) {
    const { id } = await create('Team turnover ' + who.id);
    await change(id, 1, grant);
    const completed = await change(id, 2, { ...work, title: 'Earlier contract' });
    await change(id, 3, { kind: 'done', task: completed.item }, employee.id);
    const pending = await change(id, 4, work);
    await db.query('UPDATE users SET disabled_at=now() WHERE id=$1', [who.id]);
    await db.query('UPDATE users SET disabled_at=NULL WHERE id=$1', [who.id]);
    await assert.rejects(clientBoard(employee.id, id), { status: 404 });
    await assert.rejects(change(id, 5, grant), { status: 409 });
    const board = await clientBoard(admin.id, id);
    assert.equal(board.tasks.find(t => t.id === pending.item)?.assignee, admin.id);
    assert.equal(board.tasks.find(t => t.id === completed.item)?.assignee, employee.id);
    const regrant = await change(id, board.client.revision, grant);
    assert.deepEqual((await clientBoard(employee.id, id)).tasks, []);
    const reassigned = await change(id, regrant.revision, { kind: 'reschedule', task: pending.item, assignee: employee.id, due: work.due });
    assert.deepEqual((await clientBoard(employee.id, id)).tasks.map(t => t.id), [pending.item]);
    await change(id, reassigned.revision, { kind: 'done', task: pending.item }, employee.id);
  }
});

test('F03-33 updating rates keeps the current grant, explicit removal and regrant start fresh', async () => {
  const { id } = await create('New contract');
  await change(id, 1, grant);
  const task = await change(id, 2, work);
  await change(id, 3, { ...grant, hourly: 55 });
  await change(id, 4, { kind: 'done', task: task.item }, employee.id);
  assert.equal((await clientBoard(employee.id, id)).tasks.length, 1);
  await change(id, 5, { kind: 'revoke', user: employee.id });
  await change(id, 6, grant);
  assert.deepEqual((await clientBoard(employee.id, id)).tasks, []);
  assert.equal((await clientBoard(admin.id, id)).tasks[0].assignee, employee.id);
});
