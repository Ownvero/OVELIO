// F02. A new, local embedded preview only. Run from the project root.
import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { signInForAudit, scanConsole } from '../../../../../scripts/preview-audit.ts';

const [base, out] = process.argv.slice(2);
assert.match(base, /^http:\/\/127\.0\.0\.1:[0-9]+$/);
await mkdir(out);
const browser = await chromium.launch();
const context = await browser.newContext({ baseURL:base, viewport:{width:1440,height:900}, reducedMotion:'reduce' });
const result = { scope:'Synthetic local preview. HTTP client operations and rendered portfolio views.', states:[], refusals:[], layouts:[], errors:[] };
const day = delta => new Date(Date.now() + delta * 86400000).toISOString().slice(0,10);
try {
  await signInForAudit(context,base);
  result.health = await (await context.request.get('/api/health')).json();
  const call = async (route='',data,status=200) => {
    const r = await context.request.fetch('/api/console/agency'+route,{
      method: data ? 'POST' : 'GET', headers:{origin:base}, data, maxRedirects:0,
    });
    const body = await r.json();
    assert.equal(r.status(),status,JSON.stringify(body).slice(0,200));
    return body;
  };
  const portfolio=await call();
  assert.equal(portfolio.clients.length,0);
  const owner=portfolio.workload[0].id;
  const {id}=await call('',{name:'Harbour Studio',stage:'Lead',currency:'GBP'});
  const read=()=>call('/'+id);
  let revision=1;
  const update=async op=>{
    const r=await call('/'+id,{revision,op});
    assert.equal(r.revision,++revision);
    return r.item;
  };
  const deny=async (name,op,version=revision)=>{
    await call('/'+id,{revision:version,op},409);
    assert.equal((await read()).client.revision,revision);
    result.refusals.push(name);
  };
  const profile=stage=>({kind:'profile',stage,hourly:60,objective:'Launch the spring collection',renewal:day(55),health:'Healthy'});
  const verifyStage=async stage=>{
    assert.equal((await read()).client.stage,stage);
    result.states.push(stage);
  };
  const stage=async value=>{await update(profile(value));await verifyStage(value)};
  await verifyStage('Lead');
  await stage('Onboarding');
  await deny('Stale profile',profile('Active'),1);
  await stage('Active');
  const member=(await read()).colleagues[0].id;
  await update({kind:'member',user:member,access:'contractor',hourly:42});
  await call('/capacity',{user:member,minutes:90});
  const task={kind:'task',project:'Spring launch',title:'Review campaign copy',due:day(1),assignee:owner,type:'Milestone',estimate:90};
  const first=await update(task);
  const second=await update({...task,title:'Prepare launch sequence',after:first,type:'Campaign',assignee:member,estimate:120});
  await deny('Open dependency',{kind:'done',task:second});
  await deny('Archive with unfinished work',profile('Archived'));
  await update({kind:'time',task:first,minutes:35});
  await update({kind:'cost',category:'advertising',note:'Campaign placement',amount:120});
  await update({kind:'cost',category:'expense',note:'Print proofs',amount:15});
  assert.equal((await read()).client.finances.profit,-170);
  await stage('Paused');
  await deny('Paused time entry',{kind:'time',task:first,minutes:15});
  await stage('Active');
  const load=(await call()).workload.find(p=>p.id===member);
  assert.equal(load.planned-load.capacity,30);
  result.plannedOverCapacityMinutes=30;
  result.netProfitGBP=-170;
  for(const [name,stage] of [['Linden Workshops','Onboarding'],['Orchard House','Active'],['Willow Books','Lead']]){
    await call('',{name,stage,currency:'GBP'});
  }
  const page=await context.newPage();
  page.on('pageerror',e=>result.errors.push(e.name));
  page.on('response',r=>{if(r.status()>=400 && r.url().startsWith(base+'/api/console/'))result.errors.push(r.status())});
  await page.goto('/my-work');
  const mode=page.getByRole('combobox',{name:'Operating mode'});
  await mode.selectOption('agency');
  await page.waitForURL(base+'/agency');
  await page.getByRole('link',{name:'Harbour Studio'}).waitFor();
  await page.reload();
  await page.getByRole('link',{name:'Harbour Studio'}).waitFor();
  assert.equal(await mode.inputValue(),'agency');
  for(const [view,ready] of [['Clients','Harbour Studio'],['Capacity','30 min over capacity'],['Financials','Services · GBP']]){
    await page.setViewportSize({width:1440,height:900});
    if(view!=='Clients') await page.getByText(view,{exact:true}).first().click();
    await page.getByText(ready,{exact:true}).first().waitFor();
    for (const [width,height] of [[1440,900],[820,1100],[390,844]]){
      await page.setViewportSize({width,height});
      await page.evaluate(async()=>{await document.fonts.ready;await new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done)))});
      const overflow=await page.evaluate(()=>Math.max(0,document.documentElement.scrollWidth-innerWidth,
        ...Array.from(document.querySelectorAll('main,.astryx-layout-content'),e=>e.scrollWidth-e.clientWidth)));
      result.layouts.push({view,width,overflow,axe:await scanConsole(page)});
      await page.screenshot({path:resolve(out,view+'-'+width+'.png')});
    }
  }
  await update({kind:'done',task:first});
  await update({kind:'done',task:second});
  await stage('Offboarding');
  await stage('Archived');
  await deny('Archived mutation',profile('Active'));
  const history=await read();
  assert.equal(history.members.length,0);
  assert.equal(history.client.open,0);
  assert.equal(history.client.finances.profit,-170);
  result.archive={members:0,openTasks:0,financialHistory:true};
  assert.deepEqual(result.errors,[]);
  result.operations='pass';
  if(result.layouts.some(l=>l.overflow>1||l.axe.length))process.exitCode=2;
} finally {
  await writeFile(resolve(out,'result.json'),JSON.stringify(result,null,2)+'\n');
  await browser.close();
}
