// From repository root run check.sh. The two executions have separate processes,
// synthetic operators and memory-only databases. The only application input
// transferred to the destination is the portable JSON returned by /export.
import { createHash, randomUUID } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { execFileSync } from 'node:child_process';
import assert from 'node:assert/strict';

const [phase, out] = process.argv.slice(2);
assert(['source','destination'].includes(phase));
assert.equal(process.env.DATABASE_URL, undefined);
Object.assign(process.env,{OVELIO_DEV_PREVIEW:'true', OVELIO_EMBEDDED_DB:'true',APP_ORIGIN:'https://'+phase+'.example.test'});
const nativeFetch=globalThis.fetch;
globalThis.fetch=(url,...args)=>{
  if (!String(url).startsWith('file:')) throw new Error('External fetch prohibited');
  return nativeFetch(url,...args);
};
const stamp=Date.now();
const apiPath='settings/workspaces/snapshots';
const git=(...args)=>execFileSync('git',args,{encoding:'utf8'}).trim();
const record={phase,revision:git('rev-parse','HEAD'),srcTree:git('rev-parse','HEAD:src'),migrationTree:git('rev-parse','HEAD:migrations'),
  node:process.version,database:'PGlite, in memory',checks:[]};
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const pass=detail=>record.checks.push(detail);
const {db,usesEmbeddedDatabase}=await import(resolve('src/server/db.ts'));
const {workspaceAdminEndpoints}=await import(resolve('src/server/workspace-admin.ts'));
const {isDevPreviewMode}=await import(resolve('src/server/dev-preview.ts'));
assert(isDevPreviewMode() && usesEmbeddedDatabase());
const admin={id:randomUUID(),role:'admin',email:phase+'-owner@example.test',name:'Synthetic '+phase+' admin'};
const staff={id:randomUUID(),role:'marketer',email:phase+'-editor@example.test',name:'Synthetic '+phase+' editor'};
const rows=async(text,params=[])=>(await db.query(text,params)).rows;
const one=async(...args)=>(await rows(...args))[0];
const count=async(...args)=>(await rows(...args)).length;
async function request(suffix='',body,user=admin) {
  const path=apiPath+suffix;
  const method=body?'POST':'GET';
  const item=workspaceAdminEndpoints.find(entry=>entry.path.test(path)&&entry.method===method);
  assert(item && item.role==='admin');
  return item.handler({user,params:[],query:new URLSearchParams(),request:new Request(process.env.APP_ORIGIN+'/api/console/'+path,
    {method,body:body?JSON.stringify(body):undefined})});
}
const categories=['pipeline','form','page','funnel','flow','email','overview'];
const snapshotFile=resolve(out,'portable.json');
async function exportFromSource() {
  const {options}=await request();
  const marker='SourceCanary';
  const label=marker+'-confidential';
  const email=marker+'@example.test';
  const pipeline=(await one('UPDATE pipelines SET name=$1 WHERE is_default RETURNING id',[label])).id;
  await rows('UPDATE pipeline_stages SET name=$1 WHERE pipeline_id=$2 AND position=0',[email,pipeline]);
  const form=(await one('INSERT INTO forms(name,fields,settings) VALUES($1,$2,$3) RETURNING id',[label,
    JSON.stringify([{key:'sourcecanary_email',type:'email',mapsTo:'email',required:true,label,defaultValue:email},
      {key:'sourcecanary_choice',type:'select',label,required:false,options:[label,email],mapsTo:'custom:sourcecanary'}]),
    JSON.stringify({tags:[label],redirectUrl:'https://source.example.test/private',notifyUserId:admin.id})])).id;
  await rows("INSERT INTO form_submissions(form_id,field_values,status) VALUES($1,$2,'accepted')",[form,JSON.stringify({email,label})]);
  const selected={pipeline,form,overview:true};
  for (const [kind,table] of Object.entries({page:'landing_pages',funnel:'funnels',flow:'journey_flows',email:'designs'})){
    selected[kind]=options[kind][0].id;
    await rows('UPDATE '+table+' SET name=$1 WHERE id=$2',[label,selected[kind]]);
  }
  await rows('UPDATE designs SET subject=$1,html=$2 WHERE id=$3',[email,label,selected.email]);
  await rows('UPDATE journey_flows SET graph=$1 WHERE id=$2',[JSON.stringify({nodes:[{type:'webhook',config:{secret:label}}],edges:[]}),selected.flow]);
  await rows("INSERT INTO user_preferences(user_id,key,value) VALUES($1,'overview',$2)",[admin.id,JSON.stringify({order:['leads','website','kpis'],hidden:['tasks']})]);
  await assert.rejects(request('/export',selected,staff),/administrator/);
  pass('Non-admin export denied');
  const snapshot=await request('/export',selected);
  assert.equal(snapshot.version,2);
  assert.deepEqual(Object.keys(snapshot.assets).sort(),[...categories].sort());
  assert.equal(snapshot.assets.funnel.length,3);
  assert.equal(snapshot.assets.form[1].mapsTo,'none');
  const bytes=JSON.stringify(snapshot,null,2)+'\n';
  assert(!/sourcecanary|example\.test|@|https?:|[0-9a-f]{8}-[0-9a-f]{4}-|secret|password|webhook|defaultValue|notifyUserId|contact_id/i.test(bytes));
  pass('All seven categories exported without seeded private labels, custom aliases, default values, answers, user IDs, URLs, workflow secrets or local UUIDs');
  assert.equal(await count('SELECT id FROM workspace_snapshot_runs'),0);
  pass('Source has no deployment receipts after export');
  writeFileSync(snapshotFile,bytes,{mode:0o600});
  record.snapshotSha256=sha(bytes);
  record.bytes=Buffer.byteLength(bytes);
}
try {
  record.migrations=(await one('SELECT count(*)::int AS n FROM schema_migrations')).n;
  for(const user of [admin,staff]) await rows("INSERT INTO users(id,name,email,role,password_hash) VALUES ($1,$2,$3,$4,'no-login')",[user.id,user.name,user.email,user.role]);
  record.operatorHash=sha(admin.id);
  if(phase==='source') await exportFromSource();
  else await (await import('./import.mjs')).exercise({snapshotFile,record,sha,pass,admin,staff,rows,one,count,request,categories});
  record.elapsedMs=Date.now()-stamp;
  record.ok=true;
  writeFileSync(resolve(out,phase+'.json'),JSON.stringify(record,null,2)+'\n');
  console.log(JSON.stringify(record));
} finally {
  await db.close();
}
