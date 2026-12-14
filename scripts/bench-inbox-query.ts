// C11 isolated SQL + actual handler benchmark. Use disposable, local PostgreSQL
// with DATABASE_URL pointing at an empty database named "inbox", developer preview
// enabled and no engines. This seeds preview users and retains synthetic records.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import Papa from 'papaparse';
import pg from 'pg';
import { db, usesEmbeddedDatabase } from '../src/server/db';
import { devPreviewTeam, isDevPreviewMode } from '../src/server/dev-preview';
import { upsertContact } from '../src/server/directory';
import { inboxEndpoints } from '../src/server/crm/inbox';
import { ingestMessages } from '../src/server/crm/mailboxes';

const url = new URL(process.env.DATABASE_URL ?? 'about:blank');
const socket = url.searchParams.get('host');
if (process.argv[2] !== '--local-fixture' || url.pathname !== '/inbox' || !['localhost','127.0.0.1'].includes(url.hostname) ||
    (socket && !socket.startsWith('/')) || !isDevPreviewMode() || usesEmbeddedDatabase()) {
  throw new Error('Use --local-fixture with developer preview and a disposable local PostgreSQL database named inbox.');
}
// Check the target before hosted-preview initialisation can run migrations.
const client = new pg.Client({connectionString:process.env.DATABASE_URL});
await client.connect();
let postgres: string;
try {
  const check = (await client.query<{ version:string; empty:boolean }>(
    `SELECT current_setting('server_version') AS version,
      NOT EXISTS(SELECT 1 FROM pg_tables WHERE schemaname=current_schema()) AS empty`)).rows[0];
  assert(check.empty,'Use an empty disposable PostgreSQL database.');
  postgres=check.version;
} finally {await client.end();}
const [owner,member] = devPreviewTeam();
const box = randomUUID();
const email = box + '@example.test';
const prefix = box.slice(0,10);
const route = inboxEndpoints.find(endpoint=>endpoint.path.test('sales/inbox/export'))!;
const timings: Record<string,number[]> = {};
const contacts: {id:number; email:string}[] = [];
const rows = 100_000;
const rounds = 10;
let overlapping = 0;
let active = false;
function duration(label:string, start:number) {
  (timings[label] ??= []).push(Math.round(performance.now()-start));
}
async function read(user:typeof member, mode:'visible'|'denied'|'racing') {
  const start = performance.now();
  if(active) overlapping++;
  let result;
  try {
    result = await route.handler({ user, params:[],query:new URLSearchParams({q:prefix}),
      request:new Request('https://local.example.test/api/console/sales/inbox/export') }) as Response;
  } catch(error) {
    if(mode !== 'racing' || (error as {status?:number}).status !== 403) throw error;
    duration('forbidden',start);
    return;
  }
  const body = await result.text();
  const csv = Papa.parse<string[]>(body,{skipEmptyLines:true});
  assert.deepEqual(csv.errors,[]);
  const entries = csv.data.slice(1);
  if(mode === 'visible') {
    assert.equal(entries.length,contacts.length);
    assert(entries.every(row=>row[2]===prefix && row[3].length===200));
    assert.equal(entries.reduce((n,r)=>n+Number(r[6]),0),rows);
  } else {
    assert.equal(entries.length,0);
    assert(!body.includes(prefix));
  }
  duration(mode === 'racing' ? 'racingEmpty' : mode,start);
}
async function importMessages(round:number) {
  active = true;
  try {
    const count = await ingestMessages(box,email,contacts.map((contact,index)=>({
      from:contact.email, to:[email], subject:'Import',snippet:'Imported content',at:new Date().toISOString(),
      providerId:round+'-'+index,threadId:'',
    })));
    assert.equal(count,contacts.length);
  } finally {active=false;}
}

try {
  await db.query("INSERT INTO crm_mailboxes(id,user_id,provider,email,refresh_token_enc) VALUES ($1,$2,'google',$3,'synthetic')",
    [box,owner.id,email]);
  for(let i=0;i<100;i++) {
    const {contact} = await upsertContact({email:prefix+'-'+i+'@example.test',firstName:'Sample',source:'benchmark'});
    contacts.push(contact);
  }
  await db.query(`INSERT INTO activities(mailbox_id,contact_id,type,subject,body,direction,occurred_at)
    SELECT $1,ids[1+i%cardinality(ids)],'email',$2,repeat('payload ',50),'inbound',now()-i*interval '1 minute'
    FROM generate_series(1,$3::integer) i,(SELECT $4::bigint[] AS ids) source`,
    [box,prefix,rows,contacts.map(person=>person.id)]);
  await db.query('ANALYZE activities');
  const start = performance.now();
  for(let i=0;i<rounds;i++) {
    await db.query('INSERT INTO crm_mailbox_members(mailbox_id,user_id) VALUES ($1,$2)',[box,member.id]);
    await Promise.all([importMessages(i),read(owner,'visible'),read(member,'visible')]);
    const racing = [read(member,'racing'),read(member,'racing')];
    await db.query('DELETE FROM crm_mailbox_members WHERE mailbox_id=$1 AND user_id=$2',[box,member.id]);
    await Promise.all(racing);
    await read(member,'denied');
  }
  assert.equal(overlapping,rounds*2);
  assert.equal((timings.racingEmpty?.length ?? 0)+(timings.forbidden?.length ?? 0),rounds*2);
  const latencyMs = Object.fromEntries(Object.entries(timings).map(([label,values])=>{
    values.sort((a,b)=>a-b);
    return [label,{n:values.length,p50:values[Math.ceil(values.length*.5)-1],p95:values[Math.ceil(values.length*.95)-1],max:values.at(-1)}];
  }));
  console.log(JSON.stringify({measuredAt:new Date().toISOString(),postgres,rows,contacts:contacts.length,rounds,imported:rounds*contacts.length,overlapping,
    elapsedMs:Math.round(performance.now()-start),latencyMs},null,2));
  assert.ok(latencyMs.visible.p95 <= 3000, 'Authorised inbox p95 above 3 s.');
  assert.ok(latencyMs.denied.p95 <= 1000, 'Revoked inbox p95 above 1 s.');
} finally {await db.close();}
