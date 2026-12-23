// O3C: Newsletter Studio 2.0 persistent drafts (src/server/studio/newsletters.ts, migration 086), on the embedded
// database in developer-preview mode, where the newsletter engine is the preview's simulated Listmonk.
import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { withoutPlaceholders } from '../support/placeholders';

process.env.OWNVERO_CRM_DEV_PREVIEW = 'true';
delete process.env.DATABASE_URL;

const { AppError } = await import('../../src/server/config');
const { db } = await import('../../src/server/db');
const { studioModule } = await import('../../src/server/studio/module');
const { devPreviewTeam } = await import('../../src/server/dev-preview');
const { setNewsletterEngine, linkProblems, imagesWithoutAlt } = await import('../../src/server/studio/newsletters');
const { setMailTransport } = await import('../../src/server/mailer');
type Draft = import('../../src/contracts/studio').NewsletterDraft;
type Review = import('../../src/contracts/studio').NewsletterReview;

after(async () => { await db.close(); });

// Touch the database so the preview team is seeded before a user id is used as a foreign key.
await db.query('SELECT 1');
const member = devPreviewTeam()[0];
const user = { id: member.id, email: member.email, name: member.name, role: 'admin' as const };

async function call<T>(method: string, path: string, body?: unknown, actor: import('../../src/contracts').User = user): Promise<{ status: number; data: T }> {
  const [pathname, search = ''] = path.split('?');
  for (const entry of studioModule.endpoints) {
    if (entry.method !== method) continue;
    const match = entry.path.exec(pathname);
    if (!match) continue;
    const request = new Request('http://localhost/api/console/' + path, {
      method, headers: body === undefined ? undefined : { 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body),
    });
    try {
      const result = await entry.handler({ request, user: actor, params: match.slice(1), query: new URLSearchParams(search) });
      if (result instanceof Response) return { status: result.status, data: (result.status === 204 ? null : await result.json()) as T };
      return { status: 200, data: result as T };
    } catch (error) {
      return { status: (error as { status?: number }).status ?? 500, data: { error: (error as Error).message } as T };
    }
  }
  throw new Error('No endpoint for ' + method + ' ' + path);
}

/** A list in the preview whose sample contacts include people with consent. */
async function eligibleList() {
  for (const id of [1, 2, 3, 4, 5]) {
    const estimate = await call<{ eligible: number }>('GET', `studio/audience?listIds=${id}`);
    if (estimate.status === 200 && estimate.data.eligible > 0) return id;
  }
  throw new Error('No preview list with eligible recipients');
}

// The preview's sample brand links to .example addresses, which the review rightly flags as placeholders. Give the
// test workspace's brand real-looking destinations (nothing is fetched).
{
  const brand = await call<Record<string, unknown>>('GET', 'studio/brand');
  const { updatedAt: _updatedAt, ...kit } = brand.data;
  void _updatedAt;
  const saved = await call('PUT', 'studio/brand', { ...kit, website: 'https://northfield-studio.co.uk', social: [{ network: 'linkedin', url: 'https://www.linkedin.com/company/northfield-studio' }] });
  assert.equal(saved.status, 200, JSON.stringify(saved.data));
}

const future = () => new Date(Date.now() + 3 * 86_400_000).toISOString();

/** A draft from a hand-built template, with a clean design, an audience and a schedule: every check passes. */
async function readyDraft(name: string) {
  const created = await call<Draft>('POST', 'studio/newsletters', { templateKey: 'announce-update', name });
  assert.equal(created.status, 201);
  // The author replaces the template's required placeholders with their own words (O3-D5).
  const design = await call<{ version: number; source: string }>('GET', `studio/designs/${created.data.designId}`);
  const filled = await call('PATCH', `studio/designs/${created.data.designId}`, { version: design.data.version, source: withoutPlaceholders(design.data.source) });
  assert.equal(filled.status, 200, JSON.stringify(filled.data));
  const listId = await eligibleList();
  const patched = await call<Draft>('PATCH', `studio/newsletters/${created.data.id}`, {
    version: created.data.version, listIds: [listId], subject: 'News for {{contact.first_name | you}}', preheader: 'What changed this month',
    sendMode: 'schedule', sendAt: future(), timezone: 'Europe/London', step: 'review',
  });
  assert.equal(patched.status, 200, JSON.stringify(patched.data));
  return patched.data;
}

test('O3C-01 drafts persist every choice, resume by id and refuse a stale version with a clear 409', async () => {
  const created = await call<Draft>('POST', 'studio/newsletters', { templateKey: 'announce-update' });
  assert.equal(created.status, 201);
  assert.equal(created.data.status, 'draft');
  assert.equal(created.data.step, 'audience', 'a template draft starts at the audience step');
  assert.ok(created.data.designId);
  const saved = await call<Draft>('PATCH', `studio/newsletters/${created.data.id}`, {
    version: 1, name: 'O3C-01 June update', fromName: 'Northfield Team', replyTo: 'replies@ownvero-crm.example', listIds: [2, 2, 1], timezone: 'Europe/London',
  });
  assert.equal(saved.status, 200);
  assert.equal(saved.data.version, 2);
  assert.deepEqual(saved.data.listIds, [2, 1], 'duplicate list ids are removed');
  const resumed = await call<Draft>('GET', `studio/newsletters/${created.data.id}`);
  assert.equal(resumed.data.name, 'O3C-01 June update');
  assert.equal(resumed.data.fromName, 'Northfield Team');
  assert.equal(resumed.data.replyTo, 'replies@ownvero-crm.example');
  const stale = await call<{ error: string }>('PATCH', `studio/newsletters/${created.data.id}`, { version: 1, name: 'Other tab' });
  assert.equal(stale.status, 409);
  assert.match(stale.data.error, /changed in another tab/);
  const badZone = await call<{ error: string }>('PATCH', `studio/newsletters/${created.data.id}`, { version: 2, timezone: 'Mars/Olympus' });
  assert.equal(badZone.status, 400);
  const listed = await call<{ items: Draft[] }>('GET', 'studio/newsletters');
  assert.ok(listed.data.items.some(item => item.id === created.data.id));
  const blank = await call<Draft>('POST', 'studio/newsletters', {});
  assert.equal(blank.data.step, 'design');
  assert.equal(blank.data.designId, null);
});

test('O3C-02 analysts read drafts and marketers render personalisation, review, access recipients and mutate', () => {
  const drafts = studioModule.endpoints.filter(entry => entry.path.source.includes('newsletters'));
  assert.ok(drafts.length >= 10);
  for (const entry of drafts) {
    const role = (entry as { role?: string }).role ?? 'analyst';
    if (entry.method === 'GET' && !/render|review|test-addresses/.test(entry.path.source)) assert.equal(role, 'analyst', entry.path.source);
    else assert.equal(role, 'marketer', `${entry.method} ${entry.path.source}`);
  }
});

test('O3C-03 campaign subject and preview text never change the shared design', async () => {
  const draft = await readyDraft('O3C-03 subject isolation');
  const design = await call<{ subject: string; preheader: string }>('GET', `studio/designs/${draft.designId}`);
  assert.notEqual(design.data.subject, draft.subject);
  const rendered = await call<{ subject: string; preheader: string; html: string }>('GET', `studio/newsletters/${draft.id}/render`);
  assert.equal(rendered.data.subject, 'News for you');
  assert.equal(rendered.data.preheader, 'What changed this month');
  assert.match(rendered.data.html, /What changed this month/, 'the preview text is compiled into the newsletter HTML');
  const after = await call<{ subject: string; preheader: string }>('GET', `studio/designs/${draft.designId}`);
  assert.deepEqual(after.data, design.data);
});

test('O3C-04 review checks block on placeholders, missing unsubscribe, starter text, placeholder links, audience and schedule', async () => {
  const draft = await readyDraft('O3C-04 review');
  const clean = await call<Review>('GET', `studio/newsletters/${draft.id}/review`);
  assert.equal(clean.data.blocking, 0, JSON.stringify(clean.data.checks.filter(item => item.status === 'fail')));
  assert.ok(clean.data.checks.find(item => item.id === 'sender')?.status === 'warn', 'the preview says the engine is simulated');

  // Break the design: required placeholder, starter text, a placeholder link, no unsubscribe or address.
  const design = await call<{ version: number }>('GET', `studio/designs/${draft.designId}`);
  const source = `<mjml><mj-body><mj-section><mj-column>
    <mj-text css-class="ov-ph-required">Add a real customer quote</mj-text>
    <mj-text>Your headline here</mj-text>
    <mj-button href="https://www.example.com/offer">Shop</mj-button>
  </mj-column></mj-section></mj-body></mjml>`;
  await call('PATCH', `studio/designs/${draft.designId}`, { version: design.data.version, source });
  const broken = await call<Review>('GET', `studio/newsletters/${draft.id}/review`);
  const failed = new Set(broken.data.checks.filter(item => item.status === 'fail').map(item => item.id));
  for (const id of ['placeholders', 'sample', 'links', 'unsubscribe', 'footer']) assert.ok(failed.has(id), `${id} fails`);

  const launch = await call<{ error: string }>('POST', `studio/newsletters/${draft.id}/launch`, { version: draft.version, idempotencyKey: 'o3c-04-launch' });
  assert.equal(launch.status, 422);
  assert.match(launch.data.error, /Template placeholders/);

  // Audience and schedule.
  const past = await call<Draft>('PATCH', `studio/newsletters/${draft.id}`, { version: draft.version, listIds: [], sendAt: new Date(Date.now() - 60_000).toISOString() });
  const review = await call<Review>('GET', `studio/newsletters/${past.data.id}/review`);
  const ids = new Set(review.data.checks.filter(item => item.status === 'fail').map(item => item.id));
  assert.ok(ids.has('audience') && ids.has('schedule'));
});

test('O3C-05 launch snapshots the content, refuses a second launch and returns the first result for a retried key', async () => {
  const draft = await readyDraft('O3C-05 launch');
  const first = await call<{ draft: Draft; campaignId: number; duplicate: boolean }>('POST', `studio/newsletters/${draft.id}/launch`, { version: draft.version, idempotencyKey: 'o3c-05-key' });
  assert.equal(first.status, 200, JSON.stringify(first.data));
  assert.equal(first.data.draft.status, 'scheduled');
  assert.ok(first.data.campaignId);
  assert.ok(first.data.draft.approvedAt);
  const retried = await call<{ draft: Draft; campaignId: number; duplicate: boolean }>('POST', `studio/newsletters/${draft.id}/launch`, { version: draft.version, idempotencyKey: 'o3c-05-key' });
  assert.equal(retried.status, 200);
  assert.equal(retried.data.duplicate, true);
  assert.equal(retried.data.campaignId, first.data.campaignId);
  const second = await call<{ error: string }>('POST', `studio/newsletters/${draft.id}/launch`, { version: first.data.draft.version, idempotencyKey: 'o3c-05-other' });
  assert.equal(second.status, 409);
  assert.match(second.data.error, /cannot be launched twice/);
  const edit = await call<{ error: string }>('PATCH', `studio/newsletters/${draft.id}`, { version: first.data.draft.version, subject: 'Too late' });
  assert.equal(edit.status, 409);
  const snapshot = (await db.query<{ approved_html: string; approved_subject: string; launch_key: string }>('SELECT approved_html, approved_subject, launch_key FROM newsletter_drafts WHERE id = $1', [draft.id])).rows[0];
  assert.equal(snapshot.approved_subject, draft.subject);
  assert.match(snapshot.approved_html, /What changed this month/);
  // Concurrent launches of another draft: exactly one claims it.
  const race = await readyDraft('O3C-05 race');
  const results = await Promise.all(['race-a-key', 'race-b-key'].map(key => call<{ duplicate?: boolean; error?: string }>('POST', `studio/newsletters/${race.id}/launch`, { version: race.version, idempotencyKey: key })));
  assert.equal(results.filter(item => item.status === 200).length, 1, JSON.stringify(results));
  assert.equal(results.filter(item => item.status === 409).length, 1);
  const count = (await db.query<{ n: string }>('SELECT count(*) AS n FROM newsletter_drafts WHERE id = $1 AND engine_campaign_id IS NOT NULL', [race.id])).rows[0];
  assert.equal(Number(count.n), 1);
});

test('O3C-06 a failed engine call marks the draft failed with the reason; the retry reuses the created newsletter', async () => {
  const draft = await readyDraft('O3C-06 failure');
  let created = 0;
  let scheduleCalls = 0;
  setNewsletterEngine({
    templateId: async () => 1,
    create: async () => { created++; return { id: 9001 } as never; },
    update: async () => ({ id: 9001 }) as never,
    get: async () => ({ id: 9001, status: 'scheduled' }) as never,
    start: async () => {},
    schedule: async () => { scheduleCalls++; if (scheduleCalls === 1) throw new AppError(409, 'Listmonk rejected this schedule.'); },
  });
  try {
    const failed = await call<{ error: string }>('POST', `studio/newsletters/${draft.id}/launch`, { version: draft.version, idempotencyKey: 'o3c-06-a' });
    assert.equal(failed.status, 409);
    assert.match(failed.data.error, /Listmonk rejected this schedule\. Nothing was sent/);
    const state = await call<Draft>('GET', `studio/newsletters/${draft.id}`);
    assert.equal(state.data.status, 'failed');
    assert.equal(state.data.engineCampaignId, 9001);
    const retry = await call<{ draft: Draft }>('POST', `studio/newsletters/${draft.id}/launch`, { version: state.data.version, idempotencyKey: 'o3c-06-b' });
    assert.equal(retry.status, 200, JSON.stringify(retry.data));
    assert.equal(retry.data.draft.status, 'scheduled');
    assert.equal(created, 1, 'the retry updates the existing newsletter instead of creating another');
  } finally {
    setNewsletterEngine(null);
  }
});

test('O3C-07 test sends go only to workspace members', async () => {
  const draft = await readyDraft('O3C-07 tests');
  const sent: string[] = [];
  setMailTransport({ sendMail: async (message: { to: string }) => { sent.push(String(message.to)); return { messageId: 'x' }; } } as never);
  try {
    const result = await call<{ results: { to: string; status: string; reason: string }[] }>('POST', `studio/newsletters/${draft.id}/test`, { to: [member.email, 'stranger@elsewhere.test'] });
    assert.equal(result.status, 200);
    const stranger = result.data.results.find(item => item.to === 'stranger@elsewhere.test')!;
    assert.equal(stranger.status, 'blocked');
    assert.match(stranger.reason, /members of this workspace/);
    const own = result.data.results.find(item => item.to === member.email.toLowerCase())!;
    // A member passes the authorisation gate; the mail gateway still applies consent and suppression to the address.
    assert.doesNotMatch(own.reason, /members of this workspace/);
    assert.ok(!sent.some(address => address.includes('stranger')));
  } finally {
    setMailTransport(null as never);
  }
  const addresses = await call<{ items: string[] }>('GET', 'studio/newsletters/test-addresses');
  assert.ok(addresses.data.items.includes(member.email.toLowerCase()));
});

test('O3C-08 duplicate, archive and delete keep launched history', async () => {
  const draft = await readyDraft('O3C-08 manage');
  const copy = await call<Draft>('POST', `studio/newsletters/${draft.id}/duplicate`);
  assert.equal(copy.status, 201);
  assert.equal(copy.data.name, 'O3C-08 manage (copy)');
  assert.deepEqual(copy.data.listIds, draft.listIds);
  assert.equal(copy.data.sharedWith, 1, 'the copy shares the design with the original');
  const archived = await call<Draft>('POST', `studio/newsletters/${copy.data.id}/archive`);
  assert.equal(archived.data.status, 'archived');
  assert.ok(!(await call<{ items: Draft[] }>('GET', 'studio/newsletters')).data.items.some(item => item.id === copy.data.id));
  assert.ok((await call<{ items: Draft[] }>('GET', 'studio/newsletters?status=archived')).data.items.some(item => item.id === copy.data.id));
  const removed = await call('DELETE', `studio/newsletters/${copy.data.id}`);
  assert.equal(removed.status, 204);
  const launched = await call<{ draft: Draft }>('POST', `studio/newsletters/${draft.id}/launch`, { version: draft.version, idempotencyKey: 'o3c-08-launch' });
  assert.equal(launched.status, 200, JSON.stringify(launched.data));
  const kept = await call<{ error: string }>('DELETE', `studio/newsletters/${draft.id}`);
  assert.equal(kept.status, 409);
  const busy = await call<{ error: string }>('POST', `studio/newsletters/${launched.data.draft.id}/archive`);
  assert.equal(busy.status, 409, 'a scheduled newsletter is cancelled in the engine before it can be archived');
});

test('O3C-09 static link and alt-text checks', () => {
  const html = '<a href="#">a</a><a href="">b</a><a href="javascript:x()">c</a><a href="https://shop.example/x">d</a><a href="http://plain.org">e</a>'
    + '<a href="{{unsubscribe_url}}">u</a><a href="mailto:a@b.co">m</a><a href="https://real.org.uk/">ok</a>';
  const problems = linkProblems(html);
  assert.equal(problems.broken.length, 4);
  assert.deepEqual(problems.insecure, ['http://plain.org']);
  assert.equal(imagesWithoutAlt('<img src="a"><img src="b" alt="Team photo"><img src="c" alt="Describe this image"><img src="d" width="1" height="1">'), 2);
});

const editor = devPreviewTeam()[1];

test('O3C-14 exclusions survive autosave and duplication, narrow the launched list and fail closed on stale or empty audiences', async () => {
  const { devPreviewContacts, handleDevPreviewConsole } = await import('../../src/server/dev-preview');
  const draft = await readyDraft('O3C-14 Exclusions');
  const path = `studio/newsletters/${draft.id}`;
  const both = await call('PATCH', path, { version: draft.version, excludedListIds: [1] });
  assert.equal(both.status, 400);
  const estimate = await call<import('../../src/contracts/studio').AudienceEstimate>('GET', 'studio/audience?listIds=1&excludedListIds=2');
  assert.equal(estimate.data.eligible, 1);
  assert.equal(estimate.data.reasons?.onExcludedList, 2);
  assert.equal((await call('GET', 'studio/audience?listIds=1&excludedListIds=8888')).status, 409);
  const updated = await call<Draft>('PATCH', path, { version: draft.version, excludedListIds: [2, 2], publicArchive: true });
  assert.deepEqual(updated.data.excludedListIds, [2]);
  const copy = (await call<Draft>('POST', path + '/duplicate')).data;
  assert.deepEqual(copy.excludedListIds, [2]);
  assert.equal(copy.publicArchive, false);
  const none = await call<Draft>('PATCH', `studio/newsletters/${copy.id}`, { version: copy.version, listIds: [2], excludedListIds: [1] });
  assert.equal((await call('POST', `studio/newsletters/${copy.id}/launch`, { version: none.data.version, idempotencyKey: 'o3c-empty' }, editor)).status, 422);
  const result = await call<{ campaignId: number }>('POST', path + '/launch', { version: updated.data.version, idempotencyKey: 'o3c-14-launch' }, editor);
  assert.equal(result.status, 200, JSON.stringify(result.data));
  const parts = ['campaigns', String(result.data.campaignId)];
  const campaign = await (await handleDevPreviewConsole(new Request('http://preview.local/api/console/' + parts.join('/')), parts)).json();
  assert.equal(campaign.archive, true);
  assert.equal(campaign.listIds.length, 1);
  const snapshot = campaign.listIds[0];
  assert.ok(![1, 2].includes(snapshot));
  assert.deepEqual(devPreviewContacts().filter(c => c.mailingListIds?.includes(snapshot)).map(c => c.id), [2]);
});

test('O3C-15 recurring editions carry local time across DST and prepare exactly one unapproved draft, never another send', async () => {
  const { nextEditionTime } = await import('../../src/server/studio/newsletters');
  assert.equal(nextEditionTime('2027-03-21T09:30:00Z', 'Europe/London', 1), '2027-03-28T08:30:00.000Z');
  assert.equal(nextEditionTime('2027-03-21T01:30:00Z', 'Europe/London', 1), null, 'nonexistent local time needs a new selection');
  const draft = await readyDraft('O3C-15 issue');
  const path = `studio/newsletters/${draft.id}`;
  const { data } = await call<Draft>('PATCH', path, { version: draft.version, excludedListIds: [2], publicArchive: true, repeatWeeks: 2 });
  const args = { version: data.version, idempotencyKey: 'o3c-15-key' };
  const first = await call<{ draft: Draft }>('POST', path + '/launch', args, editor);
  assert.equal(first.status, 200, JSON.stringify(first.data));
  const next = first.data.draft.nextEditionId;
  assert.ok(next);
  assert.equal((await call<{ draft: Draft }>('POST', path + '/launch', args, editor)).data.draft.nextEditionId, next);
  const edition = (await call<Draft>('GET', `studio/newsletters/${next}`)).data;
  assert.equal(edition.sendAt, nextEditionTime(data.sendAt!, data.timezone, 2));
  assert.equal(edition.status, 'draft');
  assert.equal(edition.engineCampaignId, null);
  assert.equal(edition.approvedAt, null);
  assert.equal(edition.publicArchive, false);
  assert.deepEqual(edition.excludedListIds, [2]);
  assert.equal(edition.repeatWeeks, 2);
});

test('O3C-16 archiving and restoring a failed draft never invents a successful delivery', async () => {
  const draft = await readyDraft('O3C-16 failure');
  await db.query("UPDATE newsletter_drafts SET status = 'failed', approved_at = now(), engine_campaign_id=928375, last_error='refused' WHERE id=$1", [draft.id]);
  const path = `studio/newsletters/${draft.id}`;
  assert.equal((await call<Draft>('POST', path + '/archive')).data.status, 'archived');
  assert.equal((await call<Draft>('POST', path + '/unarchive')).data.status, 'failed');
  assert.equal((await call<Draft>('POST', path + '/unarchive')).data.status, 'failed');
});

test('O3C-20 both versions pass independent review and launch as one campaign with immutable content', async () => {
  const { handleDevPreviewConsole } = await import('../../src/server/dev-preview');
  const draft = await readyDraft('O3C-20 split issue');
  const path = `studio/newsletters/${draft.id}`;
  const invalid = await call<Draft>('PATCH', path, { version: draft.version, subjectB: draft.subject });
  assert.ok((await call<Review>('GET', path + '/review')).data.checks.some(c => c.id === 'same' && c.status === 'fail'));
  const design = (await call<{ id: string; version: number }>('POST', 'studio/designs', { kind: 'email', templateKey: 'announce-update', name: 'Second edition design' })).data;
  const edited = await call<Draft>('PATCH', path, { version: invalid.data.version, subjectB: 'Our next issue', designBId: design.id });
  assert.ok((await call<Review>('GET', path + '/review')).data.checks.some(c => c.id === 'b-placeholders' && c.status === 'fail'));
  const input = { version: edited.data.version, idempotencyKey: 'o3c-20-split' };
  assert.equal((await call('POST', path + '/launch', input, editor)).status, 422);
  const source = '<mjml><mj-body><mj-section><mj-column><mj-text>Second version <a href="https://northfield.test/offer">Claim offer</a></mj-text><mj-text>{{workspace.address}} <a href="{{unsubscribe_url}}">Unsubscribe</a></mj-text></mj-column></mj-section></mj-body></mjml>';
  const updated = await call<{ design: { version: number } }>('PATCH', 'studio/designs/' + design.id, { version: design.version, source });
  assert.equal(updated.status, 200, JSON.stringify(updated.data));
  const preview = await call<{ html: string; subject: string }>('GET', path + '/render?variant=B');
  assert.equal(preview.data.subject, 'Our next issue');
  assert.match(preview.data.html, /Second version/);
  const first = await call<{ campaignId: number }>('POST', path + '/launch', input, editor);
  assert.equal(first.status, 200, JSON.stringify(first.data));
  assert.equal((await call<{ campaignId: number }>('POST', path + '/launch', input, editor)).data.campaignId, first.data.campaignId);
  const parts = ['campaigns', String(first.data.campaignId)];
  const campaign = await (await handleDevPreviewConsole(new Request('http://preview.local/api/console/' + parts.join('/')), parts)).json();
  assert.match(campaign.subject, /sha256sum/);
  assert.ok(campaign.subject.includes(draft.id));
  assert.ok(campaign.body.includes('#ov-ab-' + draft.id + '-A'));
  assert.ok(campaign.body.includes('#ov-ab-' + draft.id + '-B'));
  assert.match(campaign.body, /Second version/);
  assert.equal((await call<{ clicks: unknown }>('GET', path + '/experiment')).data.clicks, null, 'no synthetic analytics');
  const changed = await call('PATCH', 'studio/designs/' + design.id, { version: updated.data.design.version, source: source.replace('Second version', 'New content') });
  assert.equal(changed.status, 200);
  const approved = await call<{ html: string }>('GET', path + '/render?variant=B');
  assert.match(approved.data.html, /Second version/);
  assert.doesNotMatch(approved.data.html, /New content/);
});

test('O3C-21 allocation is deterministic and click counts only include labelled events for this test', async () => {
  const { assignment, clickTotals } = await import('../../src/server/studio/newsletter-variants');
  const id = 'f24f08c0-2206-4a80-b7ef-3e0056e003b8';
  const assigned = Array.from({ length: 27 }, (_, i) => assignment(id, 'owned' + (2 * i + 3) + '@example.test'));
  assert.equal(assigned.filter(arm => arm === 'A').length, 10);
  assert.equal(assigned.filter(arm => arm === 'B').length, 17);
  assert.equal(assignment(id, 'OWNED3@EXAMPLE.TEST'), assigned[0]);
  assert.equal(assignment(id, ''), 'A', 'archive has no recipient');
  assert.deepEqual(clickTotals(id, [
    { url: 'https://agency.test/#ov-ab-' + id + '-A', count: 2 },
    { url: 'https://agency.test/x#ov-ab-' + id + '-A', count: 1 },
    { url: 'https://agency.test/?base=1#ov-ab-' + id + '-B', count: 4 },
    { url: 'https://agency.test/#ov-ab-different-A', count: 8 },
    { url: 'https://agency.test/', count: 9 },
  ]), { A: 3, B: 4 });
});

test('O3C-22 subject lines accept supported personalisation but reject arbitrary engine instructions or newlines', async () => {
  const { safeListmonkSubject } = await import('../../src/server/studio/sanitize');
  assert.equal(safeListmonkSubject('Hello {{ .Subscriber.FirstName | default "there" }}'), true);
  assert.equal(safeListmonkSubject('Hello {{ if .Subscriber.Email }}'), false);
  assert.equal(safeListmonkSubject('Hello\r\nNew header'), false);
});

test('B14-06 a lost launch response locks editing and duplication until the engine confirms its result', async () => {
  const draft = await readyDraft('B14-06 Confirmation');
  const { launchDraft, getDraft, duplicateDraft } = await import('../../src/server/studio/newsletters');
  const estimate = async () => (await call<import('../../src/contracts/studio').AudienceEstimate>('GET', 'studio/audience?listIds=' + draft.listIds.join(','))).data;
  let reachable = false;
  let submissions = 0;
  setNewsletterEngine({
    templateId: async () => 1, create: async () => ({ id: 9061 }) as never, update: async () => assert.fail('unexpected update'),
    get: async () => {
      if (!reachable) throw new Error('Unreachable');
      return { id: 9061, status: 'scheduled' } as never;
    },
    start: async () => assert.fail('unexpected immediate send'),
    schedule: async () => { submissions++; throw new Error('Lost connection'); },
  });
  try {
    const input = { version: draft.version, idempotencyKey: 'b14-06-first' };
    await assert.rejects(launchDraft(draft.id, input, user.id, estimate), /unconfirmed/i);
    assert.equal((await getDraft(draft.id)).status, 'launching');
    await assert.rejects(duplicateDraft(draft.id, user.id), { status: 409 });
    assert.equal((await launchDraft(draft.id, input, user.id, estimate)).duplicate, true);
    await assert.rejects(launchDraft(draft.id, { ...input, idempotencyKey: 'b14-06-second' }, user.id, estimate), { status: 409 });
    reachable = true;
    assert.equal((await getDraft(draft.id)).status, 'scheduled');
    assert.equal(submissions, 1);
  } finally { setNewsletterEngine(null); }
});

test('B14-07 stalled launch release requires current admin, explicit confirmation, age, version and a zero-send unscheduled engine draft', async () => {
  const draft = await readyDraft('B14-07 review');
  const path = 'studio/deliverability/launches/' + draft.id + '/review';
  const body = { version: draft.version, confirmedUnsent: true };
  await db.query("UPDATE newsletter_drafts SET status='launching', engine_campaign_id=9062 WHERE id=$1", [draft.id]);
  assert.equal((await call('POST', path, body)).status, 409);
  await db.query("UPDATE newsletter_drafts SET updated_at=now()-interval '11 minutes' WHERE id=$1", [draft.id]);
  assert.equal((await call('POST', path, body, editor)).status, 403);
  assert.equal((await call('POST', path, { ...body, version: draft.version + 1 })).status, 409);
  let sent = 1;
  const unexpected = async () => assert.fail('review must not invoke engine writes');
  setNewsletterEngine({
    templateId: unexpected, create: unexpected, update: unexpected, start: unexpected, schedule: unexpected,
    get: async () => ({ id: 9062, status: 'draft', metrics: { sent } }) as never,
  });
  try {
    assert.equal((await call('POST', path, body)).status, 409);
    sent = 0;
    assert.equal((await call<Draft>('POST', path, body)).data.status, 'failed');
    assert.equal((await call('POST', path, body)).status, 409);
  } finally { setNewsletterEngine(null); }
});

test('B11 deterministic, equal-sized sample arms leave a disjoint, identity-bound remainder', async () => {
  const { sampleCohort, remainingMembers } = await import('../../src/server/studio/newsletter-holdbacks');
  const { assignment } = await import('../../src/server/studio/newsletter-variants');
  const id = 'f24f08c0-2206-4a80-b7ef-3e0056e003b8';
  const members = Array.from({ length: 100 }, (_, i) => ({ id: i + 1, email: 'member' + i + '@example.test' }));
  const { sample, held } = sampleCohort(id, members, 20);
  assert.deepEqual(sampleCohort(id, [...members].reverse(), 20).sample, sample);
  assert.equal(sample.length, 20);
  assert.equal(sample.filter(m => assignment(id, m.email) === 'A').length, 10);
  const rest = remainingMembers(held, members);
  assert.equal(rest.length, 80);
  assert.equal(new Set([...sample, ...rest].map(m => m.id)).size, 100);
  assert.ok(!JSON.stringify(held).includes('@'));
  assert.deepEqual(remainingMembers(held, [{ ...rest[0], id: 201 }, { ...rest[1], email: 'changed@example.test' }, ...sample]), []);
  assert.throws(() => sampleCohort(id, [members[0], members[1]], 20), /sample/i);
  assert.throws(() => sampleCohort(id, [...members, { id: 120, email: members[0].email.toUpperCase() }], 20), /audience/i);
});

test('B11 queued timed tests release only the approved winner to still eligible identities once, including after a lost response', async () => {
  const { devPreviewContacts } = await import('../../src/server/dev-preview');
  const { runPlatformJob } = await import('../../src/server/platform/jobs');
  // Earlier scenarios use nine of the ten allowed launches in the same minute.
  // Start this independent eight-call scenario with a fresh synthetic sender bucket.
  await db.query('DELETE FROM rate_limits WHERE bucket=$1', ['send:' + user.id]);
  const contacts = devPreviewContacts();
  const fixtures: typeof contacts = Array.from({ length: 80 }, (_, i) => ({
    ...contacts[0], id: 810000 + i, email: 'synthetic' + i + '@example.test', consent: 'opted_in' as const, suppressed: false, mailingListIds: [1],
  }));
  contacts.push(...fixtures);
  type Campaign = import('../../src/contracts').Campaign;
  type Report = import('../../src/contracts/studio').NewsletterExperiment;
  const campaigns = new Map<number, Campaign>();
  const starts: number[] = [];
  const snapshots: number[][] = [];
  let cutoff = 0;
  let links: import('../../src/contracts').CampaignLinkStat[] = [];
  let unconfirmed = false;
  setNewsletterEngine({
    templateId: async () => 1,
    create: async payload => {
      const id = 9200 + campaigns.size;
      const campaign = { ...payload, id, status: 'draft', metrics: { sent: 0, clicks: 0 } } as Campaign;
      campaigns.set(id, campaign);
      return campaign;
    },
    snapshot: async members => { snapshots.push(members.map(m => m.id)); return 700 + snapshots.length; },
    links: async (_id, range) => { cutoff = range.endAt; return links; },
    get: async id => campaigns.get(id)!,
    update: async () => assert.fail('unexpected update'),
    start: async id => {
      starts.push(id);
      const campaign = campaigns.get(id)!;
      campaign.status = 'running';
      if (unconfirmed) throw new Error('Lost response');
    },
    schedule: async () => assert.fail('unexpected schedule'),
  });
  async function launch() {
    const draft = await readyDraft('B11 timing');
    const path = 'studio/newsletters/' + draft.id;
    const patch = await call<Draft>('PATCH', path, {
      version: draft.version, samplePercent: 20, windowHours: 1, subjectB: 'Time-limited offer', sendMode: 'now', publicArchive: true,
    });
    assert.equal(patch.data.windowHours, 1);
    const args = { version: patch.data.version, idempotencyKey: 'b11-launch' };
    const result = await call<{ campaignId: number }>('POST', path + '/launch', args);
    assert.equal(result.status, 200, JSON.stringify(result.data));
    const replay = await call<{ duplicate: boolean }>('POST', path + '/launch', args);
    assert.equal(replay.status, 200, JSON.stringify(replay.data));
    assert.equal(replay.data.duplicate, true);
    const campaign = campaigns.get(result.data.campaignId)!;
    assert.equal(campaign.archive, false, 'only the winner can become public');
    assert.equal(campaign.listIds.length, 1);
    const job = (await db.query(`SELECT payload FROM jobs WHERE payload->'data'->>'id'=$1 AND payload->>'handler'='studio.newsletter-holdback'`, [draft.id])).rows[0].payload;
    const tick = () => runPlatformJob(job);
    const report = async () => (await call<Report>('GET', path + '/experiment')).data;
    const due = async () => {
      const end = Date.now() - 100;
      await db.query('UPDATE newsletter_holdbacks SET decide_at=$1 WHERE draft_id=$2', [new Date(end), draft.id]);
      return end;
    };
    return { id: draft.id, path, tick, campaign, report, due };
  }

  try {
    const first = await launch();
    const sample = snapshots[0];
    assert.equal(sample.length, 16);
    assert.equal((await first.report()).holdback?.decideAt, null);
    await first.tick();
    first.campaign.status = 'finished';
    first.campaign.metrics.sent = sample.length;
    await first.tick();
    const pending = await first.report();
    assert.ok(Date.parse(pending.holdback!.decideAt!) > Date.now() + 3_500_000);
    assert.equal((await call<Draft>('GET', first.path)).data.status, 'sending');
    await first.tick();
    assert.equal(starts.length, 1, 'never sends before the deadline');
    const rest = fixtures.filter(c => !sample.includes(c.id));
    rest[0].suppressed = true;
    rest[1].consent = 'unknown';
    rest[2].email = 'changed@example.test';
    rest[3].mailingListIds = [];
    contacts.push({ ...rest[4], id: 920000, email: 'new@example.test' });
    links = [{ url: 'https://example.test/#ov-ab-' + first.id + '-B', count: 6 }];
    const end = await first.due();
    unconfirmed = true;
    const raced = await Promise.allSettled([first.tick(), first.tick()]);
    assert.equal(raced.filter(r => r.status === 'rejected').length, 1);
    assert.equal(cutoff, end);
    assert.equal(starts.length, 2);
    const remainder = campaigns.get(starts[1])!;
    assert.equal(remainder.subject, 'Time-limited offer');
    assert.equal(remainder.archive, true);
    assert.doesNotMatch(remainder.body, /sha256sum/);
    assert.ok(!snapshots[1].some(id => [...sample, ...rest.slice(0, 4).map(c => c.id), 920000].includes(id)));
    assert.equal(snapshots[1].length, pending.holdback!.held - 4);
    await first.tick();
    assert.equal(starts.length, 2, 'no second submission even after an ambiguous response');
    assert.equal((await first.report()).holdback?.winner, 'B');
    assert.equal((await call('POST', first.path + '/stop-remainder')).status, 409);
    remainder.status = 'finished';
    remainder.metrics.sent = snapshots[1].length;
    await first.tick();
    assert.equal((await call<Draft>('GET', first.path)).data.status, 'sent');
    unconfirmed = false;
    links = [];
    const second = await launch();
    second.campaign.status = 'finished';
    second.campaign.metrics.sent = snapshots[2].length;
    await second.tick();
    await second.due();
    await second.tick();
    assert.equal((await second.report()).holdback?.winner, 'A', 'zero clicks uses the explicit tie rule');
    const third = await launch();
    assert.equal((await call('POST', third.path + '/stop-remainder', undefined, editor)).status, 409);
    assert.equal((await call('POST', third.path + '/stop-remainder')).status, 200);
    await third.tick();
    assert.equal((await third.report()).holdback?.canStop, false);
    const fourth = await launch();
    await db.query("UPDATE users SET role='analyst' WHERE id=$1", [user.id]);
    await fourth.tick();
    assert.match((await fourth.report()).reason, /Approver access revoked/);
    assert.equal((await call<Draft>('GET', fourth.path)).data.status, 'cancelled');
    assert.equal(starts.length, 6);
  } finally {
    await db.query("UPDATE users SET role='admin' WHERE id=$1", [user.id]);
    contacts.splice(contacts.indexOf(fixtures[0]));
    setNewsletterEngine(null);
  }
});
