import assert from 'node:assert/strict';
import { after, test } from 'node:test';

process.env.OWNVERO_CRM_DEV_PREVIEW = 'true';
delete process.env.DATABASE_URL;

const { db } = await import('../../src/server/db');
const { crmModule } = await import('../../src/server/crm/module');
const { searchContacts } = await import('../../src/server/directory');
const { emitEvent, listEvents } = await import('../../src/server/events');
const { drainPlatformJobs } = await import('../../src/server/platform/jobs');
type Lead = import('../../src/contracts/crm').Lead;
type LeadPage = import('../../src/contracts/crm').LeadPage;
type LeadConversion = import('../../src/contracts/crm').LeadConversion;
type MyWork = import('../../src/contracts/crm').MyWork;
type CrmTask = import('../../src/contracts/crm').CrmTask;

after(async () => { await db.close(); });

const DEV = { id: '00000000-0000-4000-8000-000000000001', email: 'dev@ownvero-crm.test', name: 'Developer Test', role: 'admin' as const };
const MAYA = { id: '00000000-0000-4000-8000-000000000002', email: 'maya@ownvero-crm.test', name: 'Maya Chen', role: 'marketer' as const };
type Caller = typeof DEV | typeof MAYA;

async function call<T>(method: string, path: string, body?: unknown, query = '', user: Caller = DEV): Promise<{ status: number; body: T }> {
  const entry = crmModule.endpoints.find(item => item.method === method && item.path.test(path));
  assert.ok(entry, `${method} ${path} is routed`);
  const match = entry.path.exec(path)!;
  const request = new Request('http://localhost/api/console/' + path + (query ? '?' + query : ''), {
    method, headers: { 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body),
  });
  try {
    const result = await entry.handler({ request, user, params: match.slice(1), query: new URL(request.url).searchParams });
    if (result instanceof Response) return { status: result.status, body: (result.status === 204 ? undefined : await result.json()) as T };
    return { status: 200, body: result as T };
  } catch (error) {
    const status = (error as { status?: number }).status ?? 500;
    return { status, body: { error: (error as Error).message } as T };
  }
}

const roleOf = (method: string, path: string) => crmModule.endpoints.find(item => item.method === method && item.path.test(path))?.role;

test('O3B-01 lead and My Work endpoints: analysts read My Work only; every lead write needs marketer', () => {
  assert.equal(roleOf('GET', 'crm/my-work'), 'analyst');
  for (const [method, path] of [['GET', 'crm/leads'], ['POST', 'crm/leads'], ['PATCH', 'crm/leads/1'], ['POST', 'crm/leads/1/convert'], ['POST', 'crm/leads/bulk']]) {
    assert.equal(roleOf(method, path), 'marketer', `${method} ${path}`);
  }
});

test('O3B-02 form submissions become leads once, with their form as the source', async () => {
  const [hannah] = await searchContacts('hannah');
  await emitEvent({ type: 'form.submitted', contactId: hannah.id, entityType: 'form', entityId: 'o3b-form', properties: { formName: 'O3B pricing form' }, utm: { source: 'newsletter' } });
  await emitEvent({ type: 'form.submitted', contactId: hannah.id, entityType: 'form', entityId: 'o3b-form-2', properties: { formName: 'Second form' } });
  await drainPlatformJobs();
  const lead = (await call<Lead>('GET', `crm/leads/${hannah.id}`)).body;
  assert.equal(lead.contactId, hannah.id);
  assert.equal(lead.source, 'form');
  const rows = await db.query('SELECT count(*)::int AS n FROM lead_qualifications WHERE contact_id = $1', [hannah.id]);
  assert.equal((rows.rows[0] as { n: number }).n, 1);
  assert.ok(lead.scoreFactors.some(factor => /form submission/.test(factor.label)), 'recorded submissions show as score factors');
});

test('O3B-03 disqualifying needs a reason; other statuses clear it and emit lead.status_changed', async () => {
  const [sam] = await searchContacts('sam');
  assert.equal((await call('POST', 'crm/leads', { contactIds: [sam.id] })).status, 201);
  const refused = await call<{ error: string }>('PATCH', `crm/leads/${sam.id}`, { status: 'disqualified' });
  assert.equal(refused.status, 400);
  assert.match(refused.body.error, /reason/);
  const out = await call<Lead>('PATCH', `crm/leads/${sam.id}`, { status: 'disqualified', disqualifyReason: 'No budget this year' });
  assert.equal(out.body.status, 'disqualified');
  assert.equal(out.body.disqualifyReason, 'No budget this year');
  const back = await call<Lead>('PATCH', `crm/leads/${sam.id}`, { status: 'working', nextAction: 'Call back in January', nextActionAt: new Date(Date.now() - 3_600_000).toISOString() });
  assert.equal(back.body.disqualifyReason, '');
  assert.equal(back.body.nextActionOverdue, true);
  const events = await listEvents({ contactId: sam.id, types: ['lead.status_changed'], limit: 10 });
  assert.ok(events.length >= 2);
  const bulkRefused = await call('POST', 'crm/leads/bulk', { contactIds: [sam.id], status: 'disqualified' });
  assert.equal(bulkRefused.status, 400);
});

test('O3B-04 converting a lead is idempotent: a second call or a double click links the same deal', async () => {
  const [wen] = await searchContacts('wen');
  await call('POST', 'crm/leads', { contactIds: [wen.id] });
  const [first, second] = await Promise.all([
    call<LeadConversion>('POST', `crm/leads/${wen.id}/convert`, { name: 'O3B conversion', amount: 2500 }),
    call<LeadConversion>('POST', `crm/leads/${wen.id}/convert`, { name: 'O3B conversion', amount: 2500 }),
  ]);
  const ok = [first, second].filter(result => result.status < 300);
  assert.ok(ok.length >= 1);
  const again = await call<LeadConversion>('POST', `crm/leads/${wen.id}/convert`, {});
  assert.equal(again.status, 200);
  assert.equal(again.body.created, false);
  for (const result of ok) assert.equal(result.body.deal.id, again.body.deal.id);
  const deals = await db.query(`SELECT count(*)::int AS n FROM deals WHERE contact_id = $1 AND name = 'O3B conversion'`, [wen.id]);
  assert.equal((deals.rows[0] as { n: number }).n, 1, 'exactly one deal');
  const lead = (await call<Lead>('GET', `crm/leads/${wen.id}`)).body;
  assert.equal(lead.status, 'qualified');
  assert.equal(lead.dealId, again.body.deal.id);
  assert.equal(again.body.deal.contactId, wen.id);
});

test('O3B-05 a lead whose contact already has an open deal is linked to it, not duplicated', async () => {
  const [claire] = await searchContacts('claire');
  const open = await db.query<{ id: string }>(`SELECT id FROM deals WHERE contact_id = $1 AND status = 'open' AND archived_at IS NULL ORDER BY created_at DESC LIMIT 1`, [claire.id]);
  assert.ok(open.rows[0], 'the sample data gives Claire an open deal');
  await call('POST', 'crm/leads', { contactIds: [claire.id] });
  const before = await db.query('SELECT count(*)::int AS n FROM deals WHERE contact_id = $1', [claire.id]);
  const result = await call<LeadConversion>('POST', `crm/leads/${claire.id}/convert`, {});
  assert.equal(result.body.created, false);
  assert.equal(result.body.deal.id, open.rows[0].id);
  const afterCount = await db.query('SELECT count(*)::int AS n FROM deals WHERE contact_id = $1', [claire.id]);
  assert.deepEqual(afterCount.rows, before.rows);
});

test('O3B-06 My Work shows only the viewer\'s own deals, tasks and leads', async () => {
  const mine = await call<CrmTask>('POST', 'sales/tasks', { title: 'O3B mine overdue', dueAt: new Date(Date.now() - 2 * 3_600_000).toISOString(), assigneeId: DEV.id });
  const theirs = await call<CrmTask>('POST', 'sales/tasks', { title: 'O3B Maya today', dueAt: new Date(Date.now() + 60_000).toISOString(), assigneeId: MAYA.id });
  assert.equal(mine.status, 201);
  const dev = (await call<MyWork>('GET', 'crm/my-work', undefined, '', DEV)).body;
  const maya = (await call<MyWork>('GET', 'crm/my-work', undefined, '', MAYA)).body;
  assert.ok(dev.priorities.some(task => task.id === mine.body.id));
  assert.ok(!dev.priorities.some(task => task.id === theirs.body.id), 'another user\'s task is not on my list');
  assert.ok(maya.priorities.every(task => task.assigneeId === MAYA.id));
  const devDeals = await db.query<{ n: number }>(`SELECT count(*)::int AS n FROM deals WHERE owner_id = $1 AND status = 'open' AND archived_at IS NULL`, [DEV.id]);
  assert.equal(dev.kpis.openDeals, devDeals.rows[0].n);
  assert.ok(dev.atRiskDeals.every(deal => deal.ownerId === DEV.id && deal.health === 'at_risk'));
  assert.ok(dev.leads.every(lead => lead.ownerId === DEV.id && (lead.status === 'new' || lead.status === 'working')));
  assert.ok(dev.kpis.weightedPipeline <= dev.kpis.openPipeline);
  assert.ok(dev.kpis.tasksOverdue >= 1);
  const day = (await call<{ items: CrmTask[] }>('GET', 'sales/tasks', undefined, 'view=due', DEV)).body;
  assert.equal(day.items.length, dev.kpis.tasksOverdue + dev.kpis.tasksToday);
  assert.ok(day.items.every(task => task.assigneeId === DEV.id));
  assert.ok(day.items.some(task => task.id === mine.body.id));
});

test('O3B-07 rescheduling and completing a task is durable, and completing twice is harmless', async () => {
  const created = (await call<CrmTask>('POST', 'sales/tasks', { title: 'O3B reschedule', dueAt: new Date(Date.now() - 86_400_000).toISOString() })).body;
  assert.equal(created.overdue, true);
  const tomorrow = new Date(Date.now() + 86_400_000).toISOString();
  const moved = (await call<CrmTask>('PATCH', `sales/tasks/${created.id}`, { dueAt: tomorrow })).body;
  assert.equal(moved.overdue, false);
  assert.equal(new Date(moved.dueAt!).toISOString(), tomorrow);
  const done = await call<CrmTask>('POST', `sales/tasks/${created.id}/complete`);
  const twice = await call<CrmTask>('POST', `sales/tasks/${created.id}/complete`);
  assert.equal(done.body.status, 'done');
  assert.equal(twice.body.completedAt, done.body.completedAt, 'the first completion time is kept');
  const events = await listEvents({ types: ['task.completed'], limit: 500 });
  assert.equal(events.filter(event => event.entityId === created.id).length, 1);
});

test('O3B-08 leads list filters by status and owner and counts every status', async () => {
  const page = (await call<LeadPage>('GET', 'crm/leads', undefined, 'status=open')).body;
  assert.ok(page.items.every(lead => lead.status === 'new' || lead.status === 'working'));
  assert.equal(page.counts.all, page.counts.new + page.counts.working + page.counts.qualified + page.counts.disqualified);
  const none = (await call<LeadPage>('GET', 'crm/leads', undefined, 'ownerId=none')).body;
  assert.ok(none.items.every(lead => lead.ownerId === null));
  const [first] = none.items;
  if (first) {
    await call('POST', 'crm/leads/bulk', { contactIds: [first.contactId], ownerId: MAYA.id });
    const mine = (await call<LeadPage>('GET', 'crm/leads', undefined, 'ownerId=me', MAYA)).body;
    assert.ok(mine.items.some(lead => lead.contactId === first.contactId));
  }
});

type ImportDraft = { run: { id: string }; preview: { mapping: Record<string, string> } };
type ImportCounts = { created: number; updated: number; skipped: number; errors: number };

test('O3B-09 the same address appears once in both the dry run and the real import', async () => {
  const csv = 'email,first_name\nnew-row@example.test,Ada\nNEW-ROW@example.test,Bea\nbad,Cy';
  const draft = (await call<ImportDraft>('POST', 'crm/imports', { csv })).body;
  const path = 'crm/imports/' + draft.run.id;
  const start = (dryRun: boolean) => call<ImportCounts>('POST', path + '/start', { mapping: draft.preview.mapping, dryRun, updateExisting: true });
  for (const dryRun of [true, false]) {
    const { body, status } = await start(dryRun);
    assert.equal(status, 202);
    assert.deepEqual([body.created, body.updated, body.skipped, body.errors], [1, 0, 1, 1]);
    assert.deepEqual((await searchContacts('new-row@example.test')).map(contact => contact.firstName), dryRun ? [] : ['Ada']);
  }
  assert.equal((await start(false)).status, 409);
  assert.equal((await call('DELETE', path)).status, 409);
});

test('O3B-10 only the uploader can discard an uncommitted CRM upload and its dry-run issues', async () => {
  const csv = 'email,name\nbad,Joe\nundo-row@example.test,Sue';
  const draft = (await call<ImportDraft>('POST', 'crm/imports', { csv })).body;
  const path = 'crm/imports/' + draft.run.id;
  assert.equal(roleOf('DELETE', path), 'marketer');
  assert.equal((await call('DELETE', path, undefined, '', MAYA)).status, 404);
  const start = { mapping: draft.preview.mapping, dryRun: true, updateExisting: false };
  assert.equal((await call('POST', path + '/start', start)).status, 202);
  assert.equal((await call('DELETE', path)).status, 204);
  assert.equal((await call('GET', path)).status, 404);
  assert.equal((await db.query('SELECT 1 FROM contact_import_issues WHERE import_id = $1', [draft.run.id])).rows.length, 0);
  assert.equal((await searchContacts('undo-row@example.test')).length, 0);
});

test('O3B-14 CRM and legacy import routes enforce the same ownership and marketer checks', async () => {
  const { audienceEndpoints } = await import('../../src/server/routes/audience');
  const draft = (await call<ImportDraft>('POST', 'crm/imports', { csv: 'email\nprivate@example.test' })).body;
  const start = { mapping: draft.preview.mapping, dryRun: false, updateExisting: false };
  const id = draft.run.id;
  for (const [method, suffix] of [['GET', ''], ['GET', '/issues'], ['POST', '/start']]) {
    const path = 'crm/imports/' + id + suffix;
    assert.equal(roleOf(method, path), 'marketer');
    assert.equal((await call(method, path, method === 'POST' ? start : undefined, '', MAYA)).status, 404);
    const alias = 'contacts/imports/' + id + suffix;
    const legacy = audienceEndpoints.find(item => item.method === method && item.path.test(alias));
    assert.equal(legacy?.role, 'marketer');
    const request = new Request('http://localhost/api/console/' + alias, { method, body: method === 'POST' ? JSON.stringify(start) : undefined });
    await assert.rejects(legacy!.handler({ request, user: MAYA, query: new URLSearchParams(), params: [id] }), { status: 404 });
  }
  const { listImports } = await import('../../src/server/audience');
  assert.equal((await listImports(MAYA)).some(row => row.id === id), false);
  assert.equal((await listImports(DEV)).some(row => row.id === id), true);
  const results = await Promise.all([call('POST', 'crm/imports/' + id + '/start', start), call('POST', 'crm/imports/' + id + '/start', start)]);
  assert.deepEqual(results.map(result => result.status).sort(), [202, 409]);
  assert.equal((await searchContacts('private@example.test')).length, 1);
});

test('O3A-11 My work sums all owned deals and opens a currency-safe stage list beyond the first 500', async () => {
  const read = async () => (await call<MyWork>('GET', 'crm/my-work')).body;
  const before = await read();
  const stage = before.pipeline!.stages[0];
  const foreign = before.currency === 'USD' ? 'EUR' : 'USD';
  await db.query(`INSERT INTO deals (pipeline_id, stage_id, owner_id, name, amount, probability, currency)
    SELECT $1, $2, $3, 'O3A-11 ' || n, 1.25, 40, CASE WHEN n = 502 THEN $4 ELSE $5 END
    FROM generate_series(1,502) AS n`, [before.pipeline!.id, stage.stageId, DEV.id, foreign, before.currency]);
  try {
    const now = await read();
    assert.equal(now.kpis.openDeals, before.kpis.openDeals + 502);
    assert.equal(now.kpis.openPipeline, before.kpis.openPipeline + 626.25);
    assert.equal(now.kpis.weightedPipeline, before.kpis.weightedPipeline + 250.5);
    assert.equal(now.pipeline!.stages[0].count, stage.count + 501);
    const filter = new URLSearchParams({ currency: now.currency, status: 'open', stageId: stage.stageId, ownerId: 'me', limit: '20', page: '25' });
    const list = await call<import('../../src/contracts/crm').DealPage>('GET', 'sales/deals', undefined, filter.toString());
    assert.equal(list.body.total, stage.count + 501);
    assert.equal(list.body.items.length, 20);
    assert.ok(list.body.items.every(row => row.currency === now.currency && row.ownerId === DEV.id && row.stageId === stage.stageId));
  } finally {
    await db.query("DELETE FROM deals WHERE name LIKE 'O3A-11 %' AND owner_id = $1", [DEV.id]);
  }
});

type UndoSummary = import('../../src/contracts').ImportUndoSummary;

test('A13 undo restores unchanged fields only, preserves withdrawn consent and rejects other uploaders', async () => {
  const { devPreviewContacts, devPreviewUpsertContact } = await import('../../src/server/dev-preview');
  const email = 'revert-contact@example.test';
  const { contact } = devPreviewUpsertContact({ email, firstName: 'Before', company: 'Old', tags: ['existing'] });
  const csv = 'email,first_name,company,tags,consent,evidence\n' + email + ',Imported,New,extra,opted_in,Signup 2026-01-01';
  const draft = (await call<ImportDraft>('POST', 'crm/imports', { csv })).body;
  const path = 'crm/imports/' + draft.run.id;
  const start = { mapping: draft.preview.mapping, dryRun: false, updateExisting: true };
  assert.equal((await call<ImportCounts>('POST', path + '/start', start)).body.updated, 1);
  assert.equal(contact.firstName, 'Imported');
  contact.company = 'Later edit';
  contact.consent = 'suppressed';
  contact.suppressed = true;
  const undo = path + '/undo';
  assert.equal(roleOf('POST', undo), 'marketer');
  assert.equal((await call('POST', undo, {})).status, 400);
  assert.equal((await call('POST', undo, { confirm: true }, '', MAYA)).status, 404);
  assert.equal((await call('GET', undo, undefined, '', MAYA)).status, 404);
  const review = (await call<UndoSummary>('GET', undo)).body;
  assert.equal(review.pending, 1);
  assert.equal(JSON.stringify(review).includes('Before'), false);
  assert.equal(contact.firstName, 'Imported');
  const results = await Promise.all([call<UndoSummary>('POST', undo, { confirm: true }), call<UndoSummary>('POST', undo, { confirm: true })]);
  for (const { body, status } of results) {
    assert.equal(status, 200, JSON.stringify(body));
    assert.equal(body.pending, 0);
    assert.equal(body.restoredFields, 2);
    assert.equal(body.conflicts, 1);
    assert.deepEqual(body.issues, [{ row: 2, fields: ['company'] }]);
    assert.equal(body.withdrawn, 0);
  }
  assert.equal(devPreviewContacts().find(row => row.id === contact.id)?.firstName, 'Before');
  assert.equal(contact.company, 'Later edit');
  assert.deepEqual(contact.tags, ['existing']);
  assert.equal(contact.consent, 'suppressed');
  assert.equal(contact.suppressed, true);
});

test('A07 lifecycle checks authority before writing, skips concurrent changes, and emits one event per transition', async () => {
  const { devPreviewUpsertContact } = await import('../../src/server/dev-preview');
  const first = devPreviewUpsertContact({ email: 'first-stage@example.test' }).contact;
  const second = devPreviewUpsertContact({ email: 'second-stage@example.test' }).contact;
  const path = 'crm/contacts/lifecycle';
  const rows = [first, second].map(row => ({ id: row.id, expectedStageId: null }));
  const request = { rows, stageId: 2 };
  const assign = { object: 'contact', ids: [second.id], ownerId: DEV.id };
  assert.equal(roleOf('POST', path), 'marketer');
  assert.equal((await call('POST', 'crm/owners', assign)).status, 200);
  assert.equal((await call('POST', path, request, '', MAYA)).status, 403);
  assert.equal((await call('POST', 'crm/owners', { ...assign, ownerId: MAYA.id }, '', MAYA)).status, 403);
  assert.equal((await call('POST', 'contacts/' + second.id + '/stage', { stageId: 2 }, '', MAYA)).status, 403);
  assert.equal((await call('POST', 'contacts/bulk', { ids: [first.id, second.id], action: 'add_tag', tag: 'private' }, '', MAYA)).status, 403);
  assert.deepEqual(first.tags, []);
  assert.equal(first.stageId, null, 'no partial write on a forbidden selection');
  assert.equal((await call('POST', path, { ...request, stageId: 98765 })).status, 409);
  assert.equal((await call('POST', 'contacts/' + first.id + '/stage', { stageId: 1 })).status, 200);
  const outcome = await call('POST', path, request);
  assert.deepEqual(outcome.body, { updated: 1, unchanged: 0, conflicts: [first.id], unconfirmed: [] });
  assert.equal(first.stageId, 1);
  assert.equal(second.stageId, 2);
  assert.equal(second.stageName, 'Marketing Qualified');
  assert.deepEqual((await call('POST', path, request)).body, { updated: 0, unchanged: 1, conflicts: [first.id], unconfirmed: [] });
  const activity = await listEvents({ contactId: second.id, types: ['contact.updated'] });
  assert.deepEqual(activity.map(item => item.properties.toStageId), [2]);
  assert.equal((await call('POST', path, { rows: [{ id: second.id, expectedStageId: 2 }], stageId: null })).status, 200);
  assert.equal(second.stageId, null);
});
