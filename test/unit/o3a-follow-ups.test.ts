import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import type { User } from '@/contracts';
import type { Deal, MyWork } from '@/contracts/crm';

process.env.OWNVERO_CRM_DEV_PREVIEW = 'true';
delete process.env.DATABASE_URL;
const { db } = await import('../../src/server/db');
const { crmModule } = await import('../../src/server/crm/module');
const { myWork } = await import('../../src/server/crm/my-work');
after(() => db.close());

const viewer: User = { id: '00000000-0000-4000-8000-000000000001', name: 'Developer Test', email: 'dev@ownvero-crm.test', role: 'admin' };
const other: User = { id: '00000000-0000-4000-8000-000000000002', name: 'Maya Chen', email: 'maya@ownvero-crm.test', role: 'marketer' };
const path = 'crm/my-work/follow-ups';
async function call(method: string, body?: unknown, user = viewer, offset = 0) {
  const entry = crmModule.endpoints.find(item => item.method === method && item.path.test(path));
  assert.equal(entry?.role, 'marketer');
  const query = new URLSearchParams({ offset: String(offset) });
  const request = new Request('http://localhost/' + path, { method, body: body ? JSON.stringify(body) : undefined });
  const result = await entry!.handler({ request, user, params: [], query });
  return result instanceof Response ? result.json() : result;
}

async function newDeal(name: string, owner = viewer, age = 0) {
  const { pipeline } = await myWork(owner);
  const result = await db.query<{ id: string }>(`INSERT INTO deals
    (pipeline_id, stage_id, owner_id, name, amount, currency, contact_id, company_id, expected_close_date)
    VALUES ($1,$2,$3,$4,0.25,'USD',2,1,CURRENT_DATE - $5::int) RETURNING id`,
    [pipeline!.id, pipeline!.stages[0].stageId, owner.id, name, age]);
  return result.rows[0].id;
}

test('O3A-16 a small overdue deal is still found below 501 healthy ones and recent contact activity counts', async () => {
  const id = await newDeal('Unplanned below the cutoff', viewer, 30);
  const { pipeline } = await myWork(viewer);
  await db.query(`INSERT INTO deals (pipeline_id, stage_id, owner_id, name, amount)
    SELECT $1,$2,$3,'Large ' || n, 50000+n FROM generate_series(1,501) n`, [pipeline!.id,pipeline!.stages[0].stageId,viewer.id]);
  try {
    const data: MyWork = await myWork(viewer);
    assert.ok(data.atRiskDeals.some(row => row.id === id && row.overdue));
    assert.ok(data.atRiskDeals.every(row => row.health === 'at_risk'));
    const first = await call('GET') as {items: Deal[]};
    const next = await call('GET', undefined, viewer, 10) as {items: Deal[]; offset: number};
    assert.equal(next.offset, 10);
    assert.equal(new Set([...first.items, ...next.items].map(row => row.id)).size, 20);
    const stale = await call('GET', undefined, viewer, 750) as {items: Deal[]; offset: number};
    assert.equal(stale.offset, 0);
    assert.deepEqual(stale.items.map(row => row.id), first.items.map(row => row.id));
    await db.query(`UPDATE deals SET expected_close_date = null, created_at = now() - interval '22 days' WHERE id = $1`, [id]);
    await db.query(`INSERT INTO deal_stage_history (deal_id, to_stage_id, changed_at) SELECT id,stage_id,now() FROM deals WHERE id=$1`, [id]);
    await db.query(`INSERT INTO activities (type,contact_id) VALUES ('call',2)`);
    assert.equal((await myWork(viewer)).atRiskDeals.some(row => row.id === id),false);
  } finally { await db.query(`DELETE FROM deals WHERE name LIKE 'Large %' OR id=$1`,[id]); }
});

test('O3A-17 only owned open deals without open tasks enter review, including foreign currencies', async () => {
  const before = await call('GET') as {total: number};
  const mine = await newDeal('Account renewal',viewer,100);
  const theirs = await newDeal('Another user',other,200);
  const linked = await newDeal('Already planned',viewer,300);
  await db.query(`INSERT INTO tasks (title,assignee_id,deal_id) VALUES ('Owned by a colleague',$1,$2)`,[other.id,linked]);
  const queue = await call('GET') as {total: number; items: Deal[]};
  assert.equal(queue.total,before.total+1);
  assert.equal(queue.items[0].id,mine);
  assert.equal(queue.items[0].currency,'USD');
  assert.ok(queue.items.every(row=>row.ownerId===viewer.id && row.status==='open' && !row.openTasks));
  assert.equal((await myWork(viewer)).kpis.withoutTask,queue.total);
  const input = {dealId:mine, dueAt:new Date(Date.now()+86_400_000).toISOString(),title:'Check the renewal', type:'call'};
  await assert.rejects(call('POST',{...input,dealId:theirs}),{status:404});
  await assert.rejects(call('POST',{...input,dealId:linked}),{status:409});
  await assert.rejects(call('POST',{...input,assigneeId:other.id}));
  await assert.rejects(call('POST',{...input,dueAt:'2000-01-01T00:00:00Z'}));
  await assert.rejects(call('POST',input,other),{status:404});
  const attempts=await Promise.allSettled([call('POST',input),call('POST',input)]);
  assert.equal(attempts.filter(r=>r.status==='fulfilled').length,1);
  assert.ok(attempts.some(r=>r.status==='rejected' && r.reason.status===409));
  const tasks=await db.query(`SELECT * FROM tasks WHERE deal_id=$1`,[mine]);
  assert.equal(tasks.rows.length,1);
  const task=tasks.rows[0];
  assert.equal(task.assignee_id,viewer.id);
  assert.equal(task.type,'call');
  assert.equal(Number(task.contact_id),2);
  assert.equal(Number(task.company_id),1);
  assert.equal((await db.query("SELECT 1 FROM events WHERE type='task.created' AND entity_id=$1",[task.id])).rows.length,1);
  assert.equal((await db.query("SELECT 1 FROM audit_log WHERE entity_type='task' AND entity_id=$1",[task.id])).rows.length,1);
  assert.equal((await myWork(viewer)).kpis.withoutTask,before.total);
  await db.query("UPDATE tasks SET status='done' WHERE id=$1",[task.id]);
  assert.equal((await myWork(viewer)).kpis.withoutTask,queue.total);
  await db.query("UPDATE deals SET archived_at=now() WHERE id=$1",[mine]);
  await assert.rejects(call('POST',input),{status:404});
  assert.equal((await myWork(viewer)).kpis.withoutTask,before.total);
});
