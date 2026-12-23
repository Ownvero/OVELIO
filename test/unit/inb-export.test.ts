import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, test } from 'node:test';
import Papa from 'papaparse';
import type { User } from '../../src/contracts';

process.env.OWNVERO_CRM_DEV_PREVIEW = 'true';
delete process.env.DATABASE_URL;

const { db } = await import('../../src/server/db');
const { inboxEndpoints } = await import('../../src/server/crm/inbox');
const { devPreviewTeam } = await import('../../src/server/dev-preview');
const [owner, reader] = devPreviewTeam();
after(() => db.close());

async function account() {
  const box = randomUUID();
  await db.query(`INSERT INTO crm_mailboxes(id,user_id,provider,email,refresh_token_enc) VALUES ($1,$2,'google',$3,'fixture')`,
    [box,owner.id,box+'@example.test']);
  return box;
}

function grant(box: string) {
  return db.query('INSERT INTO crm_mailbox_members(mailbox_id,user_id) VALUES ($1,$2)', [box, reader.id]);
}

async function csv(user: User, q: string) {
  const path = 'sales/inbox/export';
  const route = inboxEndpoints.find(entry => entry.path.test(path))!;
  const response = await route.handler({ user, query: new URLSearchParams({ q }), params: [],
    request: new Request('https://local.example.test/api/console/' + path) }) as Response;
  assert.equal(response.headers.get('cache-control'),'no-store');
  const parsed = Papa.parse<string[]>(await response.text(), { skipEmptyLines: true });
  assert.deepEqual(parsed.errors, []);
  return parsed.data.slice(1);
}

test('C11-01 a single ranked export includes only the latest authorised match and exact counts per contact', async () => {
  const box = await account();
  const privateBox = await account();
  const q = 'C11-01';
  await grant(box);
  await db.query(`INSERT INTO activities(type,subject,body,mailbox_id,contact_id,direction,occurred_at)
    SELECT 'email',$1,repeat('A',400),$2,80000+i%80,'inbound',now()-i*interval '1 minute' FROM generate_series(1,8000) i`,[q,box]);
  await db.query(`INSERT INTO activities(type,subject,body,mailbox_id,contact_id,direction)
    VALUES ('email',$1,'hidden activity',$2,80001,'inbound'), ('email','other subject','irrelevant',$3,80001,'inbound')`,
    [q,privateBox,box]);
  const [linked, unlinked, privateId] = [randomUUID(), randomUUID(), randomUUID()];
  await db.query(`INSERT INTO messages(id,category,status,to_email,from_email,subject,html,source,mailbox_id,contact_id)
    SELECT id,'sales','sent','hidden@example.test','from@example.test',$4,'','sales',CASE WHEN id=$3 THEN $5::uuid ELSE NULL END,80002
    FROM unnest(ARRAY[$1,$2,$3]::uuid[]) id`,[linked,unlinked,privateId,q,privateBox]);
  await db.query(`INSERT INTO activities(type,subject,body,message_id,contact_id,direction)
    VALUES ('email',$1,'linked',$2,80002,'outbound'), ('email',$1,'must not match',$3,80003,'outbound')`,[q,linked,privateId]);
  const rows = await csv(reader,q);
  assert.equal(rows.length,80);
  assert.equal(rows.reduce((n,row)=>n+Number(row[6]),0),8002);
  assert.ok(rows.every(row=>row[2]===q && row[3].length<=200));
  assert.doesNotMatch(JSON.stringify(rows),/hidden activity|irrelevant|must not match/);
  await db.query('DELETE FROM crm_mailbox_members WHERE mailbox_id=$1',[box]);
  assert.deepEqual((await csv(reader,q)).map(row=>row[6]), ['2']);
});

test('C11-02 removal and regrant during lookup invalidates the entire result including mixed public threads', async t => {
  const box = await account();
  await grant(box);
  await db.query(`INSERT INTO activities(type,subject,mailbox_id,contact_id)
    VALUES ('email','C11-02',$1,81000),('email','C11-02',NULL,81000)`,[box]);
  const query = db.query.bind(db);
  let revoked = false;
  t.mock.method(db, 'query', async (sql:string, values?: unknown[])=>{
    const result = await query(sql,values);
    if (!revoked && sql.includes('FROM activities a') && result.rows.length) {
      revoked = true;
      await query('DELETE FROM crm_mailbox_members WHERE mailbox_id=$1',[box]);
      await grant(box);
    }
    return result;
  });
  await assert.rejects(csv(reader,'C11-02'),{status:403});
  assert.ok(revoked);
  assert.deepEqual((await csv(reader,'C11-02')).map(row=>row[6]),['2']);
});

test('C11-03 restoration of an operator does not restore retired tokens or membership', async () => {
  const box = await account();
  await grant(box);
  await db.query("INSERT INTO activities(type,subject,mailbox_id,contact_id) VALUES ('email','C11-03',$1,81001)",[box]);
  assert.equal((await csv(reader,'C11-03')).length,1);
  await db.query("UPDATE users SET disabled_at=now() WHERE id=$1",[owner.id]);
  await assert.rejects(csv(owner,'C11-03'),{status:403});
  await db.query("UPDATE users SET disabled_at=NULL WHERE id=$1",[owner.id]);
  assert.deepEqual(await csv(owner,'C11-03'),[]);
  assert.deepEqual(await csv(reader,'C11-03'),[]);
  assert.deepEqual((await db.query('SELECT status,refresh_token_enc,access_token_enc FROM crm_mailboxes WHERE id=$1',[box])).rows,
    [{status:'revoked',refresh_token_enc:'',access_token_enc:null}]);
});

test('C11-04 a mailbox grant cannot expose a restricted contact, its notes, attachments or a mixed thread', async () => {
  const box = await account();
  await grant(box);
  await db.query("INSERT INTO record_owners(object,record_id,owner_id) VALUES ('contact',88001,$1)",[owner.id]);
  await db.query("INSERT INTO activities(type,subject,mailbox_id,contact_id) VALUES ('email','C11-04',$1,88001)",[box]);
  await db.query(`INSERT INTO crm_mailbox_messages(mailbox_id,provider_message_id,thread_id,subject,contact_id,direction)
    VALUES ($1,'secret','mixed','C11-04',88001,'inbound'), ($1,'visible','mixed','C11-04',88002,'inbound')`,[box]);
  assert.deepEqual(await csv(reader,'C11-04'),[]);
  assert.equal((await csv(owner,'C11-04')).length,1);
  const { mailboxEndpoints } = await import('../../src/server/crm/mailboxes');
  for (const path of ['team','thread','message','attachment']) {
    const method = mailboxEndpoints.find(endpoint=>endpoint.method==='GET' && endpoint.path.test('sales/inbox/'+path))!;
    const query = new URLSearchParams({mailboxId:box,threadId:'mixed',messageId:'visible',attachmentId:'1'});
    await assert.rejects(async()=>method.handler({user:reader,query,params:[],request:new Request('https://local.example.test')}),{status:404});
  }
  const list = mailboxEndpoints.find(entry=>entry.method==='GET' && entry.path.test('sales/inbox/threads'))!;
  assert.deepEqual(await list.handler({user:reader,query:new URLSearchParams({q:'C11-04'}),params:[],
    request:new Request('https://local.example.test')}),[]);
});

test('C11-05 changing a related company owner during directory enrichment blocks the whole CSV', async t => {
  const box = await account();
  await grant(box);
  await db.query(`INSERT INTO activities(type,subject,mailbox_id,contact_id,company_id)
    VALUES ('email','C11-05',$1,88005,88006), ('email','C11-05',NULL,88005,NULL)`, [box]);
  const query = db.query.bind(db);
  let assigned = false;
  t.mock.method(db,'query',async(sql:string,values?:unknown[])=>{
    const result = await query(sql,values);
    if(!assigned && sql.includes('FROM activities a') && result.rows.length){
      assigned=true;
      await query("INSERT INTO record_owners(object,record_id,owner_id) VALUES ('company',88006,$1)",[owner.id]);
    }
    return result;
  });
  await assert.rejects(csv(reader,'C11-05'),{status:403});
  assert.ok(assigned);
  assert.deepEqual((await csv(reader,'C11-05')).map(row=>row[6]),['1']);
});

test('C11-06 a changed directory match cannot expose an earlier restricted recipient', async () => {
  const box = await account();
  await grant(box);
  const original = randomUUID();
  await db.query("INSERT INTO record_owners(object,record_id,owner_id) VALUES ('contact',88007,$1)",[owner.id]);
  await db.query(`INSERT INTO messages(id,category,status,to_email,from_email,subject,html,source,mailbox_id,contact_id,provider_message_id)
    VALUES ($1,'sales','sent','private@example.test','mailbox@example.test','C11-06','','sales',$2,88007,'changed')`,[original,box]);
  await db.query(`INSERT INTO activities(type,subject,mailbox_id,contact_id,message_id,direction)
    VALUES ('email','C11-06',$1,88008,$2,'outbound')`,[box,original]);
  await db.query(`INSERT INTO crm_mailbox_messages(mailbox_id,provider_message_id,thread_id,subject,contact_id,direction)
    VALUES ($1,'changed','changed','C11-06',88008,'outbound')`,[box]);
  assert.deepEqual(await csv(reader,'C11-06'),[]);
  const { mailboxEndpoints } = await import('../../src/server/crm/mailboxes');
  const route = mailboxEndpoints.find(entry=>entry.method==='GET' && entry.path.test('sales/inbox/message'))!;
  const query = new URLSearchParams({mailboxId:box,messageId:'changed'});
  await assert.rejects(async()=>route.handler({user:reader,query,params:[],request:new Request('https://local.example.test')}),{status:404});
});
