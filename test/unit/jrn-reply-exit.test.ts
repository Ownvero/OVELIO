import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, test } from 'node:test';
import type { FlowGraph } from '../../src/contracts/journeys';
import { nodeIssues, stopsOnReply } from '../../src/contracts/journeys';

process.env.OWNVERO_CRM_DEV_PREVIEW = 'true';
delete process.env.DATABASE_URL;

const { db } = await import('../../src/server/db');
const { devPreviewTeam } = await import('../../src/server/dev-preview');
const { upsertContact } = await import('../../src/server/directory');
const { ingestMessages } = await import('../../src/server/crm/mailboxes');
const { listEvents } = await import('../../src/server/events');
const { deliverEvent } = await import('../../src/server/platform/modules');
const engine = await import('../../src/server/journeys/engine');
const flows = await import('../../src/server/journeys/flows');
const [admin, marketer] = devPreviewTeam();
after(async () => { await db.close(); });

function graph(enabled: boolean): FlowGraph {
  const position = { x: 0, y: 0 };
  return {
    nodes: [
      { id: 'start', type: 'start', position, config: enabled ? { stopOnReply: true } : {} },
      { id: 'wait', type: 'wait_for_event', position, config: { eventType: 'appointment.booked', filters: {}, amount: 1, unit: 'days' } },
      { id: 'tag', type: 'add_tag', position, config: { tags: ['should-not-run'] } },
    ],
    edges: [
      { id: 'a', source: 'start', target: 'wait', sourceHandle: 'next' },
      { id: 'b', source: 'wait', target: 'tag', sourceHandle: 'matched' },
      { id: 'c', source: 'wait', target: 'tag', sourceHandle: 'timeout' },
    ],
  };
}

async function setup(publisher: string, owner = publisher) {
  const email = randomUUID() + '@example.test';
  const { contact } = await upsertContact({ email, source: 'test', consent: 'opted_in', evidence: 'Test fixture' });
  const sender = randomUUID() + '@example.test';
  const mailbox = (await db.query<{ id: string }>(
    "INSERT INTO crm_mailboxes (user_id, provider, email, refresh_token_enc) VALUES ($1, 'google', $2, 'test') RETURNING id",
    [owner, sender])).rows[0].id;
  const flow = await flows.createFlow({ name: 'Reply exit', graph: graph(true), reentry: 'every_time' }, publisher);
  await flows.publishFlow(flow.id, publisher);
  const enrol = async () => {
    const { id } = await engine.enrol({ flowId: flow.id, contactId: contact.id, triggerType: 'manual' });
    assert.ok(id);
    return { enrolmentId: id, seq: 1 };
  };
  const reply = async (time = Date.now()) => {
    const threadId = 'private-thread-' + randomUUID();
    const common = { threadId, subject: 'private-subject', snippet: 'private-snippet' };
    await ingestMessages(mailbox, sender, [
      { ...common, from: sender, to: [email], providerId: randomUUID(), at: new Date(time - 1000).toISOString() },
      { ...common, from: email, to: [sender], providerId: 'private-id-' + randomUUID(), at: new Date(time).toISOString() },
    ]);
    const replies = await listEvents({ contactId: contact.id, types: ['email.replied'] }, owner);
    const event = replies.find(item => item.properties.threadId === threadId);
    assert.ok(event);
    return event;
  };
  return { mailbox, enrol, flow, reply, contact };
}

const deliver = (eventId: string) => deliverEvent({ lane: 'journeys', eventId });

test('a post-enrolment reply stops the pinned version once, cancelling pending work without disclosing a message', async () => {
  const { mailbox, enrol, flow, reply, contact } = await setup(admin.id);
  const step = await enrol();
  await engine.runStep(step, { attempt: 1 });
  const old = await reply(Date.now() - 60_000);
  await deliver(old.id);
  assert.equal((await flows.getEnrolment(step.enrolmentId)).status, 'waiting');
  await flows.updateFlow(flow.id, { graph: graph(false) }, admin.id);
  await flows.publishFlow(flow.id, admin.id);
  const event = await reply();
  await deliver(event.id);
  await deliver(event.id);
  await engine.runWaitTimeout(step);
  await engine.runStep(step, { attempt: 1 });
  const run = await flows.getEnrolment(step.enrolmentId);
  assert.equal(run.version, 1);
  assert.equal(run.status, 'exited');
  assert.equal(run.logs.filter(item => item.nodeType === 'exit').length, 1);
  assert.ok(!run.logs.some(item => item.status === 'waiting' || item.nodeId === 'tag'));
  assert.equal((await db.query('SELECT 1 FROM journey_event_waits WHERE enrolment_id = $1', [step.enrolmentId])).rows.length, 0);
  assert.equal((await db.query("SELECT 1 FROM jobs WHERE status = 'pending' AND dedupe_key LIKE $1", ['platform:journeys.%:' + step.enrolmentId + ':%'])).rows.length, 0);
  const shared = await listEvents({ contactId: contact.id });
  assert.equal(shared.filter(item => item.type === 'flow.completed' && item.properties.outcome === 'exited').length, 1);
  assert.equal(shared.filter(item => item.type === 'flow.enrolled').length, 1);
  assert.doesNotMatch(JSON.stringify({ run, shared }), /private-|email\.replied/);
  assert.ok(!JSON.stringify({ run, shared }).includes(mailbox));

  const optedOut = await enrol();
  await engine.runStep(optedOut, { attempt: 1 });
  await deliver((await reply()).id);
  assert.equal((await flows.getEnrolment(optedOut.enrolmentId)).status, 'waiting');
});

test('admin role alone and revoked membership cannot stop runs or expose a private reply', async () => {
  const { mailbox, enrol, reply, contact } = await setup(admin.id, marketer.id);
  const step = await enrol();
  await engine.runStep(step, { attempt: 1 });
  const before = await flows.getEnrolment(step.enrolmentId);
  const event = await reply();
  await deliver(event.id);
  assert.deepEqual(await flows.getEnrolment(step.enrolmentId), before);
  await db.query('INSERT INTO crm_mailbox_members (mailbox_id, user_id) VALUES ($1, $2)', [mailbox, admin.id]);
  const second = await reply();
  await db.query('DELETE FROM crm_mailbox_members WHERE mailbox_id = $1 AND user_id = $2', [mailbox, admin.id]);
  await deliver(second.id);
  assert.deepEqual(await flows.getEnrolment(step.enrolmentId), before);
  assert.deepEqual(await listEvents({ contactId: contact.id, types: ['email.replied'] }, admin.id), []);
  await db.query('INSERT INTO crm_mailbox_members (mailbox_id, user_id) VALUES ($1, $2)', [mailbox, admin.id]);
  await deliver((await reply()).id);
  assert.equal((await flows.getEnrolment(step.enrolmentId)).status, 'exited');
});

test('rollback restores opt-in, delayed delivery is caught before the next step and replay cannot affect a later run', async () => {
  const { flow, enrol, reply } = await setup(admin.id);
  assert.ok(stopsOnReply((await flows.duplicateFlow(flow.id, admin.id)).graph));
  await flows.updateFlow(flow.id, { graph: graph(false) }, admin.id);
  await flows.publishFlow(flow.id, admin.id);
  await flows.rollbackFlow(flow.id, { to: 1, expected: 2 }, admin.id);
  const version = await flows.getVersion(flow.id, 3);
  assert.ok(stopsOnReply(version.graph));
  assert.match((await engine.dryRun(version.graph, [], null)).steps[0].detail, /email reply/);
  assert.ok(nodeIssues({ ...version.graph.nodes[0], config: { stopOnReply: 'false' } }).length);
  const step = await enrol();
  const event = await reply();
  await engine.runStep(step, { attempt: 1 });
  assert.equal((await flows.getEnrolment(step.enrolmentId)).status, 'exited');
  const again = await enrol();
  await deliver(event.id);
  await engine.runStep(again, { attempt: 1 });
  assert.equal((await flows.getEnrolment(again.enrolmentId)).status, 'waiting');
});

test('revoking a connected mailbox blocks both queued delivery and pre-step checks', async () => {
  const { mailbox, enrol, reply } = await setup(marketer.id);
  const step = await enrol();
  const event = await reply();
  await db.query("UPDATE crm_mailboxes SET status = 'revoked' WHERE id = $1", [mailbox]);
  await deliver(event.id);
  await engine.runStep(step, { attempt: 1 });
  assert.equal((await flows.getEnrolment(step.enrolmentId)).status, 'waiting');
});

test('SEC-C03 a queued action and a fresh enrolment lose authority on publisher demotion', async () => {
  const scenario = await setup(marketer.id);
  const step = await scenario.enrol();
  await db.query("UPDATE users SET role = 'analyst' WHERE id = $1", [marketer.id]);
  try {
    await engine.runStep(step, { attempt: 1 });
    const stopped = await flows.getEnrolment(step.enrolmentId);
    assert.equal(stopped.status, 'failed');
    assert.match(stopped.error ?? '', /publisher/i);
    const next = await engine.enrol({ flowId: scenario.flow.id, contactId: scenario.contact.id, triggerType: 'manual' });
    assert.equal(next.id, null);
    assert.match(next.reason ?? '', /publisher/i);
  } finally {
    await db.query("UPDATE users SET role = 'marketer' WHERE id = $1", [marketer.id]);
  }
});

test('D08 competing manual entries cannot create overlapping active runs for one contact', async () => {
  const { flow, contact } = await setup(admin.id);
  const entries = await Promise.all(Array.from({ length: 5 }, () =>
    engine.enrol({ flowId: flow.id, contactId: contact.id, triggerType: 'manual' })));
  assert.equal(entries.filter(entry => entry.id).length, 1);
});

test('C14-04 reactivating a disabled publisher requires explicit republication before new enrolment', async () => {
  const { changeUser } = await import('../../src/server/auth');
  const { flow, contact } = await setup(marketer.id);
  await changeUser(marketer.id, { disabled: true });
  await changeUser(marketer.id, { disabled: false });
  const request = { flowId: flow.id, contactId: contact.id, triggerType: 'manual' };
  assert.match((await engine.enrol(request)).reason ?? '', /publisher/i);
  await flows.publishFlow(flow.id, marketer.id);
  assert.ok((await engine.enrol(request)).id);
});

test('C14-31 reassignment hides journey history and prevents both fresh and queued actions', async () => {
  const { enrol, contact, flow } = await setup(marketer.id);
  const step = await enrol();
  await db.query("INSERT INTO record_owners (object,record_id,owner_id) VALUES ('contact',$1,$2)", [contact.id, admin.id]);
  assert.deepEqual(await flows.listEnrolments({ flowId: flow.id, viewerId: marketer.id }), []);
  assert.equal((await flows.getFlow(flow.id, marketer.id)).counts.enrolled, 0);
  assert.equal((await flows.getFlow(flow.id, admin.id)).counts.enrolled, 1);
  assert.equal((await flows.listFlows({ viewerId: marketer.id })).find(row => row.id === flow.id)?.counts.enrolled, 0);
  await assert.rejects(flows.getEnrolment(step.enrolmentId, marketer.id), { status: 404 });
  await assert.rejects(engine.exitEnrolment(step.enrolmentId, marketer.name, marketer.id), { status: 404 });
  await engine.runStep(step, { attempt: 1 });
  assert.equal((await flows.getEnrolment(step.enrolmentId, admin.id)).status, 'failed');
  await assert.rejects(engine.replayEnrolment(step.enrolmentId, marketer), { status: 404 });
  assert.equal((await engine.replayFailed(flow.id, marketer)).replayed, 0);
  const next = await engine.enrol({ flowId: flow.id, contactId: contact.id, triggerType: 'manual' });
  assert.equal(next.id, null);
  assert.match(next.reason ?? '', /access/);
});
