import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { randomUUID } from 'node:crypto';
import { db } from '../../src/server/db';
import { createClient } from '../../src/server/agency';
import { mediaBoard, mediaChange, publishPost, syncAds } from '../../src/server/agency/media';

delete process.env.DATABASE_URL;
delete process.env.OWNVERO_CRM_DEV_PREVIEW;
delete process.env.VERCEL;
process.env.OWNVERO_CRM_EMBEDDED_DB = 'true';
const owner = randomUUID(), other = randomUUID();
let client: string;
before(async () => {
  await db.query(`INSERT INTO users(id,email,name,role,password_hash) VALUES
    ($1,'one@example.test','One','admin','locked'),($2,'two@example.test','Two','admin','locked')`, [owner, other]);
  client = (await createClient(owner,{ name: 'Alpha', currency: 'GBP', stage: 'Active' })).id;
  process.env.OWNVERO_CRM_AGENCY_META = JSON.stringify({[client]: {
    page:'100', pageToken:'test-page-token-for-fixture', account:'200', adsToken:'test-ads-token-for-fixture',
  }});
});
after(() => db.close());

const draft = () => mediaChange(owner, client, { action: 'draft', message: 'New edition', requestId: randomUUID(),
  when: new Date(Date.now()+120000).toISOString() });
async function approved() {
  const {id} = await draft();
  await mediaChange(owner,client,{action:'approve',id});
  await db.query("UPDATE agency_posts SET publish_at=now()-interval '1 second' WHERE id=$1",[id]);
  return id;
}
test('F11-01 authorisation, scheduling, cancellation and replay', async () => {
  const {id} = await draft();
  await assert.rejects(mediaChange(other,client,{action:'approve',id}),/Client/);
  await assert.rejects(mediaBoard(other,client),/Client/);
  const calls: string[] = [];
  const post = async (path: string) => { calls.push(path); return {id:'100_123'}; };
  await publishPost({id},post);
  await mediaChange(owner,client,{action:'approve',id});
  await publishPost({id},post);
  await mediaChange(owner,client,{action:'cancel',id});
  await publishPost({id},post);
  assert.deepEqual(calls,[]);
  const due = await approved();
  await Promise.all([publishPost({id:due},post), publishPost({id:due},post)]);
  assert.deepEqual(calls,['100/feed']);
  const board = await mediaBoard(owner,client);
  assert.equal(board.posts.find(p=>p.id===due)?.receipt,'100_123');
  assert.ok(!JSON.stringify(board).includes('token-for-fixture'));
});
test('F11-02 hold unknown responses and do not restore a schedule after demotion or suspension', async () => {
  let count = 0;
  const send = async () => { count++; throw new Error('timeout'); };
  const first = await approved();
  await publishPost({id:first},send);
  await publishPost({id:first},send);
  assert.equal((await mediaBoard(owner,client)).posts.find(p=>p.id===first)?.status,'held');
  const second = await approved();
  for (const stage of ['Paused','Active']) await db.query('UPDATE agency_clients SET stage=$1 WHERE id=$2',[stage,client]);
  await publishPost({id:second},send);
  const third = await approved();
  for (const role of ['marketer','admin']) await db.query('UPDATE users SET role=$1 WHERE id=$2',[role,owner]);
  await publishPost({id:third},send);
  assert.equal(count,1);
});
test('F17-01 spend is read-only, account and currency checked, cross-client requests denied',async () => {
  const response = async (path: string) => path.includes('insights') ? {data:[{
    account_id:'200',account_currency:'GBP',spend:'31.19',clicks:'30',impressions:'300',date_start:'2026-11-01',date_stop:'2026-11-30',
  }]} : {id:'act_200',currency:'GBP',spend_cap:'100000'};
  await assert.rejects(syncAds(other,client,response),/Client/);
  await assert.rejects(syncAds(owner,client,async () => ({id:'act_900',currency:'GBP',spend_cap:'100000'})));
  await syncAds(owner,client,response);
  const board = await mediaBoard(owner,client);
  assert.equal(board.report?.spend,'31.19');
  assert.equal(board.report?.clicks,'30');
  assert.equal(board.report?.spend_cap,'100000');
});

test('F11-03 suspension, demotion and credential reset between reservation and delivery prevent transmission even after reinstatement', async t => {
  let calls = 0;
  const send = async () => { calls++; return {id:'100_999'}; };
  const connect = db.connect;
  const changes = [
    async () => {
      for (const stage of ['Paused','Active']) await db.query('UPDATE agency_clients SET stage=$1 WHERE id=$2',[stage,client]);
    },
    async () => {
      for (const role of ['marketer','admin']) await db.query('UPDATE users SET role=$1 WHERE id=$2',[role,owner]);
    },
    async () => { await db.query("UPDATE users SET password_hash='credential-reset' WHERE id=$1",[owner]); },
  ];
  for (const change of changes) {
    const id = await approved();
    let checkouts = 0;
    const intercept = t.mock.method(db, 'connect', async () => {
      if (++checkouts === 2) await change();
      return connect();
    });
    await publishPost({id},send);
    intercept.mock.restore();
    assert.ok(checkouts >= 2);
    await publishPost({id},send);
    assert.equal(calls, 0);
    assert.equal((await mediaBoard(owner,client)).posts.find(p => p.id === id)?.status, 'cancelled');
  }
});

test('F11-04 an ambiguous delivery remains held after suspension and reactivation', async () => {
  const id = await approved();
  let calls = 0;
  const send = async () => { calls++; throw new Error('Lost receipt'); };
  await publishPost({id},send);
  for (const stage of ['Paused','Active']) await db.query('UPDATE agency_clients SET stage=$1 WHERE id=$2',[stage,client]);
  await publishPost({id},send);
  assert.equal(calls, 1);
  assert.equal((await mediaBoard(owner,client)).posts.find(p => p.id === id)?.status, 'held');
});
