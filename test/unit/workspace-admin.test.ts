import { test, after } from 'node:test';
import assert from 'node:assert/strict';

process.env.OWNVERO_CRM_DEV_PREVIEW = 'true';
delete process.env.DATABASE_URL;
const { db } = await import('../../src/server/db');
const { issueInvite, acceptInvite, exportPipeline, transferPipeline, workspaceAdminEndpoints } = await import('../../src/server/workspace-admin');
const { changeUser } = await import('../../src/server/auth');
const [admin, other] = (await import('../../src/server/dev-preview')).devPreviewTeam();
after(() => db.close());

test('F03 no role escalation, single-use invitations, replacement and stale session revocation', async () => {
  const request = { email: 'invited@example.test', role: 'analyst' };
  const accept = (code: string) => acceptInvite({ code, name: 'Colleague', password: 'only-for-a-local-test' });
  await assert.rejects(issueInvite(other.id, request), /administrator/);
  await assert.rejects(issueInvite(admin.id, { ...request, role: 'admin' }));
  const old = await issueInvite(admin.id, request);
  const next = await issueInvite(admin.id, request);
  await assert.rejects(accept(old.code), /unavailable/);
  const result = await Promise.allSettled([accept(next.code), accept(next.code)]);
  assert.equal(result.filter(r => r.status === 'fulfilled').length, 1);
  const { rows: [member] } = await db.query('SELECT id,role FROM users WHERE email=$1', [request.email]);
  assert.equal(member.role, 'analyst');
  await db.query("INSERT INTO sessions(token_hash,user_id,expires_at) VALUES ('old',$1,now()+interval '5 minutes')", [member.id]);
  await changeUser(member.id, { role: 'admin' });
  assert.equal((await db.query("SELECT 1 FROM sessions WHERE token_hash='old'")).rows.length, 0);
  const third = await issueInvite(member.id, { ...request, email: 'pending@example.test' });
  await changeUser(member.id, { disabled: true });
  await changeUser(member.id, { disabled: false });
  await assert.rejects(accept(third.code), /unavailable/);
});

test('F07 selective pipeline snapshot excludes records, remaps keys and rejects conflicts and unknown properties', async () => {
  const source = (await db.query('SELECT id FROM pipelines WHERE is_default')).rows[0].id;
  await assert.rejects(exportPipeline(other.id, source), /administrator/);
  const snapshot = await exportPipeline(admin.id, source);
  assert.doesNotMatch(JSON.stringify(snapshot), /"id"|"openDeals"|@/);
  const plan = { snapshot: { ...snapshot, name: 'Copy of sales' }, apply: false };
  await assert.rejects(transferPipeline(admin.id, { ...plan, snapshot: { ...snapshot, contacts: [] } }));
  const preview = await transferPipeline(admin.id, plan);
  assert.equal(preview.status, 'ready');
  await assert.rejects(transferPipeline(admin.id, { ...plan, apply: true, fingerprint: 'stale' }), /Review/);
  const commit = () => transferPipeline(admin.id, { ...plan, apply: true, fingerprint: preview.fingerprint });
  const results = await Promise.all([commit(), commit()]);
  assert.deepEqual(results.map(r => r.status).sort(), ['created','unchanged']);
  await assert.rejects(transferPipeline(admin.id, { ...plan, snapshot: { ...plan.snapshot, currency: 'JPY' } }), /different/);
  const { rows } = await db.query('SELECT id FROM pipelines WHERE name=$1', [plan.snapshot.name]);
  assert.equal(rows.length, 1);
  assert.notEqual(rows[0].id, source);
  assert.deepEqual(await exportPipeline(admin.id, rows[0].id), plan.snapshot);
});

test('F02 workspace shortcuts deny private credentials, alternate paths and cross-user removal', async () => {
  const request = (method: string, path: string, body?: unknown, user = admin) => {
    const item = workspaceAdminEndpoints.find(r => r.path.test(path) && r.method === method)!;
    assert.equal(item.role, 'admin');
    return item.handler({ user, params: item.path.exec(path)!.slice(1), query: new URLSearchParams(),
      request: new Request('https://local.test', { method, body: JSON.stringify(body) }) });
  };
  const path = 'settings/workspaces/links';
  for (const origin of ['http://client.test','https://admin@client.test','https://client.test/callback?secret=abc']) {
    await assert.rejects(request('POST', path, { label: 'Customer', origin }));
  }
  const link = await request('POST', path, { label: 'Customer', origin: 'https://client.test' }) as { id: string };
  const second = (await db.query("INSERT INTO users(email,name,role,password_hash) VALUES ('agency@example.test','Agency','admin','invalid') RETURNING id")).rows[0];
  await assert.rejects(request('DELETE', path + '/' + link.id, undefined, { ...admin, id: second.id }), /not found/);
  await request('DELETE', path + '/' + link.id);
});
