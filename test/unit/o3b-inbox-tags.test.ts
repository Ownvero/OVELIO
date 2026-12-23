import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { ZodError } from 'zod';
import type { User } from '../../src/contracts';
import type { InboxThreadSummary } from '../../src/contracts/crm';
import { maxConversationTags } from '../../src/contracts/mailbox-team';
import type { InboxTeam, InboxTeamPatch } from '../../src/contracts/mailbox-team';

process.env.OWNVERO_CRM_DEV_PREVIEW = 'true';
delete process.env.DATABASE_URL;
const { db } = await import('../../src/server/db');
const { inboxTeamEndpoints } = await import('../../src/server/crm/mailbox-team');
const { countUnreadThreads, inboxEndpoints, listThreads } = await import('../../src/server/crm/inbox');

after(async () => db.close());

async function actor(name: string, role: User['role'] = 'marketer') {
  const { rows: [user] } = await db.query<User>(
    `INSERT INTO users (email, name, role, password_hash) VALUES ($1, $2, $3, 'synthetic') RETURNING id, email, name, role`,
    [name + '@example.test', name, role]);
  return user;
}

async function mailbox(owner: User, name: string, legacy = false) {
  const { rows: [mailbox] } = await db.query<{ id: string }>(
    `INSERT INTO crm_mailboxes (user_id, provider, email, refresh_token_enc) VALUES ($1, 'google', $2, 'synthetic') RETURNING id`,
    [owner.id, name + '@example.test']);
  const threadId = 'same/provider?id=7';
  await db.query(`INSERT INTO crm_mailbox_messages (mailbox_id, provider_message_id, thread_id, direction, subject, occurred_at)
    VALUES ($1, $2, $3, 'inbound', 'Discovery conversation', now() - interval '1 day')`,
  [mailbox.id, legacy ? threadId : 'message', legacy ? '' : threadId]);
  return { mailboxId: mailbox.id, threadId };
}

type Thread = Awaited<ReturnType<typeof mailbox>>;
const grant = (ref: Thread, user: User) => db.query(
  'INSERT INTO crm_mailbox_members (mailbox_id, user_id) VALUES ($1, $2)', [ref.mailboxId, user.id]);

async function call<T>(user: User, endpoint: string, params: Record<string, string> | URLSearchParams, data?: unknown): Promise<T> {
  const method = data === undefined ? 'GET' : 'PATCH';
  const path = 'sales/inbox/' + endpoint;
  const route = [...inboxEndpoints, ...inboxTeamEndpoints].find(item => item.method === method && item.path.test(path));
  assert.ok(route);
  assert.equal(route.role, 'marketer');
  const query = new URLSearchParams(params);
  const request = new Request(`http://localhost/api/console/${path}?${query}`, {
    method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(data),
  });
  return await route.handler({ user, query, request, params: [] }) as T;
}

const team = (user: User, ref: Thread, data?: InboxTeamPatch) => call<InboxTeam>(user, 'team', ref, data);
const tag = (user: User, ref: Thread, label: string, action: 'add' | 'remove' = 'add') => team(user, ref, { tag: { label, action } });
const choices = async (user: User) => (await call<{ items: string[] }>(user, 'tags', {})).items;
const threads = (user: User, params: Record<string, string> | URLSearchParams = {}) => call<InboxThreadSummary[]>(user, 'threads', params);
const matching = (user: User, labels: string[], filters: Record<string, string> = {}) => {
  const params = new URLSearchParams(filters);
  for (const label of labels) params.append('tag', label);
  return threads(user, params);
};

test('O3B-22 tag changes are persistent, idempotent and isolated by the composite mailbox key', async () => {
  const owner = await actor('tag-owner');
  const shared = await mailbox(owner, 'shared', true);
  const privateBox = await mailbox(owner, 'private');
  await tag(owner, privateBox, 'Internal');
  await tag(owner, shared, '  Due    soon  ');
  await Promise.all([tag(owner, shared, 'DUE SOON'), tag(owner, shared, 'Café')]);
  await tag(owner, shared, 'Cafe\u0301');
  const expected = ['Café', 'Due soon'];
  assert.deepEqual((await team(owner, shared)).tags, expected);
  assert.deepEqual((await team(owner, privateBox)).tags, ['Internal']);
  assert.deepEqual(await choices(owner), [...expected, 'Internal']);
  const matches = await threads(owner, { tag: '  due SOON ' });
  assert.equal(matches.length, 1);
  assert.equal(matches[0].mailboxId, shared.mailboxId);
  assert.deepEqual(matches[0].tags, expected);
  assert.equal((await db.query('SELECT 1 FROM crm_mailbox_thread_team WHERE mailbox_id = $1', [shared.mailboxId])).rowCount, 0,
    'tag edits must not suppress future routing');
  await tag(owner, shared, 'DUE SOON', 'remove');
  await tag(owner, shared, 'Due soon', 'remove');
  assert.deepEqual((await team(owner, shared)).tags, ['Café']);
  assert.deepEqual(await threads(owner, { tag: 'Due soon' }), []);
  await db.query('DELETE FROM crm_mailbox_messages WHERE mailbox_id = $1', [shared.mailboxId]);
  assert.deepEqual(await choices(owner), ['Internal'], 'orphan tags disappear with the final message');
  await assert.rejects(tag(owner, shared, 'Café', 'remove'), { status: 404 });
  await db.query('DELETE FROM crm_mailboxes WHERE id = $1', [shared.mailboxId]);
  assert.equal((await db.query('SELECT 1 FROM crm_mailbox_thread_tags WHERE mailbox_id = $1', [shared.mailboxId])).rowCount, 0);
});

test('O3B-22 only an active owner or current assignee edits tags, inaccessible names never appear in choices or results', async () => {
  const owner = await actor('permission-owner');
  const member = await actor('permission-member');
  const admin = await actor('unshared-admin', 'admin');
  const first = await mailbox(owner, 'permissions-one');
  const second = await mailbox(owner, 'permissions-two');
  await grant(first, member);
  await tag(owner, first, 'Escalated');
  await tag(owner, second, 'Confidential');

  const hidden = async (viewer: User, ref: Thread, label: string) => {
    await assert.rejects(team(viewer, ref), { status: 404 });
    await assert.rejects(tag(viewer, ref, label), { status: 404 });
    await assert.rejects(tag(viewer, ref, label, 'remove'), { status: 404 });
    assert.deepEqual(await threads(viewer, { tag: label }), []);
    assert.ok(!(await choices(viewer)).includes(label));
  };
  await hidden(admin, first, 'Escalated');
  await hidden(member, second, 'Confidential');
  await assert.rejects(tag(owner, { ...first, threadId: 'absent' }, 'Missing'), { status: 404 });
  assert.equal((await team(member, first)).canEditTags, false);
  assert.deepEqual(await choices(member), ['Escalated']);
  await assert.rejects(tag(member, first, 'Escalated', 'remove'), { status: 403 });
  await assert.rejects(tag(member, first, 'Extra'), { status: 403 });
  await team(owner, first, { assigneeId: member.id, status: 'pending' });
  assert.equal((await team(member, first)).canEditTags, true);
  await tag(member, first, 'Follow up');
  assert.equal((await team(owner, first)).status, 'pending');
  assert.deepEqual((await team(owner, first)).tags, ['Escalated', 'Follow up']);
  await team(owner, first, { assigneeId: null });
  await assert.rejects(tag(member, first, 'Follow up', 'remove'), { status: 403 });
  await team(owner, first, { assigneeId: member.id });
  await db.query('UPDATE users SET disabled_at = now() WHERE id = $1', [member.id]);
  await hidden(member, first, 'Escalated');
  await db.query("UPDATE users SET disabled_at = NULL, role = 'analyst' WHERE id = $1", [member.id]);
  await hidden(member, first, 'Escalated');
  await db.query("UPDATE users SET role = 'marketer' WHERE id = $1", [member.id]);
  await db.query('UPDATE users SET disabled_at = now() WHERE id = $1', [owner.id]);
  await hidden(member, first, 'Escalated');
  await db.query('UPDATE users SET disabled_at = NULL WHERE id = $1', [owner.id]);
  await db.query('DELETE FROM crm_mailbox_members WHERE mailbox_id = $1 AND user_id = $2', [first.mailboxId, member.id]);
  await hidden(member, first, 'Escalated');
  await db.query("UPDATE crm_mailboxes SET status = 'revoked' WHERE id = $1", [first.mailboxId]);
  await hidden(owner, first, 'Escalated');
});

test('O3B-23 exact tags compose with per-user unread, search, assignment and status before the 100-thread limit', async () => {
  const owner = await actor('filtered-owner');
  const member = await actor('filtered-member');
  const ref = await mailbox(owner, 'archived-conversations');
  await grant(ref, member);
  await team(owner, ref, { assigneeId: member.id, status: 'pending' });
  await tag(member, ref, 'Follow up');
  await db.query(`INSERT INTO crm_mailbox_messages (mailbox_id, provider_message_id, thread_id, direction, subject)
    VALUES ($1, 'reply', $2, 'outbound', 'Later reply')`, [ref.mailboxId, ref.threadId]);
  await db.query(`INSERT INTO crm_mailbox_messages (mailbox_id, provider_message_id, thread_id, direction, subject, occurred_at)
    SELECT $1, 'newer-' || id, 'other-' || id, 'outbound', 'Other', now() + interval '1 hour' FROM generate_series(1,101) id`, [ref.mailboxId]);
  assert.equal((await threads(owner)).length, 100);
  assert.deepEqual(await choices(member), ['Follow up']);
  assert.equal((await threads(owner, { tag: 'follow up' })).length, 1);
  const filters = { tag: 'FOLLOW UP', unread: 'true', status: 'pending', assignment: 'mine', q: 'Discovery' };
  const found = await threads(member, filters);
  assert.equal(found.length, 1);
  assert.equal(found[0].subject, 'Later reply');
  assert.equal(found[0].count, 2);
  for (const mismatch of [{ tag: 'Follow' }, { status: 'open' }, { assignment: 'unassigned' }, { q: 'different' }]) {
    assert.deepEqual(await threads(member, { ...filters, ...mismatch }), []);
  }
  assert.deepEqual(await threads(owner, filters), []);
  await call(member, 'thread', ref, { read: true });
  assert.deepEqual(await threads(member, filters), []);
  assert.equal((await threads(owner, { tag: 'Follow up', unread: 'true' })).length, 1);
  assert.equal(await countUnreadThreads(owner.id), 1);
  assert.equal(await countUnreadThreads(member.id), 0);
});

test('O3B-23 invalid tag names and concurrent additions beyond the limit leave existing tags intact', async () => {
  const owner = await actor('validation-owner');
  const ref = await mailbox(owner, 'validation');
  for (const label of ['', '   ', 'a\nb', 'a\0b', 'a\u202eb', 'x'.repeat(41)]) {
    await assert.rejects(tag(owner, ref, label), ZodError);
    await assert.rejects(threads(owner, { tag: label }), ZodError);
  }
  for (let n = 1; n < maxConversationTags; n++) await tag(owner, ref, 'Tag ' + n);
  const writes = await Promise.allSettled([tag(owner, ref, 'Last'), tag(owner, ref, 'One more')]);
  assert.equal(writes.filter(write => write.status === 'fulfilled').length, 1);
  await assert.rejects(team(owner, ref, { status: 'resolved', tag: { action: 'add', label: 'Overflow' } }), { status: 400 });
  await tag(owner, ref, 'TAG 1');
  assert.equal((await team(owner, ref)).tags.length, maxConversationTags);
  assert.equal((await team(owner, ref)).status, 'open');
});

test('O3B-25 Match all stays inside one accessible conversation and Match any never returns another mailbox’s tags', async () => {
  const owner = await actor('multi-owner');
  const member = await actor('multi-reader');
  const admin = await actor('multi-admin', 'admin');
  const first = await mailbox(owner, 'multi-first', true);
  const second = await mailbox(owner, 'multi-second');
  const both = await mailbox(owner, 'multi-both');
  await grant(first, member);
  await grant(second, member);
  await tag(owner, first, 'Due soon');
  await tag(owner, second, 'Site, visit');
  await tag(owner, both, 'Due soon');
  await tag(owner, both, 'Site, visit');
  await tag(owner, both, 'Private');
  const labels = ['  DUE    soon', 'Site, visit', 'Due soon'];
  const memberRows = await matching(member, labels, { tagMatch: 'any' });
  assert.equal(memberRows.length, 2);
  assert.deepEqual(new Set(memberRows.map(row => row.mailboxId)), new Set([first.mailboxId, second.mailboxId]));
  assert.deepEqual(await matching(member, labels), memberRows);
  assert.deepEqual(await matching(member, labels, { tagMatch: 'all' }), [], 'identical provider IDs do not combine tags across mailboxes');
  assert.deepEqual(await matching(admin, labels), []);
  assert.deepEqual(await matching(admin, labels, { tagMatch: 'all' }), []);
  assert.deepEqual((await matching(owner, labels, { tagMatch: 'all' })).map(row => row.mailboxId), [both.mailboxId]);
  assert.deepEqual(await matching(owner, [...labels, 'unknown'], { tagMatch: 'all' }), []);
  assert.deepEqual((await matching(member, ['Private', 'DUE soon'])).map(row => row.tags), [['Due soon']]);
  await grant(both, member);
  const filters = { tagMatch: 'all', unread: 'true', q: 'Discovery', assignment: 'unassigned', status: 'open' };
  await db.query(`INSERT INTO crm_mailbox_messages (mailbox_id, provider_message_id, thread_id, direction, subject)
    SELECT $1, 'newer-' || id, 'newer-' || id, 'inbound', 'Discovery' FROM generate_series(1,101) id`, [both.mailboxId]);
  assert.equal((await threads(member)).length, 100);
  assert.deepEqual((await matching(member, labels, filters)).map(row => row.mailboxId), [both.mailboxId]);
  await call(member, 'thread', both, { read: true });
  assert.deepEqual(await matching(member, labels, filters), []);
  await db.query('DELETE FROM crm_mailbox_members WHERE mailbox_id = $1 AND user_id = $2', [both.mailboxId, member.id]);
  assert.deepEqual(await matching(member, labels, { tagMatch: 'all' }), []);
  assert.deepEqual(await matching(member, ['Private', 'unknown']), []);
});

test('O3B-25 repeated parameters accept 12 distinct canonical tags and reject extra or invalid criteria', async () => {
  const owner = await actor('multi-bound');
  const ref = await mailbox(owner, 'multi-limits');
  const labels = Array.from({ length: maxConversationTags }, (_, index) => `Tag ${index}`);
  for (const label of labels) await tag(owner, ref, label);
  const all = { tagMatch: 'all' };
  assert.equal((await matching(owner, [...labels, '  TAG   0  ', 'Tag 0'], all)).length, 1);
  await assert.rejects(matching(owner, [...labels, 'extra']), ZodError);
  await assert.rejects(matching(owner, ['Tag 0', ' '], all), ZodError);
  await assert.rejects(matching(owner, labels, { tagMatch: 'some' }), ZodError);
  assert.deepEqual(await matching(owner, ['Tag 0'], all), await threads(owner, { tag: 'Tag 0' }));
  assert.deepEqual(await listThreads(owner.id, '', false, { status: null, assignment: null, tag: 'Tag 0' }), await threads(owner, { tag: 'Tag 0' }));
  await assert.rejects(listThreads(owner.id, '', false, { status: null, assignment: null, tags: labels, tag: 'extra' }), ZodError);
});
