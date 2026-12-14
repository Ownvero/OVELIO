// Run from repository root with node --import tsx ./audit-library.mjs OUTPUT_DIR.
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import assert from 'node:assert/strict';
const output=process.argv[2];
if(!output)throw new Error('Supply an output directory');
fs.mkdirSync(output,{recursive:true});
Object.assign(process.env,{OVELIO_DEV_PREVIEW:'true',OVELIO_EMBEDDED_DB:'true'});
for(const k of ['DATABASE_URL','LISTMONK_URL','MAUTIC_URL','UMAMI_URL'])delete process.env[k];
const src=rel=>import(path.resolve('src/'+rel+'.ts'));
const {isDevPreviewMode}=await src('server/dev-preview');
assert(isDevPreviewMode());
const {load}=createRequire(path.resolve('package.json'))('cheerio');
const {allTemplates}=await src('templates/email/index');
const {allPageTemplates,pageSections}=await src('templates/pages/index');
const {defaultBrand,applyBrand}=await src('server/studio/brand');
const {compileMjml}=await src('server/studio/compile');
const {validatePageTemplate}=await src('server/sites/templates');
const {sanitizePageHtml,sanitizePageCss}=await src('server/sites/sanitize');
const {imageIssues,linkIssues}=await src('server/sites/checks');
const {sitesModule}=await src('server/sites/module');
const {findPagePlaceholders,findPlaceholders}=await src('templates/placeholders');
const {mergeTags,renderMergeTags,unknownMergeTags}=await src('contracts/merge-tags');
const brand={...await defaultBrand(),name:'Example Studio',website:'https://audit.example.test'};
const values={...Object.fromEntries(mergeTags.map(t=>[t.tag,t.example])),'workspace.name':brand.name,'workspace.website':brand.website,unsubscribe_url:brand.website+'/unsubscribe',current_year:'2026'};
const prior=fs.readFileSync(path.resolve('docs/release/evidence/continuation/catalogue.tsv'),'utf8').trim().split(/\r?\n/).slice(1);
const byKey=new Map();
for (const entry of prior) {
  const [n,kind,key,w,original,actual,text,graphics,broken]=entry.split('\t');
  const composite=kind+'/'+key;
  if(!byKey.has(composite)) byKey.set(composite,new Map());
  const widths=byKey.get(composite);
  assert(!widths.has(w));
  widths.set(w,{n:+n,original:+original,actual:+actual,text:+text,graphics:+graphics,broken:+broken});
}
const hash=text=>createHash('sha256').update(text).digest('hex');
const trim=text=>String(text??'').replace(/\s+/g,' ').trim();
const distinct=list=>[...new Set(list)].join(' | ');
const write=(name,keys,rows)=>{
  const lines=[keys,...rows.map(r=>keys.map(k=>trim(r[k])))];
  fs.writeFileSync(path.join(output,name),lines.map(line=>line.join('\t')).join('\n')+'\n');
};

// A deliberately narrow visual proxy. Compare only same-element hexadecimal
// text and solid background colours on inline links with a pixel font size.
const property=(style,key)=>new RegExp('(?:^|;)\\s*'+key+'\\s*:\\s*([^;]+)','i').exec(style)?.[1].trim();
const luminance=colour=>{
  if(!/^#[0-9a-f]{6}$/i.test(colour??''))return undefined;
  const rgb=colour.slice(1).match(/../g).map(part=>parseInt(part,16)/255);
  const linear=rgb.map(c=>c<=.04045?c/12.92:((c+.055)/1.055)**2.4);
  return .2126*linear[0]+.7152*linear[1]+.0722*linear[2];
};
const checkContrast=(style)=>{
  const fg=property(style,'color'),bg=property(style,'background(?:-color)?'),size=property(style,'font-size'),weight=property(style,'font-weight');
  const f=luminance(fg),b=luminance(bg);
  if(f===undefined||b===undefined||!/^\d+(?:\.\d+)?px$/.test(size??''))return;
  const large=parseFloat(size)>=24 || (parseFloat(size)>=18.67&&(weight==='bold'||parseInt(weight)>=700));
  const ratio=(Math.max(f,b)+.05)/(Math.min(f,b)+.05);
  return {ratio,target:large?3:4.5,fg,bg,size};
};

const counts={email:313,page:252,section:152};
const rows=[],followups=[],copy=[],usedKeys=new Set(),sameContent=new Map(),sameRender=new Map();
const fixture='00000000-0000-4000-8000-000000000000';
const tags=html=>(html.match(/<[a-z][a-z0-9-]*/gi)??[]).length;
const previewPage=async template=>{
  const entry=sitesModule.endpoints.find(e=>e.method==='GET'&&e.path.test('sites/templates/'+template.key+'/preview'));
  if(!entry)throw new Error('No page preview route');
  return (await entry.handler({params:[template.key]})).text();
};
for(const [kind,items] of Object.entries({email:allTemplates,page:allPageTemplates,section:pageSections})){
  assert.equal(items.length,counts[kind]);
  for(const item of items){
    const key=item.key??item.id;
    const composite=kind+'/'+key;
    assert(!usedKeys.has(composite));
    usedKeys.add(composite);
    const issues=[],flags=[];
    const row={kind,key,name:item.name,category:item.category,industry:item.industry,use_case:item.useCase,source_sha256:hash(JSON.stringify(item))};
    rows.push(row);
    const check=(ok,problem)=>{if(!ok)issues.push(problem)};
    const mark=(flag,detail)=>{flags.push(flag);followups.push({kind,key,flag,detail})};
    const widths=byKey.get(composite);
    row.historical_widths=[390,768,1440].filter(w=>{
      const a=widths?.get(String(w));
      return a&&a.actual<=w&&!a.broken&&(a.text>0||a.graphics>0);
    }).join('|');
    if(row.historical_widths!=='390|768|1440')mark('prior-width-exception',row.historical_widths);
    row.historical_overflows=[390,768,1440].filter(w=>widths?.get(String(w))?.original>w).join('|');
    try {
      let html,markup,subject='',preheader='',placeholders;
      if(kind==='email'){
        const source=applyBrand(item.mjml,brand);
        const head={title:applyBrand(item.subject,brand),preheader:applyBrand(item.preheader,brand)};
        const combined=[source,head.title,head.preheader].join('\n');
        check(!/\[\[brand\./.test(combined),'unresolved branding');
        check(!unknownMergeTags(combined).length,'unknown merge tags');
        check(!/<script|javascript:|\son[a-z]+\s*=/i.test(source),'active source');
        const first=await compileMjml(source,head);
        check(!first.errors.length&&!!first.html,'MJML compiler');
        const second=await compileMjml(source,head);
        check(!second.errors.length&&first.html===second.html,'non-repeatable MJML');
        row.marketing=item.marketing===false?'no':'yes';
        if(item.marketing!==false){
          check(/href="\{\{\s*unsubscribe_url\s*\}\}"/.test(first.html),'unsubscribe href absent');
          check(/\{\{\s*workspace\.address\s*\}\}/.test(first.html),'postal token absent');
        }
        subject=renderMergeTags(head.title,values,{html:false});
        preheader=renderMergeTags(head.preheader,values,{html:false});
        check(subject.trim()&&!/[\r\n]/.test(subject),'blank or multiline subject');
        row.subject_chars=subject.length;
        row.preheader_chars=preheader.length;
        if(subject.length>70)mark('long-subject',subject);
        if(!preheader.trim())mark('empty-preheader','Add preview text');
        else if(preheader.length>120)mark('long-preheader',preheader);
        placeholders=findPlaceholders(source);
        html=markup=renderMergeTags(first.html,values);
        check(!/\{\{|\[\[brand\./.test([html,subject,preheader].join(' ')),'unresolved sample');
        check(html.includes('@media'),'responsive CSS absent');
      }else{
        const bound=item.html.replaceAll('data-ovelio-form=""','data-ovelio-form="'+fixture+'"');
        const safe=sanitizePageHtml(bound);
        const css=sanitizePageCss(item.css);
        check(!/<script|javascript:|\son[a-z]+\s*=/i.test(bound+item.css),'active source');
        check(tags(safe)===tags(bound),'sanitiser removed tags');
        check(safe===sanitizePageHtml(bound)&&css===sanitizePageCss(item.css),'non-repeatable sanitisation');
        check(/@media/.test(css),'responsive CSS absent');
        row.forms=(item.html.match(/data-ovelio-form=""/g)??[]).length;
        check(Boolean(item.hasForm)===Boolean(row.forms),'form slot mismatch');
        placeholders=findPagePlaceholders(item.html);
        markup=safe;
        if(kind==='page'){
          issues.push(...validatePageTemplate(item));
          if(item.hasForm)check(item.form?.settings?.consent?.enabled&&item.form.settings.consent.text?.length>20,'consent wording');
          html=await previewPage(item);
          check(html.includes('noindex')&&html.includes('<body>')&&html.includes('<h1'),'page preview');
          check(html===await previewPage(item),'non-repeatable page preview');
        }else {
          html='<!doctype html><style>'+css+'</style><body>'+safe+'</body>';
          check(tags(safe)>0&&!!item.name&&!!item.category,'invalid section metadata');
          check((safe.match(/<h1[\s>]/g)??[]).length===Number(Boolean(item.hero)),'section heading');
        }
        const links=linkIssues(markup);
        check(!links.unsafe.length&&!links.broken.length,'unsafe or empty button');
        row.blank_links=links.quiet.length;
        row.absent_fragments=links.anchors.length;
        if(links.quiet.length)mark('empty-link',distinct(links.quiet));
        if(links.anchors.length)mark(kind==='section'?'needs-host-anchor':'missing-page-anchor',distinct(links.anchors));
        const countdowns=[...markup.matchAll(/data-ovelio-countdown="([^"]+)"/g)].map(m=>m[1]);
        if(countdowns.length)mark('sample-countdown',distinct(countdowns));
      }
      row.render_sha256=hash(html);
      const duplicate=sameRender.get(kind+row.render_sha256);
      if(duplicate)mark('identical-render',duplicate);
      else sameRender.set(kind+row.render_sha256,key);
      row.required=placeholders.filter(p=>p.kind==='required').length;
      row.optional=placeholders.length-row.required;
      row.required_fields=distinct(placeholders.filter(p=>p.kind==='required').map(p=>p.hint||p.excerpt.slice(0,40))).slice(0,240);
      const $=load(markup);
      $('style,script,title,noscript').remove();
      const text=trim($('body').text());
      row.text_chars=text.length;
      row.headings=$('h1,h2,h3,h4,h5,h6').length;
      row.graphics=$('img,svg').length;
      row.links=$('a').length;
      row.bookings=$('a[data-ovelio-booking]').length;
      row.headline=kind==='email'?subject:trim($('h1,h2,h3').first().text()).slice(0,120);
      check(text||row.graphics||row.forms,'empty content');
      check(!/\b(?:undefined|NaN)\b|\[object Object\]/.test(text),'unresolved content');
      if(/\blorem ipsum\b|\btodo\b|\btbd\b|\byour (?:business|company) name\b/i.test(text))mark('sample-copy','Check placeholder language');
      const names=new Set(),duplicates=[];
      $('[id]').each((_,e)=>{const id=$(e).attr('id');if(names.has(id))duplicates.push(id);names.add(id)});
      if(duplicates.length)mark('duplicate-id',distinct(duplicates));
      const missingLabel=$('svg:not([aria-hidden]):not([aria-label])').length;
      check(!missingLabel,'unlabelled illustration');
      const image=imageIssues(markup);
      check(!image.emptySources,'image source missing');
      if(image.missing.length)mark('image-description',String(image.missing.length));
      row.decorative=image.decorative.length;
      check(!$('img:not([alt])').length,'missing alt attribute');
      check(!$('img[src^="http"],img[src^="//"]').length,'external image');
      const generic=[],untitled=[],bad=[],homepage=[],skips=[],lowContrast=[],missingButtons=[],homeLabel=[],ratios=[];
      let level=0;
      $('h1,h2,h3,h4,h5,h6').each((_,e)=>{const next=Number(e.tagName[1]);if(level&&next>level+1)skips.push('h'+level+' to h'+next);level=next});
      if(skips.length)mark('heading-order',distinct(skips));
      $('a').each((_,e)=>{
        const a=$(e);
        const href=trim(a.attr('href'));
        const label=trim(a.attr('aria-label'))||trim(a.text())||trim(a.find('img').attr('alt'))||trim(a.attr('title'));
        if(!label)untitled.push(href);
        if(kind==='page'&&a.hasClass('ovp-btn')&&href.startsWith('#')&&href.length>1&&href!=='#ovelio-next-step'&&!names.has(href.slice(1)))missingButtons.push(label+' → '+href);
        if(kind==='page'&&href==='#top'&&/^(?:back to (?:the )?|go to (?:the )?)?home(?: page)?$/i.test(label))homeLabel.push(label);
        const colour=checkContrast(a.attr('style')??'');
        if(colour){
          ratios.push(colour.ratio);
          if(colour.ratio<colour.target)lowContrast.push(label+' '+colour.fg+' on '+colour.bg+' at '+colour.size+' ('+colour.ratio.toFixed(2)+':1)');
        }
        if(/^(?:click here|here|more|read more|learn more|view)[\s→.›!]*$/i.test(label))generic.push(label);
        if(a.attr('data-ovelio-booking')!==undefined)return;
        if(kind==='email'){
          const url=URL.parse(href);
          if(!url||!['http:','https:','mailto:','tel:'].includes(url.protocol)||url.username||url.password)bad.push(label);
          else if(url.origin===brand.website&&url.pathname==='/'&&!url.search&&!url.hash)homepage.push(label);
        }
      });
      row.colour_pairs=ratios.length;
      if(ratios.length)row.min_ratio=Math.min(...ratios).toFixed(2);
      if(lowContrast.length)mark('contrast-review',distinct(lowContrast));
      if(kind==='page')row.missing_button_targets=missingButtons.length;
      if(missingButtons.length)mark('missing-button-anchor',distinct(missingButtons));
      if(homeLabel.length)mark('home-label-targets-top',distinct(homeLabel));
      check(!bad.length,'invalid email link');
      if(untitled.length)mark('unnamed-link',distinct(untitled));
      if(generic.length)mark('generic-label',distinct(generic));
      if(kind==='email'){
        row.homepage_links=homepage.length;
        row.homepage_labels=distinct(homepage);
        const actions=homepage.filter(label=>!/^(?:our )?(?:visit (?:our )?)?(?:website|home)$/i.test(label));
        row.homepage_actions=actions.length;
        if(new Set(actions).size>1)mark('same-homepage',distinct(actions));
      }
      const copyHash=hash(text);
      if(text.length>40){
        const same=sameContent.get(kind+copyHash);
        if(same)mark('identical-text',same);
        else sameContent.set(kind+copyHash,key);
      }
      $('[data-ov-placeholder],.ov-ph-required,.ov-ph-optional,svg').remove();
      const unmarked=trim($('body').text());
      const claims=[...unmarked.matchAll(/(?:[£$€]\s?\d+|\b\d{1,3}(?:\.\d+)?\s?%|★|\b\d+(?:\.\d)?\s?\/\s?5\b|\b\d{1,3}(?:,\d{3})+\b)/g)].map(m=>m[0]);
      if(claims.length)mark('claim-review',distinct(claims));
      copy.push({kind,key,subject,preheader,text});
    }catch(error){issues.push(error.message.slice(0,200))}
    row.checks=issues.length?'inspect':'pass';
    row.exceptions=distinct(issues);
    row.followups=distinct(flags);
    if(issues.length)mark('technical-review',row.exceptions);
    if(rows.length%50===0) console.log(rows.length,composite);
  }
}
assert.equal(rows.length,717);
assert.equal(byKey.size,717);
const keys=['kind','key','checks','exceptions','followups','name','category','industry','use_case','headline','subject_chars','preheader_chars','marketing','forms','bookings','text_chars','headings','graphics','decorative','links','homepage_links','homepage_actions','homepage_labels','blank_links','absent_fragments','missing_button_targets','colour_pairs','min_ratio','required','optional','required_fields','historical_widths','historical_overflows','source_sha256','render_sha256'];
write('library.tsv',keys,rows);
write('followups.tsv',['kind','key','flag','detail'],followups);
write('working-copy.tsv',['kind','key','subject','preheader','text'],copy);

// Each description compares the kit purpose, actual selected recipe copy and trigger.
// Editorial review notes apply to generated defaults, before customer customisation.
const notes={
  'lead-generation':[
    'The first message offers a guide. Add the promised enquiry acknowledgement, timing and a real download link.',
    'Match the answers and booking destination to the enquiry.'
  ],
  bookings:[
    'The promotion runs after a booking. Separate prospect outreach from the appointment acknowledgement.',
    'The win-back message follows two days after booking. Use appointment-specific language and confirm attendance before follow-up.'
  ],
  'product-launch':[
    'The general welcome should explicitly confirm waitlist status.',
    'Confirm launch availability before sending a day 14 announcement.'
  ],
  event:[
    'An invitation follows registration. Replace the invitation and sign-up action with confirmation and joining details.',
    'A five-day delay from registration may miss the event. Anchor the reminder to the event and supply a calendar link.',
    'A day 8 thank-you assumes attendance. Check the event end and attendance before sending.'
  ],
  'newsletter-growth':[
    'Align the first-week welcome with newsletter content and delivery frequency.',
    'Set each article link to the intended issue and destination.'
  ],
  retention:[
    'A win-back subject follows a customer tag after 14 days. Check actual purchase age and change the opening for recent buyers.',
    'Confirm the advertised company change and link its details.',
    'Confirm eligibility, offer terms and redemption destination.'
  ],
  'service-promotion':[
    'The subject announces an update instead of answering the enquiry. Add the service, next step and response timing.',
    'Check whether a seasonal shopping offer fits the service and recipient.'
  ],
  reactivation:[
    'The thank-you message replaces the promised win-back greeting. Adapt the subject and opening for a lapsed customer.',
    'Confirm that the subscriber offer applies to lapsed customers.'
  ]
};
const {starterKits}=await src('templates/kits');
const kitReview=[];
for(const kit of starterKits){
  let days=0;
  for(const [i,step] of kit.emails.entries()){
    const row=rows.find(r=>r.kind==='email'&&r.key===step.templateKey);
    const sample=copy.find(r=>r.kind==='email'&&r.key===step.templateKey);
    assert(row&&sample,'Missing '+step.templateKey);
    days+=step.delayDays;
    kitReview.push({kit:kit.key,trigger:kit.trigger.type,step:i+1,day:days,purpose:step.purpose,template:step.templateKey,
      subject:sample.subject,preview:sample.preheader,review:notes[kit.type][i]});
  }
}
write('kit-copy.tsv',['kit','trigger','step','day','purpose','template','subject','preview','review'],kitReview);
console.log('Template-to-purpose comparisons',kitReview.length);

console.log('Templates',rows.length,'technical exceptions',rows.filter(r=>r.checks!=='pass').length);
console.log('Historical manifest',prior.length,'rows',rows.filter(r=>r.historical_widths==='390|768|1440').length,'matched');
if(rows.some(r=>r.checks!=='pass'))process.exitCode=1;
