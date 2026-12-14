import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

export async function exercise({snapshotFile,record,sha,pass,admin,staff,rows,one,count,request,categories}) {
  const bytes=readFileSync(snapshotFile,'utf8');
  record.snapshotSha256=sha(bytes);
  const snapshot=JSON.parse(bytes);
  assert.equal(snapshot.version,2);
  assert(!/sourcecanary|example\.test|@|https?:|[0-9a-f]{8}-[0-9a-f]{4}-|secret|password|webhook|defaultValue|notifyUserId|contact_id/i.test(bytes));
  const volumes=()=>one(`SELECT (SELECT count(*) FROM users) AS users, (SELECT count(*) FROM deals) AS deals,
    (SELECT count(*) FROM form_submissions) AS answers, (SELECT count(*) FROM messages) AS messages`);
  const baseline=await volumes();
  const baselinePipeline=await one('SELECT * FROM pipelines WHERE is_default');
  const baselineFunnels=await rows('SELECT * FROM funnels ORDER BY id');
  const receiptCount=()=>count('SELECT id FROM workspace_snapshot_runs');
  assert.equal(await receiptCount(),0);
  assert(!JSON.stringify([baselinePipeline,baselineFunnels,await request()]).toLowerCase().includes('sourcecanary'));
  pass('Fresh destination contains no prior receipt or source markers in its asset catalogue');
  const plan={snapshot,select:categories,apply:false};
  await assert.rejects(request('/deploy',plan,staff),/administrator/);
  const polluted=structuredClone(snapshot);
  polluted.assets.form[0].defaultValue='SourceCanary@example.test';
  for (const candidate of [polluted,{...snapshot,contacts:[{email:'SourceCanary@example.test'}]},
      {...snapshot,assets:{...snapshot.assets,flow:'https://source.example.test/private'}}]) {
    await assert.rejects(request('/deploy',{...plan,snapshot:candidate}),{name:'ZodError'});
  }
  pass('Rejected non-admin import and three modified payloads carrying private data or a remote URL');
  const stale=await request('/deploy',plan);
  assert.equal(stale.status,'ready');
  const previous={order:['pipeline','leads'],hidden:['email']};
  const layout=async()=>(await one("SELECT value FROM user_preferences WHERE user_id=$1 AND key='overview'",[admin.id])).value;
  await rows("INSERT INTO user_preferences(user_id,key,value) VALUES($1,'overview',$2)",[admin.id,JSON.stringify(previous)]);
  await assert.rejects(request('/deploy',{...plan,apply:true,fingerprint:stale.fingerprint}),{status:409,message:/Review/});
  assert.equal(await receiptCount(),0);
  assert.deepEqual(await layout(),previous);
  pass('A change to the destination layout invalidates the preview with no receipt or layout overwrite');
  const preview=await request('/deploy',plan);
  const apply={...plan,apply:true,fingerprint:preview.fingerprint};
  const receipt=await request('/deploy',apply);
  assert.equal(receipt.status,'created');
  const replay=await request('/deploy',apply);
  assert.equal(replay.status,'unchanged');
  assert.equal(replay.id,receipt.id);
  assert.equal(await receiptCount(),1);
  const manifest=async id=>(await one('SELECT manifest FROM workspace_snapshot_runs WHERE id=$1',[id])).manifest;
  const all=await manifest(receipt.id);
  record.manifestCounts=Object.fromEntries([...categories,'design'].map(kind=>[kind,all.filter(entry=>entry.kind===kind).length]));
  assert.deepEqual(record.manifestCounts,{pipeline:1,form:1,page:4,funnel:1,flow:1,email:1,overview:1,design:4});
  assert.deepEqual(await layout(),snapshot.assets.overview);
  assert.equal(all.find(i=>i.kind==='overview').id,admin.id);
  const tables={pipeline:'pipelines',form:'forms',page:'landing_pages',funnel:'funnels',design:'designs',flow:'journey_flows',email:'designs'};
  const local=entry=>one('SELECT * FROM '+tables[entry.kind]+' WHERE id=$1',[entry.id]);
  for(const entry of all.filter(i=>i.kind!=='overview')) {
    const row=await local(entry);
    assert(!/sourcecanary|source\.example\.test/i.test(JSON.stringify(row)));
    if(entry.kind==='pipeline'){
      assert.equal(row.archived_at,null);
      assert.equal(await count('SELECT id FROM pipeline_stages WHERE pipeline_id=$1',[row.id]),snapshot.assets.pipeline.stages.length);
    }else if(entry.kind!=='design')assert.equal(row.status,'draft');
    if(entry.kind==='email')assert(row.html.length>200);
  }
  const incoming=await local(all.find(i=>i.kind==='form'));
  assert.equal(incoming.fields[1].mapsTo,'none');
  const pages=await rows(`SELECT p.id,p.status,p.template_key,d.source FROM funnels f JOIN funnel_steps s ON s.funnel_id=f.id
    JOIN landing_pages p ON p.id=s.page_id JOIN designs d ON d.id=p.design_id WHERE f.id=$1 ORDER BY s.position`,[all.find(i=>i.kind==='funnel').id]);
  assert.deepEqual(pages.map(p=>p.template_key),snapshot.assets.funnel);
  assert.equal(new Set(pages.map(p=>p.id)).size,3);
  assert(pages.some(p=>p.source.includes(incoming.id)));
  assert.deepEqual(await volumes(),baseline);
  pass('Installed all seven categories, 14 manifest entries, local form binding, ordered funnel, drafts and local layout. Duplicate apply returned the same receipt');
  await assert.rejects(request('/rollback',{id:receipt.id},staff),/administrator/);
  assert.equal((await request('/rollback',{id:receipt.id})).rolledBack,true);
  for(const entry of all.filter(i=>i.kind!=='overview')) {
    const row=await local(entry);
    if(entry.kind==='pipeline')assert(row.archived_at);
    else assert.equal(row.status,'archived');
  }
  assert.deepEqual(await layout(),previous);
  assert.deepEqual(await one('SELECT * FROM pipelines WHERE is_default'),baselinePipeline);
  for(const f of baselineFunnels)assert.deepEqual(await one('SELECT * FROM funnels WHERE id=$1',[f.id]),f);
  await assert.rejects(request('/rollback',{id:receipt.id}),{status:404});
  await assert.rejects(request('/deploy',apply),{status:409,message:/Review/});
  pass('Non-admin rollback denied. Admin rollback archived 13 copies, restored layout, preserved original pipeline and funnels, invalidated replay');
  const partial={...plan,select:['pipeline','form']};
  const selected=await request('/deploy',partial);
  const install={...partial,apply:true,fingerprint:selected.fingerprint};
  const second=await request('/deploy',install);
  const subset=await manifest(second.id);
  assert.deepEqual(subset.map(i=>i.kind).sort(),['form','pipeline']);
  const form=subset.find(i=>i.kind==='form');
  await rows("UPDATE forms SET name='Local edit' WHERE id=$1",[form.id]);
  await assert.rejects(request('/rollback',{id:second.id}),{status:409,message:/changed/});
  await assert.rejects(request('/deploy',install),{status:409,message:/changed/});
  assert.equal((await local(form)).name,'Local edit');
  assert.equal((await local(subset.find(i=>i.kind==='pipeline'))).archived_at,null);
  const {history}=await request();
  assert.equal(history.length,2);
  assert(history.find(r=>r.id===receipt.id).rolledBack);
  assert.equal(history.find(r=>r.id===second.id).rolledBack,null);
  assert.deepEqual(await volumes(),baseline);
  pass('Selective two-asset install. Edited copy blocked rollback and replay with 409. Both copies remained. History distinguishes rolled-back and active receipts');
  pass('User, deal, submission and message counts unchanged');
}
