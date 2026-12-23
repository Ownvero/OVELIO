import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { db } from '../../src/server/db';
import { changeDepartment, governance, revokeSessions } from '../../src/server/enterprise';

delete process.env.DATABASE_URL;
delete process.env.OWNVERO_CRM_DEV_PREVIEW;
delete process.env.VERCEL;
process.env.OWNVERO_CRM_EMBEDDED_DB = 'true';
after(() => db.close());

test('H02-31 delegated session removal is department scoped, expires, and cannot survive a role change', async () => {
  const create = async (role: string, name: string) => (await db.query<{id:string}>(
    "INSERT INTO users(email, name, role, password_hash) VALUES ($1,$2,$3,'locked') RETURNING id", [name + '@example.test', name, role])).rows[0].id;
  const admin = await create('admin', 'admin');
  const lead = await create('marketer', 'lead');
  const member = await create('analyst', 'member');
  const foreign = await create('analyst', 'foreign');
  await assert.rejects(changeDepartment(lead, { action: 'create', name: 'Sales' }), /administrator/);
  const { id } = await changeDepartment(admin, { action: 'create', name: 'Sales' });
  await changeDepartment(admin, { action: 'assign', department: id, user: member, delegateDays: 0 });
  await assert.rejects(changeDepartment(admin, { action: 'assign', department: id, user: member, delegateDays: 1 }), /marketer/);
  const delegate = () => changeDepartment(admin, { action: 'assign', department: id, user: lead, delegateDays: 7 });
  await delegate();
  await db.query("INSERT INTO sessions VALUES ('a',$1,now()+interval '2 hours'), ('b',$2,now()+interval '2 hours')", [member, foreign]);
  const scoped = await governance(lead);
  assert.equal(scoped.admin, false);
  assert.deepEqual(scoped.people.map(row => row.id).sort(), [lead, member].sort());
  assert.equal((await governance(member)).people.length, 1);
  for (const other of [admin, foreign, lead]) await assert.rejects(revokeSessions(lead, other), /access/);
  assert.equal((await revokeSessions(lead, member)).revoked, 1);
  assert.equal((await db.query('SELECT access_version::int AS version FROM users WHERE id=$1', [member])).rows[0].version, 1);
  assert.equal((await db.query('SELECT token_hash FROM sessions')).rows[0].token_hash, 'b');
  assert.equal((await governance(admin)).events[0].action, 'revoke-sessions');
  await db.query("UPDATE department_members SET delegate_until = now() - interval '1 day' WHERE user_id = $1", [lead]);
  await assert.rejects(revokeSessions(lead, member), /access/);
  await delegate();
  for (const role of ['analyst','marketer']) await db.query('UPDATE users SET role=$2 WHERE id=$1', [lead,role]);
  await assert.rejects(revokeSessions(lead, member), /access/);
  await delegate();
  await changeDepartment(admin, { action: 'remove', user: member });
  await assert.rejects(revokeSessions(lead, member), /access/);
});

test('H02-32 restoring a role cannot reactivate a provider connection or release a waiting sample', async () => {
  const actor = (await db.query("INSERT INTO users(email,name,role,password_hash) VALUES ('owner@example.test','Publisher','admin','locked') RETURNING id")).rows[0].id;
  const connection = (await db.query(`INSERT INTO inbox_connections(owner_id,kind,identity,credentials)
    VALUES ($1,'voice','test','test') RETURNING id,revision`, [actor])).rows[0];
  const draft = (await db.query("INSERT INTO newsletter_drafts(name,status,approved_by) VALUES ('Cohort','sending',$1) RETURNING id", [actor])).rows[0].id;
  await db.query(`INSERT INTO newsletter_holdbacks(draft_id,sample_id,sample_size,held_size,held,variants,state)
    VALUES ($1,1,2,1,'{"1":true}','{"A":"test"}','waiting')`, [draft]);
  for (const role of ['analyst','admin']) await db.query('UPDATE users SET role=$2 WHERE id=$1', [actor,role]);
  const current = (await db.query('SELECT credentials,revision FROM inbox_connections WHERE id=$1', [connection.id])).rows[0];
  assert.equal(current.credentials, null);
  assert.notEqual(current.revision, connection.revision);
  assert.deepEqual((await db.query(`SELECT state,held,variants,status FROM newsletter_holdbacks h
    JOIN newsletter_drafts n ON n.id=h.draft_id WHERE h.draft_id=$1`, [draft])).rows[0],
  { state: 'stopped', held: {}, variants: {}, status: 'cancelled' });
});
