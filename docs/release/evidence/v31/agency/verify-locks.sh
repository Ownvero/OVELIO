#!/bin/sh
# Run from the repository root on an isolated Linux test host with PostgreSQL
# 17 tools in PATH. Use an unprivileged account. No real provider is used.
set -eu
umask 077
unset PGSERVICE PGSERVICEFILE PGHOST PGHOSTADDR PGPORT PGDATABASE PGUSER PGOPTIONS PGPASSWORD OVELIO_DEV_PREVIEW OVELIO_PREVIEW_DB VERCEL OVELIO_AGENCY_META
socket=$(mktemp -d /tmp/ov-agency-race.XXXXXXXX)
echo "Disposable cluster retained at $socket" >&2
initdb -D "$socket/data" --locale=C --encoding=UTF8 --auth-local=trust --auth-host=reject > "$socket/init"
pg_ctl -D "$socket/data" -o "-k $socket -c listen_addresses=''" -l "$socket/log" -w start
trap 'pg_ctl -D "$socket/data" -m fast -w stop' EXIT
createdb -h "$socket" agency_race
export DATABASE_URL="postgresql://$(id -un)@localhost/agency_race?host=$socket"
export OVELIO_ADMIN_EMAIL=owner@example.test
export OVELIO_ADMIN_PASSWORD="$(openssl rand -hex 24)"
export CONTACT_HMAC_KEY="$(openssl rand -hex 32)"
node --import tsx scripts/migrate.ts > "$socket/migrate"
node --import tsx --input-type=module <<'NODE'
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {db} from './src/server/db.ts';
import {createClient,changeClient,clientBoard} from './src/server/agency/index.ts';
import {mediaChange,mediaBoard,publishPost} from './src/server/agency/media.ts';
try {
  const {rows:[{id:owner}]} = await db.query("SELECT id FROM users WHERE email='owner@example.test'");
  const {rows:[{id:team}]} = await db.query("INSERT INTO users (name,email,role,password_hash) VALUES ('team','team@example.test','marketer','disabled') RETURNING id");
  const {id:client}=await createClient(owner,{name:'Synthetic',currency:'GBP',stage:'Active'});
  const grant={kind:'member',user:team,access:'contractor',hourly:40};
  const task={kind:'task',project:'Launch',title:'Test',due:'2027-06-01',estimate:10,assignee:team};
  await changeClient(owner,client,{revision:1,op:grant});
  await changeClient(owner,client,{revision:2,op:task});
  await db.query("UPDATE users SET role='analyst' WHERE id=$1",[team]);
  await db.query("UPDATE users SET role='marketer' WHERE id=$1",[team]);
  await assert.rejects(changeClient(owner,client,{revision:3,op:grant}),{status:409});
  assert.equal((await clientBoard(owner,client)).tasks[0].assignee,owner);
  process.env.OVELIO_AGENCY_META=JSON.stringify({[client]:{page:'100',pageToken:'single-use-synthetic-fixture'}});
  globalThis.fetch=async()=>{throw new Error('No remote IO');};
  const {id}=await mediaChange(owner,client,{action:'draft',requestId:randomUUID(),message:'Synthetic',when:new Date(Date.now()+100000).toISOString()});
  await mediaChange(owner,client,{action:'approve',id});
  await db.query("UPDATE agency_posts SET publish_at=now()-interval '1 second' WHERE id=$1",[id]);
  let attempts=0;
  await publishPost({id},async()=>{
    attempts++;
    for (const [table,key] of [['users',owner],['agency_clients',client],['agency_posts',id]]) {
      await assert.rejects(db.query('SELECT id FROM '+table+' WHERE id=$1 FOR UPDATE NOWAIT',[key]), {code:'55P03'});
    }
    assert.equal((await db.query('SELECT status FROM agency_posts WHERE id=$1',[id])).rows[0].status,'held');
    return {id:'100_123'};
  });
  assert.equal(attempts,1);
  assert.equal((await mediaBoard(owner,client)).posts[0].status,'published');
  await db.query("UPDATE agency_clients SET stage='Paused' WHERE id=$1",[client]);
  assert.equal((await db.query('SELECT status FROM agency_posts WHERE id=$1',[id])).rows[0].status,'published');
  console.log({...(await db.query('SELECT version(),(SELECT count(*)::int FROM schema_migrations) AS migrations')).rows[0],attempts,receipt:'published',locksVerified:3,returnedToOwner:true,rejectedStaleGrant:true});
} finally {await db.close()}
NODE
