import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import type { User } from '../../src/contracts';
import type { DealImportBatch, DealImportPreview, DealImportInput } from '../../src/contracts/deal-imports';

process.env.OWNVERO_CRM_DEV_PREVIEW = 'true';
delete process.env.DATABASE_URL;
const { db } = await import('../../src/server/db');
const { crmModule } = await import('../../src/server/crm/module');
const { searchContacts } = await import('../../src/server/directory');
const { loadPipelines } = await import('../../src/server/crm/shared');
const { listDeals } = await import('../../src/server/crm/deals');
const { listEvents } = await import('../../src/server/events');

after(async () => { await db.close(); });
const dev = { id: '00000000-0000-4000-8000-000000000001', email: 'dev@ownvero-crm.test', name: 'Developer Test', role: 'admin' as const };
const maya = { id: '00000000-0000-4000-8000-000000000002', email: 'maya@ownvero-crm.test', name: 'Maya Chen', role: 'marketer' as const };

async function call<T>(path: string, body?: unknown, user: User = dev): Promise<T> {
  const method = body === undefined ? 'GET' : 'POST';
  const entry = crmModule.endpoints.find(item => item.method === method && item.path.test(path));
  assert.ok(entry, method + ' ' + path);
  assert.equal(entry.role, 'marketer');
  const request = new Request('http://localhost/api/console/' + path, { method, body: JSON.stringify(body) });
  return await entry.handler({ request, user, params: entry.path.exec(path)!.slice(1), query: new URL(request.url).searchParams }) as T;
}

async function input(name: string): Promise<DealImportInput> {
  const [pipeline] = await loadPipelines();
  const [contact] = await searchContacts('claire');
  return {
    fileName: 'pipeline.csv', pipelineId: pipeline.id,
    stages: [{ from: 'Interested', to: pipeline.stages[1].id }],
    rows: [{ name, stage: 'Interested', email: contact.email.toUpperCase(), amount: '650.25', expectedCloseDate: '2028-02-29', probability: '31' }],
  };
}

const preview = (body: DealImportInput, user = dev as User) => call<DealImportPreview>('sales/imports/preview', body, user);
const commit = (id: string, body: DealImportInput, user = dev as User) => call<DealImportBatch>(`sales/imports/${id}/commit`, body, user);
const undo = (id: string, user = dev as User) => call<DealImportBatch>(`sales/imports/${id}/undo`, { confirm: true }, user);

test('A14-01 reviewed opportunity links to an existing contact and enters the mapped stage once, without starting a campaign', async () => {
  const name = 'A14 Spring launch';
  const body = await input(name);
  const review = await preview(body);
  assert.deepEqual(review.issues, []);
  assert.ok(review.id);
  assert.equal(review.items[0].stage, 'Qualified');
  assert.equal((await listDeals({ q: name })).total, 0);
  const [one, two] = await Promise.all([commit(review.id, body), commit(review.id, body)]);
  assert.deepEqual(one, two);
  assert.equal(one.count, 1);
  const deals = await listDeals({ q: name });
  assert.equal(deals.total, 1);
  const [deal] = deals.items;
  assert.equal(deal.contactEmail, body.rows[0].email.toLowerCase());
  assert.equal(deal.stageId, body.stages[0].to);
  assert.equal(deal.amount, 650.25);
  assert.equal(deal.ownerId, dev.id);
  assert.equal(deal.probability, 31);
  assert.equal(deal.expectedCloseDate, '2028-02-29');
  assert.equal(deal.source, 'import:' + review.id);
  assert.equal((await listEvents({ dealId: deal.id, types: ['deal.created'] })).length, 0);
  assert.equal((await preview(body)).id, null);
  const result = await undo(one.id);
  assert.equal(result.archived, 1);
  assert.deepEqual(await undo(one.id), result);
  assert.equal((await listDeals({ q: name })).total, 0);
  assert.equal((await listDeals({ q: name }, { archived: true })).total, 1);
});

test('A14-02 other members cannot list, commit or undo a batch, and a disabled or demoted owner loses authority', async () => {
  const body = await input('A14 Authority');
  const { id } = await preview(body);
  assert.ok(id);
  const forbidden = await preview(body, maya);
  assert.equal(forbidden.id, null);
  assert.deepEqual(forbidden.items, []);
  await assert.rejects(commit(id, body, maya), { status: 404 });
  await db.query('UPDATE users SET disabled_at = now() WHERE id = $1', [dev.id]);
  try {
    await assert.rejects(commit(id, body), { status: 403 });
  } finally {
    await db.query('UPDATE users SET disabled_at = NULL WHERE id = $1', [dev.id]);
  }
  await commit(id, body);
  const history = await call<{ items: DealImportBatch[] }>('sales/imports', undefined, maya);
  assert.equal(history.items.length, 0);
  await assert.rejects(undo(id, maya), { status: 404 });
  await assert.rejects(call(`sales/imports/${id}/undo`, {}), /confirm/);
  await db.query("UPDATE users SET role = 'analyst' WHERE id = $1", [dev.id]);
  try {
    await assert.rejects(undo(id), { status: 403 });
    await assert.rejects(call('sales/imports'), { status: 403 });
  } finally {
    await db.query("UPDATE users SET role = 'admin' WHERE id = $1", [dev.id]);
  }
  assert.equal((await undo(id)).archived, 1);
});

test('A14-03 incorrect dates, amounts, probability, currency, contact, duplicate and stage mapping block the whole file', async () => {
  const body = await input('A14 Invalid');
  const [first] = body.rows;
  const [main, second] = await loadPipelines();
  for (const to of [main.stages.find(stage => stage.outcome === 'won')!.id, second.stages[0].id]) {
    assert.equal((await preview({ ...body, stages: [{ from: first.stage, to }] })).id, null);
  }
  const invalid = [
    { amount: '1000000000000' }, { amount: '1.001' }, { amount: '-8' }, { probability: '100.1' },
    { expectedCloseDate: '2026-02-29' }, { currency: 'USD' }, { email: 'missing@example.test' }, { stage: 'Unmapped' },
  ];
  body.rows.push(...invalid.map((change, index) => ({ ...first, name: first.name + index, ...change })), { ...first, name: first.name.toLowerCase() });
  const result = await preview(body);
  assert.equal(result.id, null);
  assert.deepEqual(result.issues.map(issue => issue.row), [3, 4, 5, 6, 7, 8, 9, 10, 11]);
  assert.equal((await listDeals({ q: first.name })).total, 0);
  await assert.rejects(preview({ ...body, rows: [{ ...first, ownerId: maya.id } as typeof first] }), /ownerId/);
  await assert.rejects(preview({ ...body, rows: Array(251).fill(first) }), /250/);
});

test('A14-04 commit re-checks the reviewed content, stage requirements, ownership and simultaneous imports', async () => {
  const body = await input('A14 Concurrent');
  const [one, two] = await Promise.all([preview(body), preview(body)]);
  assert.ok(one.id && two.id);
  await assert.rejects(commit(one.id, { ...body, rows: [{ ...body.rows[0], amount: '99' }] }), { status: 409 });
  const stageId = body.stages[0].to;
  await db.query("UPDATE pipeline_stages SET required_fields = ARRAY['company'] WHERE id = $1", [stageId]);
  try {
    await assert.rejects(commit(one.id, body), { status: 409 });
    assert.match((await preview(body)).issues[0].message, /company/);
  } finally {
    await db.query("UPDATE pipeline_stages SET required_fields = '{}' WHERE id = $1", [stageId]);
  }
  const [claire] = await searchContacts('claire');
  await db.query("UPDATE record_owners SET owner_id = $1 WHERE object = 'contact' AND record_id = $2", [maya.id, claire.id]);
  try {
    await assert.rejects(commit(one.id, body), { status: 409 });
  } finally {
    await db.query("UPDATE record_owners SET owner_id = $1 WHERE object = 'contact' AND record_id = $2", [dev.id, claire.id]);
  }
  const attempts = await Promise.allSettled([commit(one.id, body), commit(two.id, body)]);
  assert.equal(attempts.filter(result => result.status === 'fulfilled').length, 1);
  assert.equal((await listDeals({ q: body.rows[0].name })).total, 1);
  for (const result of attempts) if (result.status === 'fulfilled') await undo(result.value.id);
});

test('A14-05 undo preserves edits, tasks and ownership changes while archiving untouched deals', async () => {
  const body = await input('A14 Preserve');
  body.rows = [1, 2, 3, 4].map(index => ({ ...body.rows[0], name: 'A14 Preserve ' + index }));
  const { id } = await preview(body);
  assert.ok(id);
  await commit(id, body);
  const [{ id: edited }, { id: linked }, { id: reassigned }] = (await listDeals({ q: 'A14 Preserve' }, { sort: 'name', dir: 'asc' })).items;
  // Even a direct write that does not advance updated_at must be protected.
  await db.query("UPDATE deals SET amount = 817 WHERE id = $1", [edited]);
  await call('sales/tasks', { title: 'Follow up', dealId: linked });
  await db.query('UPDATE deals SET owner_id = $2 WHERE id = $1', [reassigned, maya.id]);
  const result = await undo(id);
  assert.deepEqual(result.skippedRows, [2, 3, 4]);
  assert.equal(result.archived, 1);
  assert.deepEqual(await commit(id, body), result);
  const remaining = await listDeals({ q: 'A14 Preserve' }, { sort: 'name', dir: 'asc' });
  assert.equal(remaining.total, 3);
  assert.equal(remaining.items[0].amount, 817);
  assert.equal(remaining.items[1].openTasks, 1);
  assert.equal(remaining.items[2].ownerId, maya.id);
});

test('A14-07 field mapping sends only selected values and rejects malformed rows and reused source columns', async () => {
  const { parseDealSheet, mappedDeals } = await import('../../src/components/crm/deal-file');
  const { sheet, mapping } = parseDealSheet('export.csv', '\uFEFFProject,Stage,Contact email,Value,Internal notes\r\n"Review, March",New,review@example.test,82.50,private');
  assert.equal(mapping.name, undefined);
  assert.equal(mapping.email, 'Contact email');
  assert.equal(mapping.amount, 'Value');
  const mapped = mappedDeals(sheet, { ...mapping, name: 'Project' });
  assert.deepEqual(mapped, [{
    name: 'Review, March', email: 'review@example.test', stage: 'New', amount: '82.50',
    expectedCloseDate: '', currency: '', probability: '',
  }]);
  assert.throws(() => mappedDeals(sheet, { ...mapping, name: 'Value' }), /different source/);
  assert.throws(() => parseDealSheet('bad.csv', 'Name,Stage,Email\nOne,New'), /same number/);
  assert.throws(() => parseDealSheet('bad.csv', 'Name,Name,Email\nOne,New,c@example.test'), /unique column/);
  assert.throws(() => parseDealSheet('bad.csv', 'Name,Stage,Email\n' + 'One,New,c@example.test\n'.repeat(251)), /250/);
});
