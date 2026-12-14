// Run from repository root with node --import tsx docs/release/evidence/publication/audit-kits.mjs OUTPUT_DIR.
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
const output=process.argv[2];
if(!output) throw new Error('Supply an output directory');
fs.mkdirSync(output,{recursive:true});
Object.assign(process.env, {OVELIO_DEV_PREVIEW:'true', OVELIO_EMBEDDED_DB:'true', APP_ORIGIN:'https://kit-audit.example.test'});
for(const k of ['DATABASE_URL','LISTMONK_URL','MAUTIC_URL','UMAMI_URL']) delete process.env[k];
const src=rel=>import(path.resolve('src/'+rel+'.ts'));
const {isDevPreviewMode}=await src('server/dev-preview');
const {db,usesEmbeddedDatabase}=await src('server/db');
assert(isDevPreviewMode() && usesEmbeddedDatabase());
const {starterKits}=await src('templates/kits');
const {findTemplate}=await src('templates/email/index');
const {validateFlow}=await src('contracts/journeys');
const {kitPlan,applyStarterKit}=await src('server/templates/kits');
const {assertBookingLinksLive}=await src('server/sites/booking-links');
const {emailBlocker}=await src('server/studio/content-safety');
const {kitMessage}=await src('templates/kit-messages');
const {draftPreview}=await src('server/sites/pages');
const actor={id:'00000000-0000-4000-8000-000000000002',role:'marketer',email:'maya@ovelio.test',name:'Maya'};
const activeBooking=true;
const out=path.join(output,'kits.tsv');
const rows=async(query,args=[]) => (await db.query(query,args)).rows;
const one=async(query,args)=> (await rows(query,args))[0];
const counts=()=>one('SELECT '+['marketing_campaigns','landing_pages','forms','designs','design_versions','campaign_assets','journey_flows','journey_enrolments'].map(t=>'(SELECT count(*) FROM '+t+') AS '+t).join(', '));
const keys=['kit','type','trigger','page','thank_you','email_templates','delays_days','steps','analyst_denied','drafts','binding','workflow','assets','replay','enrolled','rollback','status','editorial_followup','exceptions'];
fs.writeFileSync(out,keys.join('\t')+'\n');
const copy=path.join(output,'kit-copy.tsv');
fs.writeFileSync(copy,'kit\ttrigger\tstep\tdelay_days\tpurpose\tsubject\tpreview\tmanual_review\n');
let passed=0;
try {
  assert.equal(new Set(starterKits.map(k=>k.key)).size,50);
  assert.equal(starterKits.length,50);
  if(activeBooking) {
    await db.query("INSERT INTO calendar_booking_types (owner_id,slug,name,duration_minutes,created_at) VALUES ($1,'kit-audit','Kit audit',30,now()-interval '1 year')",[actor.id]);
  }
  for (const [i,kit] of starterKits.entries()) {

    const plan=kitPlan(kit.key);
    const input={campaignName:'Kit '+(i+1)+' '+kit.key,idempotencyKey:'kit-local-audit-'+kit.key};
    const issues=[];
    const row={kit:kit.key,type:kit.type,trigger:kit.trigger.type,page:kit.page,thank_you:kit.thankYou,
      email_templates:kit.emails.map(e=>e.templateKey).join('|'),delays_days:kit.emails.map(e=>e.manual?'manual':e.delayDays).join('|'),steps:plan.steps.length};
    const check=(ok,name)=> {if(!ok) issues.push(name);return ok?'yes':'no'};
    const equal=(actual,expected)=>JSON.stringify(actual)===JSON.stringify(expected);
    try{
      await assert.rejects(applyStarterKit(kit.key,input,{...actor,role:'analyst'}),{status:403});
      row.analyst_denied='yes';
      const before=await counts();
      const failedAt=plan.steps.at(-1).step;
      await assert.rejects(applyStarterKit(kit.key,input,actor,{failAfter:failedAt}),{status:500});
      const run=await one('SELECT status,error FROM starter_kit_runs WHERE idempotency_key=$1',[input.idempotencyKey]);
      row.rollback=check(run.status==='rolled_back'&&run.error.includes('Injected failure after '+failedAt)&&equal(await counts(),before),'rollback mismatch');
      const result=await applyStarterKit(kit.key,input,actor);
      const {created,campaignId}=result;
      const id=step=>created.find(item=>item.step===step)?.id;
      check(!result.replayed&&campaignId===id('campaign')&&equal(created.map(x=>x.step),plan.steps.map(x=>x.step)),'unexpected plan order or replay');
      const campaign=await one('SELECT status,utm_campaign FROM marketing_campaigns WHERE id=$1',[campaignId]);
      const flow=await one('SELECT graph,triggers,campaign_id,status,published_version FROM journey_flows WHERE id=$1',[id('workflow')]);
      const form=id('form')?await one('SELECT settings,status FROM forms WHERE id=$1',[id('form')]):null;
      const pages=await rows('SELECT p.id,p.status,p.template_key,p.slug,d.source FROM landing_pages p JOIN designs d ON p.design_id=d.id WHERE p.id=ANY($1::uuid[])',[[id('page'),id('thank-you')].filter(Boolean)]);
      const page=pages.find(p=>p.id===id('page'));
      const emails=kit.emails.map((_,index)=>id('email-'+(index+1)));
      const designs=await rows('SELECT id,kind,template_key,html,subject FROM designs WHERE id=ANY($1::uuid[])',[emails]);
      row.drafts=check(campaign.status==='draft'&&campaign.utm_campaign&&flow.status==='draft'&&flow.published_version==null&&
        pages.length===Number(Boolean(kit.page))+Number(Boolean(kit.thankYou))&&pages.every(p=>p.status==='draft'&&p.template_key===(p.id===id('page')?kit.page:kit.thankYou))&&
        (!form||form.status==='draft')&&designs.length===kit.emails.length&&designs.every(d=>d.kind==='email'&&d.subject&&d.html.includes('<body')&&
          d.template_key===kit.emails[emails.indexOf(d.id)].templateKey&&findTemplate(d.template_key)?.marketing),'drafts or email render');
      for(const [index,step] of kit.emails.entries()){
        const msg=kitMessage(kit,index);
        const stored=designs.find(d=>d.id===emails[index]);
        check(stored.html.includes('{{unsubscribe_url}}')&&stored.html.includes('{{workspace.address}}'),'footer');
        if(stored.html.includes('https://replace.invalid/'))check(Boolean(emailBlocker(stored.html)),'unblocked sample');
        if(kit.type==='bookings'||(index===0 && kit.type==='event'))check(!/you are invited|save my place|we miss you|win.back|book again/i.test(stored.subject+stored.html),'wrong timing');
        fs.appendFileSync(copy,[kit.key,kit.trigger.type,index+1,step.manual?'manual':step.delayDays,step.purpose,msg.subject,msg.preheader,step.manual||'none'].join('\t')+'\n');
      }
      for (const p of pages) {
        const preview=await draftPreview(p.id);
        check(/<h1[\s>]/.test(preview)&&/noindex/.test(preview),'draft preview');
        if(kit.type==='bookings') {
          check(p.source.includes('data-ovelio-booking=')&&preview.includes('href="/book/'),'booking link not bound');
          await assertBookingLinksLive(p.source,db);
          if(activeBooking)check(preview.includes('href="/book/kit-audit"'),'sample booking slug missing');
        }
      }
      row.binding=check(kit.trigger.type==='form.submitted'?
        form&&form.settings.consent?.enabled&&!form.settings.tags.includes(kit.tag)&&form.settings.thankYouPageId===id('thank-you')&&
        page?.source.includes('data-ovelio-form="'+id('form')+'"')&&flow.triggers[0].filters.formId===id('form'):
        kit.trigger.type==='appointment.completed'?flow.triggers[0].filters.pageId===id('page'):flow.triggers[0].filters.tag===kit.trigger.tag+'-'+campaignId,'form, consent, tag, thank-you or trigger binding');
      const nodes=type=>flow.graph.nodes.filter(node=>node.type===type);
      row.workflow=check(flow.campaign_id===campaignId&&flow.triggers.length===1&&flow.triggers[0].type===kit.trigger.type&&
        !validateFlow(flow.graph,flow.triggers).some(x=>x.level==='error')&&
        flow.triggers[0].filters.kitKey===kit.key&&equal(nodes('send_email').map(n=>n.config.designId),emails.filter((_,n)=>!kit.emails[n].manual))&&
        equal(nodes('wait').map(n=>[n.config.amount,n.config.unit]),kit.emails.filter(e=>e.delayDays).map(e=>[e.delayDays,'days']))&&
        nodes('add_tag').some(n=>n.config.tags.includes(kit.tag)&&n.config.tags.includes('kit-'+campaignId))&&nodes('create_task').length===Number(kit.followUpTask),'workflow graph or delays');
      const assets=await rows('SELECT asset_id,asset_type,meta FROM campaign_assets WHERE campaign_id=$1',[campaignId]);
      const link=assets.find(a=>a.asset_type==='link');
      const url=link&&new URL(link.meta.url);
      row.assets=check(assets.length===created.length-1&&created.filter(c=>!['campaign','link'].includes(c.type)).every(c=>
        assets.some(a=>a.asset_type===(c.type==='thank_you'?'page':c.type)&&a.asset_id===c.id))&&
        (!page? !link : url&&url.pathname==='/s/'+page.slug&&url.searchParams.get('utm_campaign')===campaign.utm_campaign&&
          url.searchParams.get('utm_source')==='ovelio'&&url.searchParams.get('utm_medium')==='email'),'asset mapping or tracked link');
      const after=await counts();
      const replay=await applyStarterKit(kit.key,input,actor);
      row.replay=check(replay.replayed&&result.runId===replay.runId&&campaignId===replay.campaignId&&equal(created.map(i=>i.id),replay.created.map(i=>i.id))&&equal(await counts(),after),'replay changed assets');
      row.enrolled=(await one('SELECT count(*) AS n FROM journey_enrolments WHERE flow_id=$1',[id('workflow')])).n;
      check(Number(row.enrolled)===0,'unexpected enrolment');
      if(kit.type==='bookings')row.editorial_followup='Publish a dedicated booking type. Require completed appointment, elapsed end time and current consent.';
      row.editorial_followup ||= kit.emails.map(e=>e.manual).filter(Boolean).join(' ');
    }catch(error){issues.push(error.message.slice(0,220))}
    row.exceptions=issues.join(' | ')||'none';
    row.status=issues.length?'inspect':'pass';
    if(!issues.length) passed++;
    fs.appendFileSync(out,keys.map(k=>String(row[k]??'').replace(/[\r\n\t]/g,' ')).join('\t')+'\n');
    console.log(i+1,kit.key,row.status,row.exceptions);
  }
}finally{await db.close()}
const expected=starterKits.length;
console.log('Kit local checks',passed,'of',expected);
if(passed!==expected) process.exitCode=1;
