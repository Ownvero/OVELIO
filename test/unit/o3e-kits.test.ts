// Ownvero CRM 3.0 workstream E: starter campaign kits. A kit's plan names real catalogue templates, applying it creates
// exactly the planned drafts (nothing published or sent), a failure part-way removes them all, a retried request is
// answered from the first run and analysts cannot apply kits.
import assert from 'node:assert/strict';
import { after, test } from 'node:test';

process.env.OWNVERO_CRM_DEV_PREVIEW = 'true';
delete process.env.DATABASE_URL;

const { db } = await import('../../src/server/db');
const { starterKits, kitTypes } = await import('../../src/templates/kits');
const { findTemplate } = await import('../../src/templates/email');
const { catalogTemplate } = await import('../../src/server/sites/templates');
const { validateFlow } = await import('../../src/contracts/journeys');
const kits = await import('../../src/server/templates/kits');
const { campaignEndpoints } = await import('../../src/server/journeys/campaign-routes');

after(async () => { await db.close(); });

const MAYA = { id: '00000000-0000-4000-8000-000000000002', role: 'marketer' as const, email: 'maya@ownvero-crm.test', name: 'Maya' };
const ANALYST = { ...MAYA, role: 'analyst' as const };

async function counts() {
  const one = async (sql: string) => Number((await db.query<{ n: string }>(sql)).rows[0].n);
  return {
    campaigns: await one('SELECT count(*) AS n FROM marketing_campaigns'),
    pages: await one('SELECT count(*) AS n FROM landing_pages'),
    forms: await one('SELECT count(*) AS n FROM forms'),
    designs: await one(`SELECT count(*) AS n FROM designs`),
    flows: await one('SELECT count(*) AS n FROM journey_flows'),
  };
}

test('O3E-11 the starter kit catalogue: 50 kits, every kit type, real templates and a valid workflow', () => {
  assert.equal(starterKits.length, 50);
  assert.equal(new Set(starterKits.map(kit => kit.key)).size, 50);
  for (const type of kitTypes) assert.ok(starterKits.some(kit => kit.type === type.key), `no ${type.key} kit`);
  assert.equal(new Set(starterKits.map(kit => kit.industry)).size, 10);
  for (const kit of starterKits) {
    for (const email of kit.emails) assert.ok(findTemplate(email.templateKey)?.marketing, `${kit.key}: ${email.templateKey} is not a marketing template`);
    if (kit.page) {
      const page = catalogTemplate(kit.page);
      assert.ok(page, `${kit.key}: page ${kit.page} is missing`);
      if (kit.trigger.type === 'form.submitted') assert.ok(page.hasForm && page.form?.settings.consent?.enabled, `${kit.key}: the page needs a consented form`);
    }
    if (kit.thankYou) assert.ok(catalogTemplate(kit.thankYou), `${kit.key}: thank-you ${kit.thankYou} is missing`);
    const graph = kits.kitGraph(kit, kit.emails.map((email, index) => ({ id: `00000000-0000-4000-8000-00000000000${index}`, name: email.purpose, delayDays: email.delayDays })));
    const triggers = kits.kitTriggers(kit, { id: '00000000-0000-4000-8000-0000000000aa', name: 'Form' });
    assert.deepEqual(validateFlow(graph, triggers).filter(issue => issue.level === 'error'), [], kit.key);
    const plan = kits.kitPlan(kit.key);
    assert.equal(plan.steps.filter(step => step.type === 'design').length, kit.emails.length);
  }
});

test('O3E-12 applying a kit creates exactly the planned drafts, connected, and nothing is published', async () => {
  const kit = starterKits.find(item => item.key === 'professional-services-lead-generation')!;
  const plan = kits.kitPlan(kit.key);
  const before = await counts();
  const result = await kits.applyStarterKit(kit.key, { campaignName: 'O3E-12 enquiries', idempotencyKey: 'o3e-12-apply-0001', names: { page: 'O3E-12 enquiry page' } }, MAYA);
  const after = await counts();
  assert.deepEqual(result.created.map(item => item.step), plan.steps.map(step => step.step), 'one draft per planned step, in order');
  assert.deepEqual({ campaigns: after.campaigns - before.campaigns, pages: after.pages - before.pages, forms: after.forms - before.forms, designs: after.designs - before.designs, flows: after.flows - before.flows },
    { campaigns: 1, pages: 2, forms: 1, designs: 2 + 2, flows: 1 }, 'a landing page and a thank-you page each carry a design, plus two emails');
  const id = (step: string) => result.created.find(item => item.step === step)!.id;
  const campaign = (await db.query<{ status: string; utm_campaign: string }>('SELECT status, utm_campaign FROM marketing_campaigns WHERE id = $1', [result.campaignId])).rows[0];
  assert.equal(campaign.status, 'draft');
  assert.ok(campaign.utm_campaign.length > 0);
  const pages = (await db.query<{ id: string; status: string; name: string }>('SELECT id, status, name FROM landing_pages WHERE id = ANY($1::uuid[])', [[id('page'), id('thank-you')]])).rows;
  assert.ok(pages.every(page => page.status === 'draft'));
  assert.ok(pages.some(page => page.name === 'O3E-12 enquiry page'), 'an edited name from the plan is used');
  const form = (await db.query<{ status: string; settings: Record<string, unknown> }>('SELECT status, settings FROM forms WHERE id = $1', [id('form')])).rows[0];
  assert.equal(form.status, 'draft');
  assert.equal((form.settings.consent as { enabled: boolean }).enabled, true);
  assert.ok(!(form.settings.tags as string[]).includes(kit.tag));
  assert.equal(form.settings.thankYouPageId, id('thank-you'));
  const pageHtml = (await db.query<{ source: string }>('SELECT d.source FROM landing_pages p JOIN designs d ON d.id = p.design_id WHERE p.id = $1', [id('page')])).rows[0].source;
  assert.match(pageHtml, new RegExp(`data-ownvero-crm-form="${id('form')}"`), 'the page is bound to the kit form');
  const flow = (await db.query<{ status: string; triggers: { type: string; filters: { formId?: string } }[]; graph: { nodes: { type: string; config: Record<string, unknown> }[] }; campaign_id: string }>(
    'SELECT status, triggers, graph, campaign_id FROM journey_flows WHERE id = $1', [id('workflow')])).rows[0];
  assert.notEqual(flow.status, 'published');
  assert.equal(flow.campaign_id, result.campaignId);
  assert.equal(flow.triggers[0].filters.formId, id('form'));
  assert.deepEqual(flow.graph.nodes.find(node => node.type === 'add_tag')?.config.tags, [kit.tag, `kit-${result.campaignId}`]);
  assert.deepEqual(flow.graph.nodes.filter(node => node.type === 'send_email').map(node => node.config.designId), [id('email-1'), id('email-2')]);
  assert.ok(flow.graph.nodes.some(node => node.type === 'create_task'), 'the CRM follow-up task');
  const assets = (await db.query<{ asset_type: string; meta: { url?: string } | null }>('SELECT asset_type, meta FROM campaign_assets WHERE campaign_id = $1', [result.campaignId])).rows;
  assert.deepEqual([...new Set(assets.map(asset => asset.asset_type))].sort(), ['design', 'flow', 'form', 'link', 'page']);
  assert.match(assets.find(asset => asset.asset_type === 'link')!.meta!.url!, new RegExp(`utm_campaign=${campaign.utm_campaign}`));
  const sent = (await db.query<{ n: string }>(`SELECT count(*) AS n FROM journey_enrolments WHERE flow_id = $1`, [id('workflow')])).rows[0];
  assert.equal(Number(sent.n), 0, 'nobody is enrolled or emailed');
});

test('O3E-13 a failure part-way removes every draft the attempt made, and the same key can try again', async () => {
  const before = await counts();
  await assert.rejects(
    kits.applyStarterKit('retail-event', { campaignName: 'O3E-13 event', idempotencyKey: 'o3e-13-apply-0001' }, MAYA, { failAfter: 'email-2' }),
    (error: { status: number; message: string }) => error.status === 500 && /Nothing was kept/.test(error.message),
  );
  assert.deepEqual(await counts(), before, 'campaign, pages, form, designs and workflow are all gone');
  const run = (await db.query<{ status: string; error: string }>(`SELECT status, error FROM starter_kit_runs WHERE idempotency_key = 'o3e-13-apply-0001'`)).rows[0];
  assert.equal(run.status, 'rolled_back');
  assert.match(run.error, /Injected failure after email-2/);
  const retried = await kits.applyStarterKit('retail-event', { campaignName: 'O3E-13 event', idempotencyKey: 'o3e-13-apply-0001' }, MAYA);
  assert.equal(retried.replayed, false);
  assert.ok(retried.created.length > 0);
});

test('O3E-14 a retried request returns the first result without creating anything new; skipped steps are honoured', async () => {
  const input = { campaignName: 'O3E-14 retention', idempotencyKey: 'o3e-14-apply-0001', skip: ['email-2'] };
  const first = await kits.applyStarterKit('retail-retention', input, MAYA);
  assert.ok(!first.created.some(item => item.step === 'email-2'));
  assert.equal(first.created.filter(item => item.type === 'design').length, 2);
  const flow = (await db.query<{ graph: { nodes: { type: string; config: Record<string, unknown> }[] } }>('SELECT graph FROM journey_flows WHERE id = $1', [first.created.find(item => item.step === 'workflow')!.id])).rows[0];
  const waits = flow.graph.nodes.filter(node => node.type === 'wait').map(node => node.config.amount);
  assert.deepEqual(waits, [14, 42], 'a skipped email’s delay carries over to the next send');
  const before = await counts();
  const again = await kits.applyStarterKit('retail-retention', input, MAYA);
  assert.equal(again.replayed, true);
  assert.equal(again.campaignId, first.campaignId);
  assert.deepEqual(await counts(), before);
  await assert.rejects(kits.applyStarterKit('retail-event', input, MAYA), (error: { status: number }) => error.status === 409, 'a key belongs to one kit');
  await assert.rejects(kits.applyStarterKit('retail-retention', { ...input, idempotencyKey: 'o3e-14-apply-0002', skip: ['campaign'] }, MAYA), (error: { status: number }) => error.status === 400);
});

test('O3E-15 analysts can read kits and plans but cannot apply them', async () => {
  const before = await counts();
  await assert.rejects(kits.applyStarterKit('retail-retention', { campaignName: 'O3E-15', idempotencyKey: 'o3e-15-apply-0001' }, ANALYST), (error: { status: number }) => error.status === 403);
  assert.deepEqual(await counts(), before);
  const apply = campaignEndpoints.find(entry => entry.method === 'POST' && entry.path.test('journeys/campaign-kits/starter/retail-retention/apply'));
  assert.equal(apply?.role, 'marketer');
  const read = campaignEndpoints.find(entry => entry.method === 'GET' && entry.path.test('journeys/campaign-kits/starter/retail-retention'));
  assert.equal(read?.role, 'analyst');
  assert.equal(kits.listStarterKits().length, 50);
});

test('D12-31 all 50 kit plans separate prospecting, event schedules, announcements and consented follow-up', async () => {
  const { kitMessage } = await import('../../src/templates/kit-messages');
  let messages = 0;
  for (const kit of starterKits) {
    const first = kitMessage(kit, 0);
    const trigger = kits.kitTriggers(kit, { id: 'form-id', name: 'Signup' }, 'campaign-one', 'booking-page')[0];
    assert.equal(trigger.filters.kitKey, kit.key);
    if (kit.type === 'event') {
      assert.match(first.subject, /registration/);
      assert.doesNotMatch(first.mjml, /invited|Save my place/);
      assert.deepEqual(kit.emails.map(item => Boolean(item.manual)), [false, true, true]);
    }
    if (kit.type === 'product-launch') {
      assert.match(first.subject, /waitlist/);
      assert.ok(kit.emails[1].manual);
    }
    if (kit.type === 'bookings') {
      assert.equal(trigger.type, 'appointment.completed');
      assert.equal(trigger.filters.pageId, 'booking-page');
      assert.doesNotMatch(kitMessage(kit, 1).mjml, /miss you|while since|come back|win.back/i);
    }
    if (trigger.type === 'contact.tagged') assert.notEqual(trigger.filters.tag, kits.kitTriggers(kit, undefined, 'campaign-two')[0].filters.tag);
    kit.emails.forEach((_, index) => {
      const msg = kitMessage(kit, index);
      assert.match(msg.mjml, /\{\{unsubscribe_url\}\}/);
      assert.match(msg.mjml, /\{\{workspace.address\}\}/);
      messages++;
    });
  }
  assert.equal(messages, 113);
});

test('D12-31 an event workflow requires publication review and enrols only with accepted consent from this form', async () => {
  const flows = await import('../../src/server/journeys/flows');
  const engine = await import('../../src/server/journeys/engine');
  const { updateForm } = await import('../../src/server/sites/forms');
  const { submitForm } = await import('../../src/server/sites/public');
  const { saveDesign } = await import('../../src/server/studio/designs');
  const { listEvents } = await import('../../src/server/events');
  const { upsertContact } = await import('../../src/server/directory');
  const installed = await kits.applyStarterKit('retail-event', { campaignName: 'D12-31 event', idempotencyKey: 'd12-31-event' }, MAYA);
  const id = (step: string) => installed.created.find(item => item.step === step)!.id;
  const flowId = id('workflow');
  assert.deepEqual((await flows.getFlow(flowId)).graph.nodes.filter(n => n.type === 'send_email').map(n => n.config.designId), [id('email-1')]);
  await assert.rejects(flows.publishFlow(flowId, MAYA.id), /opt-in/);
  await updateForm(id('form'), { status: 'published' }, MAYA);
  await assert.rejects(flows.publishFlow(flowId, MAYA.id), /Review and save/);
  await saveDesign(id('email-1'), { version: 1, source: '<mjml><mj-body><mj-section><mj-column><mj-text>Thanks for registering. {{workspace.address}} <a href="{{unsubscribe_url}}">Unsubscribe</a></mj-text></mj-column></mj-section></mj-body></mjml>' }, MAYA.id);
  await flows.publishFlow(flowId, MAYA.id);
  const email = 'kit-consent@example.test';
  const { contact } = await upsertContact({ email, source: 'test', consent: 'opted_in', evidence: 'General test fixture' });
  const contactId = contact.id;
  assert.equal((await engine.enrol({ flowId, contactId, triggerType: 'manual' })).id, null);
  const meta = { ip: '203.0.113.9', cookieVisitorId: null, referer: null };
  for (const consent of [false, true]) {
    const outcome = await submitForm(id('form'), { email, first_name: 'Kit', _consent: consent ? 'yes' : '' }, meta);
    assert.equal(outcome.status, 200, JSON.stringify(outcome.result));
    const event = (await listEvents({ contactId, types: ['form.submitted'], limit: 1 }))[0];
    assert.equal(event.properties.consent, consent);
    const request = { flowId, contactId, triggerType: 'form.submitted', event };
    if (!consent) {
      const forged = { ...event, properties: { ...event.properties, consent: true } };
      assert.equal((await engine.enrol({ ...request, event: forged })).id, null);
    }
    assert.equal(Boolean((await engine.enrol(request)).id), consent);
  }
});

test('D12-31 booking kits pin the published type and require a completed, elapsed appointment for this contact', async () => {
  const { publishFlow } = await import('../../src/server/journeys/flows');
  const { enrol } = await import('../../src/server/journeys/engine');
  const { upsertContact } = await import('../../src/server/directory');
  const { emitEvent } = await import('../../src/server/events');
  const typeId = (await db.query<{ id: string }>("INSERT INTO calendar_booking_types (owner_id,slug,name,duration_minutes) VALUES ($1,'held-test','Held test',30) RETURNING id", [MAYA.id])).rows[0].id;
  const installed = await kits.applyStarterKit('property-bookings', { campaignName: 'Held appointment', idempotencyKey: 'd12-31-booking' }, MAYA);
  const id = (step: string) => installed.created.find(item => item.step === step)!.id;
  const flowId = id('workflow');
  await assert.rejects(publishFlow(flowId, MAYA.id), /booking page/);
  const html = `<a data-ownvero-crm-booking="${typeId}">Book</a>`;
  await db.query("UPDATE landing_pages SET status='published',published_html=$2 WHERE id=$1", [id('page'), html]);
  await reviewKitEmails(installed);
  assert.equal((await publishFlow(flowId, MAYA.id)).triggers[0].filters.bookingTypeId, typeId);
  const { contact } = await upsertContact({ email: 'held@example.test', source: 'test', consent: 'opted_in', evidence: 'Synthetic consent' });
  const appointment = (await db.query<{ id: string }>(`INSERT INTO calendar_appointments
    (booking_type_id, request_id, contact_id, title, host_id, guest_name, guest_email, time_zone, starts_at, ends_at, blocked_until, origin)
    VALUES ($1,gen_random_uuid(),$2,'Visit',$3,'Guest',$4,'UTC',now()-interval '2 hours',now()-interval '1 hour',now(),'test') RETURNING id`,
  [typeId, contact.id, MAYA.id, contact.email])).rows[0].id;
  const event = await emitEvent({ type: 'appointment.completed', contactId: contact.id, entityType: 'appointment', entityId: appointment });
  assert.ok(event);
  const request = { flowId, contactId: contact.id, triggerType: 'appointment.completed', event };
  assert.equal((await enrol(request)).id, null);
  await db.query("UPDATE calendar_appointments SET status='completed' WHERE id=$1", [appointment]);
  await db.query("UPDATE landing_pages SET published_html='' WHERE id=$1", [id('page')]);
  assert.equal((await enrol(request)).id, null);
  await db.query("UPDATE landing_pages SET published_html=$2 WHERE id=$1", [id('page'), html]);
  assert.ok((await enrol(request)).id);
});

async function reviewKitEmails(result: Awaited<ReturnType<typeof kits.applyStarterKit>>) {
  const { saveDesign } = await import('../../src/server/studio/designs');
  for (const item of result.created.filter(asset => asset.type === 'design')) {
    await saveDesign(item.id, { version: 1, source: '<mjml><mj-body><mj-section><mj-column><mj-text>Reviewed copy. {{workspace.address}} <a href="{{unsubscribe_url}}">Unsubscribe</a></mj-text></mj-column></mj-section></mj-body></mjml>' }, MAYA.id);
  }
}

test('D12-31 explicit entry to a retention kit checks the unique tag as well as consent', async () => {
  const { publishFlow } = await import('../../src/server/journeys/flows');
  const { enrol } = await import('../../src/server/journeys/engine');
  const { upsertContact, tagContact } = await import('../../src/server/directory');
  const installed = await kits.applyStarterKit('retail-retention', { campaignName: 'Retain customers', idempotencyKey: 'd12-31-retain' }, MAYA);
  await reviewKitEmails(installed);
  const flowId = installed.created.find(item => item.step === 'workflow')!.id;
  const tag = (await publishFlow(flowId, MAYA.id)).triggers[0].filters.tag!;
  for (const optedIn of [false, true]) {
    const { contact } = await upsertContact({ email: `customer-${optedIn}@example.test`, source: 'test', ...(optedIn ? { consent: 'opted_in' as const, evidence: 'Synthetic consent' } : {}) });
    const request = { flowId, contactId: contact.id, actorId: MAYA.id, triggerType: 'manual' };
    assert.equal((await enrol(request)).id, null);
    await tagContact(contact.id, [tag]);
    assert.equal(Boolean((await enrol(request)).id), optedIn);
  }
});
