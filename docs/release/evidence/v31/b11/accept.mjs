// B11. Isolated restored test clone plus local-only Mailpit. No public calls.
import fs from 'node:fs';
import path from 'node:path';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { isDeepStrictEqual } from 'node:util';

const report={scope:'Disposable restored Compose project with synthetic recipients and local Mailpit',status:'running',
  simulatedClock:'Only this draft’s pending holdback polls and one-hour decision deadline may be advanced. No click, winner or membership records are fabricated.'};
const file=path.join(path.dirname(new URL(import.meta.url).pathname),'b11-result-'+Date.now()+'.json');
const save=()=>fs.writeFileSync(file,JSON.stringify(report,null,2)+'\n',{mode:0o600});
let stage='initialisation',api,previous,changed,newsPath,launched=false;
const record=(next,data={})=>{stage=next;Object.assign(report,data);console.log(new Date().toISOString().slice(11,19),next);save()};
class Control extends Error {}
function check(ok,label){if(!ok)throw new Control(label)}
async function poll(fn,ready,label,duration=90000){
  const until=Date.now()+duration;
  while(Date.now()<until){
    const current=await fn();
    if(ready(current))return current;
    await delay(1600);
  }
  throw new Control(label+' timeout');
}
const data=async (route,method='GET',body)=>{
  const res=await api.response(route,method,body);
  if(!res.ok){
    const reason=await res.text();
    const category=/not (?:available|ready)|is unavailable/i.test(reason)?' unavailable':
      /unconfirmed/i.test(reason)?' unconfirmed':/suppressed|consent/i.test(reason)?' consent':
      /only|permission|access/i.test(reason)?' access':/audience changed/i.test(reason)?' membership':
      /request key|already|duplicate/i.test(reason)?' conflict':'';
    throw new Control('Console returned HTTP '+res.status+category);
  }
  return res.json();
};
const root=process.cwd();
const prefix='b11-'+randomBytes(6).toString('hex');
const label='Timed '+prefix;
const subject=arm=>label+' '+arm;
const contactIds=new Map();
const addresses=[];
const ownerEvidence='Local Mailpit-only synthetic consent for a disposable test run';
const fixtureAddress='1 Fictional Test Street, Example Town, ZZ0 0ZZ';
const armFor=(id,email)=>createHash('sha256').update(id+':'+email.toLowerCase()).digest('hex')[0]<'8'?'A':'B';
try{
  check(process.env.COMPOSE_PROJECT_NAME==='ov31-restored'&&!process.env.OVELIO_TEST_PSQL,'wrong database context');
  const {testEnv,apiClient}=await import(path.resolve('test/integration/client.ts'));
  const {fixtureSql}=await import(path.resolve('test/integration/database.ts'));
  const env=testEnv(),origin=env.origin;
  check(/^http:\/\/(?:localhost|127\.0\.0\.1):3100$/.test(origin)&&env.mailpit==='http://localhost:8025','loopback only');
  check(process.env.COMPOSE_PROJECT_NAME==='ov31-restored'&&!process.env.OVELIO_TEST_PSQL,'wrong project');
  const nativeFetch=globalThis.fetch;
  globalThis.fetch=(input,init={})=>{
    const url=new URL(input);
    check(!url.username&&!url.password&&[origin,env.mailpit].includes(url.origin),'nonlocal request blocked');
    return nativeFetch(input,{...init,redirect:'manual',signal:AbortSignal.timeout(60000)});
  };
  record('Local authentication and Mailpit guard');
  try{api=await apiClient(env)}catch{throw new Control('Local session unavailable')}
  check(api.user.role==='admin','synthetic admin required');
  const settings=await data('/settings');
  check(settings.sender.smtpHost==='mailpit'&&settings.sender.configured&&settings.sender.provider==='Development inbox','local Mailpit relay not confirmed');
  check(['worker','audience','delivery'].every(k=>settings.health[k].status==='ready'),'worker or engine unavailable');
  record('Verify database and Mailpit');
  check((await fixtureSql("SELECT to_regclass('public.newsletter_holdbacks') IS NOT NULL;",{}))==='t','missing holdback migration');
  const messages=async()=>{
    const res=await fetch(env.mailpit+'/api/v1/messages?limit=250');
    check(res.status===200,'Mailpit unreachable');
    const list=(await res.json()).messages??[];
    return list.filter(m=>m.Subject?.includes(prefix));
  };
  check((await messages()).length===0,'nonempty fixture inbox');
  record('Create distinct MJML designs and a private list',{localRelay:true});
  const designs={};
  for(const arm of ['A','B']){
    const body='<mjml><mj-body><mj-section><mj-column><mj-text>Edition content '+arm+' for this local verification.</mj-text><mj-button href="'+origin+'/s/synthetic-b11">Read local issue</mj-button><mj-text>{{workspace.address}} · <a href="{{unsubscribe_url}}">Unsubscribe</a></mj-text></mj-column></mj-section></mj-body></mjml>';
    const design=await data('/studio/designs','POST',{kind:'email',name:subject(arm),subject:subject(arm),preheader:'Local edition check',source:body});
    check(design.id&&!design.errors.length,'email design compilation');
    designs[arm]=design.id;
  }
  const draft=await data('/studio/newsletters','POST',{name:label,designId:designs.A});
  newsPath='/studio/newsletters/'+draft.id;
  const list=await data('/lists','POST',{name:label,description:'Mailpit-only synthetic test',type:'private',optin:'single'});
  check(Number.isSafeInteger(list.id)&&list.type==='private'&&list.name===label&&list.optin==='single','list creation mismatch');
  const subscribe=async(email)=>{
    check(email.startsWith(prefix+'-')&&email.endsWith('@example.test')&&!contactIds.has(email),'recipient guard');
    const c=await data('/contacts','POST',{email,firstName:'Synthetic',consent:'opted_in',evidence:ownerEvidence});
    check(c.email===email&&!c.suppressed&&Number.isSafeInteger(c.id),'contact mismatch');
    contactIds.set(email,c.id);
    const m=await data('/contacts/'+c.id+'/lists','POST',{listId:list.id,member:true});
    check(m.email===email&&m.mailingListIds?.includes(list.id)&&m.consent==='opted_in'&&!m.suppressed,'list or consent verification');
  };
  const counts={A:0,B:0};
  for(let i=0;addresses.length<8&&i<100;i++){
    const email=prefix+'-'+i+'@example.test',arm=armFor(draft.id,email);
    if(counts[arm]>=4)continue;
    record('Create synthetic opted-in member '+(addresses.length+1));
    await subscribe(email);
    counts[arm]++;
    addresses.push(email);
  }
  check(counts.A===4&&counts.B===4,'balance guard');
  previous=settings.company;
  if(!(previous.postalAddress??'').trim()){
    record('Temporary postal address on isolated clone');
    check(process.argv.includes('--address-fixture'),'empty postal address');
    check(isDeepStrictEqual(previous,(await data('/settings')).company),'concurrent company change');
    changed={...previous,postalAddress:fixtureAddress};
    const updated=await data('/settings','PATCH',{company:changed});
    check(isDeepStrictEqual(updated.company,changed),'temporary postal address verification failed');
  }
  record('Validate opt-ins and timed newsletter review',{initialOptIns:addresses.length,temporaryPostalAddress:Boolean(changed)});
  const saved=await data(newsPath,'PATCH',{version:draft.version,step:'review',subject:subject('A'),subjectB:subject('B'),
    designBId:designs.B,listIds:[list.id],sendMode:'now',samplePercent:50,windowHours:1,publicArchive:false,repeatWeeks:0});
  const review=await data(newsPath+'/review');
  report.review={blocking:review.blocking,warnings:review.warnings,failed:review.checks.filter(c=>c.status==='fail').map(c=>c.id).filter(k=>/^[a-z-]{1,30}$/.test(k))};
  check(review.blocking===0&&!review.sender.simulated,'newsletter review blocked');
  check(review.checks.some(c=>c.id==='audience'&&/^8 eligible/.test(c.detail))&&review.checks.some(c=>c.id==='holdback'&&/^2 per version/.test(c.detail)),'unexpected cohort count');
  const nowList=await poll(async()=> (await data('/lists')).find(l=>l.id===list.id),l=>l?.subscriberCount===8,'private list count',30000);
  check(nowList?.name===label&&nowList.type==='private'&&nowList.subscriberCount===8,'unsafe list count');
  const auth=await data('/settings');
  check(auth.sender.smtpHost==='mailpit'&&auth.sender.configured,'Mailpit relay changed');
  record('Launch sample');
  const input={version:saved.version,idempotencyKey:randomUUID()};
  launched=true;
  const first=await data(newsPath+'/launch','POST',input);
  check(!first.duplicate&&Number.isSafeInteger(first.campaignId)&&first.draft?.status==='sending','sample launch response');
  const again=await data(newsPath+'/launch','POST',input);
  check(again.duplicate&&again.campaignId===first.campaignId,'launch replay did not deduplicate');
  const sql=(statement)=>fixtureSql("SET statement_timeout='8s'; "+statement,{draft:draft.id,owner:api.user.id,sample:first.campaignId,label});
  const match="h.draft_id=:'draft'::uuid AND h.sample_id=:'sample'::int AND n.id=h.draft_id AND n.approved_by=:'owner'::uuid AND n.name=:'label' AND n.sample_percent=50 AND n.window_hours=1";
  const wake=async(state)=>{
    check(['sampling','sending','waiting'].includes(state),'invalid poll condition');
    const condition=match+" AND h.state='"+state+"'";
    const eligible=state==='waiting'
      ?"UPDATE newsletter_holdbacks h SET decide_at=now()-interval '1 second' FROM newsletter_drafts n WHERE "+condition+" AND h.decide_at>now() AND h.remainder_id IS NULL RETURNING h.run_id,h.draft_id"
      :"SELECT h.run_id,h.draft_id FROM newsletter_holdbacks h,newsletter_drafts n WHERE "+condition;
    const count=await sql('WITH target AS ('+eligible+"), due AS (UPDATE jobs j SET run_at=now()-interval '1 second' FROM target t WHERE j.kind='platform' AND j.status='pending' AND j.dedupe_key='platform:studio.newsletter-holdback:'||t.run_id::text AND j.payload->'data'->>'id'=t.draft_id::text AND j.payload->'data'->>'run'=t.run_id::text RETURNING 1) SELECT count(*) FROM due;");
    check(['0','1'].includes(count),'poll scope mismatch');
    report.polls={...report.polls,[state]:Number(count)};
    if(state==='waiting')check(count==='1','decision job not pending');
  };
  const campaign=id=>data('/campaigns/'+id);
  const experiment=()=>data(newsPath+'/experiment');
  const mailBody=async mail=>{
    check(/^[a-z0-9-]{1,100}$/i.test(mail.ID),'invalid Mailpit message id');
    const fetchMail=await fetch(env.mailpit+'/api/v1/message/'+mail.ID);
    check(fetchMail.status===200,'Mailpit body unavailable');
    const {HTML}=await fetchMail.json();
    check(HTML.includes('/subscription/'),'unsubscribe missing');
    return HTML;
  };
  const addressOf=mail=>{
    const email=mail.To?.[0]?.Address;
    check(mail.To?.length===1&&addresses.includes(email),'unexpected recipient');
    return email;
  };
  record('Confirm Listmonk sample and Mailpit delivery',{launchDeduplicated:true});
  const sentSample=await poll(()=>campaign(first.campaignId),c=>c.status==='finished','sample completion');
  check(!sentSample.archive&&sentSample.metrics.sent===4&&sentSample.tags.includes('newsletter-ab'),'sample issue mismatch');
  const sample=await poll(messages,m=>m.length>=4,'sample inbox');
  check(sample.length===4&&new Set(sample.map(addressOf)).size===4,'sample duplication');
  const arms={A:0,B:0};
  let link=null;
  for(const mail of sample){
    const arm=armFor(draft.id,addressOf(mail));
    const html=await mailBody(mail);
    check(mail.Subject===subject(arm)&&html.includes('Edition content '+arm+' for this local verification.'),'arm mismatch');
    arms[arm]++;
    if(arm==='B')link=html.match(/\/link\/[a-f0-9-]{36}\/[a-f0-9-]{36}\/[a-f0-9-]{36}/i)?.[0];
  }
  check(arms.A===2&&arms.B===2&&link,'sample arms or tracker mismatch');
  record('Check one-hour observation window',{sample:arms,sampleSent:4,sampleArchived:false,subjectBodyMatch:true});
  await wake('sampling');
  const waiting=await poll(experiment,r=>r.holdback?.decideAt,'sample reconciliation');
  const h=waiting.holdback;
  const remaining=Date.parse(h.decideAt)-Date.now();
  check(h.sample===4&&h.held===4&&h.released===0&&!h.winner&&!h.remainderId&&remaining>3300000&&remaining<3660000,'holdback state mismatch');
  record('Capture one local B click without following its redirect',{held:h.held,observedWindowSeconds:Math.round(remaining/1000),releasedBeforeDeadline:h.released});
  const click=await fetch(origin+link,{redirect:'manual'});
  const target=URL.parse(click.headers.get('location')??'');
  check(click.status===307&&target?.origin===origin&&target.hash==='#ov-ab-'+draft.id+'-B','tracker target mismatch');
  await poll(()=>campaign(first.campaignId),c=>c.metrics.clicks===1,'click metrics',45000);
  record('Withdraw one held consent and add a late subscriber',{localTrackerStatus:307,redirectFollowed:false});
  const held=addresses.filter(email=>!sample.some(m=>addressOf(m)===email));
  const revoked=held[0];
  const revokedContact=await data('/contacts/'+contactIds.get(revoked)+'/consent','POST',{action:'suppressed',evidence:'Synthetic withdrawal during B11 observation window'});
  check(revokedContact.email===revoked&&(revokedContact.suppressed||revokedContact.consent==='suppressed'),'consent not withdrawn');
  const late=prefix+'-late@example.test';
  await subscribe(late);
  check((await messages()).length===4,'premature release');
  await delay(1700);
  record('Advance only this fixture’s observation deadline and pending poll',{withdrawals:1,lateSubscribers:1});
  await wake('waiting');
  const chosen=await poll(experiment,r=>Boolean(r.holdback?.remainderId),'automatic winner',90000);
  const rem=chosen.holdback;
  check(rem.winner==='B'&&chosen.clicks.A===0&&chosen.clicks.B===1&&rem.released===3&&rem.remainderId!==first.campaignId,'winner choice mismatch');
  record('Verify automatic remainder in Listmonk and Mailpit',{clicks:{A:0,B:1},winner:'B',released:3});
  const winner=await poll(()=>campaign(rem.remainderId),c=>c.status==='finished','remainder completion');
  check(winner.metrics.sent===3&&!winner.archive&&winner.tags.includes('newsletter-winner'),'remainder mismatch');
  const inbox=await poll(messages,m=>m.length>=7,'remainder inbox');
  const received=inbox.map(addressOf);
  const more=inbox.filter(m=>!sample.some(s=>s.ID===m.ID));
  check(inbox.length===7&&new Set(received).size===7&&more.length===3&&!received.includes(revoked)&&!received.includes(late),'duplicate or ineligible deliveries');
  for(const mail of more){
    const html=await mailBody(mail);
    check(mail.Subject===subject('B')&&html.includes('Edition content B for this local verification.'),'remainder subject or body');
  }
  record('Observe worker reconciliation',{mailpitMessages:inbox.length,uniqueRecipients:new Set(received).size,withdrawnExcluded:true,lateExcluded:true,allUnsubscribeLinksPresent:true});
  await wake('sending');
  const sent=await poll(()=>data(newsPath),r=>r.status==='sent','worker completion');
  const replay=await data(newsPath+'/launch','POST',input);
  check(replay.duplicate&&replay.campaignId===first.campaignId,'final replay did not deduplicate');
  const stored=await sql("SELECT count(*) FROM newsletter_holdbacks h,newsletter_drafts n WHERE "+match+" AND h.state='sent' AND h.winner='B' AND h.released=3 AND h.held='{}'::jsonb AND h.variants='{}'::jsonb;");
  check(stored==='1','final storage mismatch');
  await delay(5000);
  check((await messages()).length===7,'duplicate after replay');
  record('Delivery verified',{status:'pass',draft:sent.status,postCompletionDeduplicated:true,temporaryCohortCleared:true});
}catch(error){
  report.status='blocked';report.blockedAt=stage;
  report.reason=error instanceof Control?error.message:'Unexpected test or infrastructure failure';
  process.exitCode=1;
  if(launched&&newsPath){
    try{
      const current=await data(newsPath+'/experiment');
      if(current.holdback?.canStop){
        await data(newsPath+'/stop-remainder','POST');
        report.unreleasedStopped=true;
      }
    }catch{report.cleanupCheck='verify disposable project teardown'}
  }
}finally{
  if(changed){
    try{
      const current=(await data('/settings')).company;
      if(isDeepStrictEqual(current,changed)){
        const reverted=await data('/settings','PATCH',{company:previous});
        check(isDeepStrictEqual(reverted.company,previous),'address restore failed');
      }else check(isDeepStrictEqual(current,previous),'unexpected settings change');
      report.companyRestored=true;
    }catch{report.companyRestored=false;process.exitCode=1;report.status='blocked'}
  }
  save();
  console.log(JSON.stringify(report));
}
