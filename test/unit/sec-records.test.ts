import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, test } from 'node:test';
import type { User } from '../../src/contracts';

process.env.OWNVERO_CRM_DEV_PREVIEW = 'true';
delete process.env.DATABASE_URL;
const { db } = await import('../../src/server/db');
const { devPreviewTeam } = await import('../../src/server/dev-preview');
const { upsertContact } = await import('../../src/server/directory');
const { crmModule } = await import('../../src/server/crm/module');
const { audienceEndpoints } = await import('../../src/server/routes/audience');
const { changeUser } = await import('../../src/server/auth');
const { runSequenceStep } = await import('../../src/server/crm/sequences');
const [admin, rep] = devPreviewTeam();

after(() => db.close());

async function call<T = unknown>(actor: User, method: string, path: string, data?: unknown): Promise<T> {
  const entry = [...crmModule.endpoints, ...audienceEndpoints].find(e => e.method === method && e.path.test(path));
  assert.ok(entry, path);
  const request = new Request('http://localhost/api/console/' + path, {
    method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(data),
  });
  const result = await entry.handler({ request, user: actor, params: entry.path.exec(path)!.slice(1), query: new URLSearchParams() });
  if (result instanceof Response) return (result.headers.get('content-type')?.includes('application/json') ? await result.json() : await result.text()) as T;
  return result as T;
}

const denied = { status: 403 };
async function contactFor(user: User) {
  const { contact } = await upsertContact({ email: randomUUID() + '@example.test', source: 'test' });
  await call(admin, 'POST', 'crm/owners', { ids: [contact.id], object: 'contact', ownerId: user.id });
  return contact.id;
}

test('A30-01 the same contact boundary covers the legacy engine, sales email, activities, merges and lead conversion', async () => {
  const id = await contactFor(admin);
  const own = await contactFor(rep);
  await call(admin, 'POST', 'crm/leads', { contactIds: [id, own] });
  await assert.rejects(call(rep, 'POST', 'crm/leads/bulk', { contactIds: [own, id], status: 'qualified' }), denied);
  await assert.rejects(call(rep, 'PATCH', 'crm/leads/' + id, { status: 'qualified' }), denied);
  await assert.rejects(call(rep, 'POST', 'crm/leads/' + id + '/convert', {}), denied);
  await assert.rejects(call(rep, 'POST', 'crm/contacts/' + id + '/email', { subject: 'Unauthorised', body: 'Denied' }), denied);
  await assert.rejects(call(rep, 'POST', 'crm/activities', { contactId: id, type: 'note', body: 'Denied' }), denied);
  await assert.rejects(call(rep, 'POST', 'crm/duplicates/merge', { survivorId: own, duplicateIds: [id] }), denied);
  await assert.rejects(call(rep, 'POST', 'contacts/' + id + '/points', { delta: 42 }), denied);
  await assert.rejects(call(rep, 'POST', 'contacts/' + id + '/consent', { action: 'opted_in', evidence: 'Denied' }), denied);
  assert.equal((await db.query("SELECT 1 FROM lead_qualifications WHERE contact_id = ANY($1) AND status = 'qualified'", [[id, own]])).rowCount, 0);
  await call(rep, 'PATCH', 'crm/leads/' + own, { status: 'qualified' });
  assert.equal((await db.query("SELECT 1 FROM lead_qualifications WHERE contact_id = $1 AND status = 'qualified'", [own])).rowCount, 1);
});

test('A30-02 sales writes and CSV scope respect current owners, including bulk transfer and task completion', async () => {
  const makeDeal = (user: User) => call<{ id: string; name: string }>(user, 'POST', 'sales/deals', { name: 'Restricted ' + randomUUID() });
  const mine = await makeDeal(rep);
  const other = await makeDeal(admin);
  await assert.rejects(call(rep, 'PATCH', 'sales/deals/' + other.id, { ownerId: rep.id }), denied);
  await assert.rejects(call(rep, 'POST', 'sales/deals/' + other.id + '/close', { outcome: 'won' }), denied);
  const bulk = await call<{ updated: number }>(rep, 'POST', 'sales/deals/bulk', { ids: [mine.id, other.id], archive: true });
  assert.equal(bulk.updated, 1);
  assert.equal((await db.query('SELECT archived_at FROM deals WHERE id = $1', [other.id])).rows[0].archived_at, null);
  await call(rep, 'POST', 'sales/deals/' + mine.id + '/archive', { archived: false });
  const csv = await call<string>(rep, 'GET', 'sales/deals/export');
  assert.ok(csv.includes(mine.name) && !csv.includes(other.name));
  assert.ok((await call<string>(admin, 'GET', 'sales/deals/export')).includes(other.name));
  await assert.rejects(call(rep, 'POST', 'sales/tasks', { title: 'Denied', dealId: other.id }), denied);
  const task = await call<{ id: string }>(admin, 'POST', 'sales/tasks', { title: 'Assigned' });
  const own = await call<{ id: string }>(rep, 'POST', 'sales/tasks', { title: 'Own' });
  await assert.rejects(call(rep, 'POST', 'sales/tasks/bulk-complete', { ids: [own.id, task.id] }), denied);
  assert.equal((await db.query("SELECT 1 FROM tasks WHERE id = ANY($1) AND status = 'open'", [[task.id, own.id]])).rowCount, 2);
  await assert.rejects(call(rep, 'PATCH', 'sales/tasks/' + task.id, { assigneeId: rep.id }), denied);
  await assert.rejects(call(rep, 'DELETE', 'sales/tasks/' + task.id), denied);
  await call(admin, 'PATCH', 'sales/tasks/' + task.id, { assigneeId: rep.id });
  await call(rep, 'POST', 'sales/tasks/' + task.id + '/complete');
});

async function sequence() {
  const contactId = await contactFor(rep);
  const body = { name: 'Access check', steps: [{ kind: 'task', taskTitle: randomUUID(), delayDays: 1 }] };
  const { id } = await call<{ id: string }>(rep, 'POST', 'sales/sequences', body);
  const base = 'sales/sequences/' + id;
  await call(rep, 'POST', base + '/enrol', { contactIds: [contactId] });
  const [{ id: enrolmentId }] = await call<{ id: string }[]>(rep, 'GET', base + '/enrolments');
  return { base, body, contactId, enrolmentId };
}

test('C14-01 restored permissions cannot reactivate a queued sales step or a revoked session', async () => {
  const { enrolmentId } = await sequence();
  await db.query("INSERT INTO sessions (token_hash,user_id,expires_at) VALUES ($1,$2,now()+interval '1 hour')", [randomUUID(), rep.id]);
  await changeUser(rep.id, { role: 'analyst' });
  try {
    await assert.rejects(call(rep, 'POST', 'sales/deals', { name: 'Stale session' }), denied);
  } finally {
    await changeUser(rep.id, { role: 'marketer' });
  }
  await runSequenceStep({ enrolmentId, position: 0 });
  assert.equal((await db.query('SELECT 1 FROM sessions WHERE user_id=$1', [rep.id])).rowCount, 0);
  assert.equal((await db.query('SELECT status FROM crm_sequence_enrolments WHERE id=$1', [enrolmentId])).rows[0].status, 'stopped');
  assert.equal((await db.query('SELECT 1 FROM crm_sequence_step_runs WHERE enrolment_id=$1', [enrolmentId])).rowCount, 0);
});

test('C14-02 a reassigned contact stops the sequence before delivery and cannot be enrolled again by the former owner', async () => {
  const { base, contactId, enrolmentId } = await sequence();
  await call(admin, 'POST', 'crm/owners', { ids: [contactId], object: 'contact', ownerId: admin.id });
  await runSequenceStep({ enrolmentId, position: 0 });
  await assert.rejects(call(rep, 'POST', base + '/enrol', { contactIds: [contactId] }), denied);
  assert.equal((await db.query('SELECT status FROM crm_sequence_enrolments WHERE id=$1', [enrolmentId])).rows[0].status, 'stopped');
  assert.equal((await db.query('SELECT 1 FROM crm_sequence_step_runs WHERE enrolment_id=$1', [enrolmentId])).rowCount, 0);
});

test('C14-03 two workers racing one step create exactly one task', async () => {
  const { body, enrolmentId } = await sequence();
  await Promise.all([0, 1].map(() => runSequenceStep({ enrolmentId, position: 0 })));
  assert.equal((await db.query('SELECT 1 FROM tasks WHERE title = $1', [body.steps[0].taskTitle])).rowCount, 1);
});
