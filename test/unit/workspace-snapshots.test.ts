// F07 exports are constrained projections. Only the source selectors carry tenant IDs.
import { after, test } from 'node:test';
import assert from 'node:assert/strict';

process.env.OWNVERO_CRM_DEV_PREVIEW = 'true';
delete process.env.DATABASE_URL;
const { db } = await import('../../src/server/db');
const { workspaceAdminEndpoints, exportPipeline } = await import('../../src/server/workspace-admin');
const [admin, other] = (await import('../../src/server/dev-preview')).devPreviewTeam();
after(() => db.close());

async function request(suffix: string, body?: unknown, user = admin) {
  const path = 'settings/workspaces/snapshots' + suffix;
  const method = body ? 'POST' : 'GET';
  const item = workspaceAdminEndpoints.find(r => r.path.test(path) && r.method === method)!;
  assert.ok(item);
  assert.equal(item.role, 'admin');
  return item.handler({
    user, params: [], query: new URLSearchParams(),
    request: new Request('https://local.test/' + path, { method, body: JSON.stringify(body) })
  });
}

test('F07-02 no client IDs, labels, field aliases, contacts, text, links or secrets in either export format', async () => {
  const pipeline = (await db.query("UPDATE pipelines SET name='Secret client' WHERE is_default RETURNING id")).rows[0].id;
  await db.query("UPDATE pipeline_stages SET name='alice@example.test' WHERE pipeline_id=$1 AND position=0", [pipeline]);
  const legacy = await exportPipeline(admin.id, pipeline);
  assert.doesNotMatch(JSON.stringify(legacy), /Secret|alice|@/);
  const form = (await db.query(`INSERT INTO forms(name,fields,settings) VALUES ('PRIVATE',$1,$2) RETURNING id`,
    [JSON.stringify([{ key: 'private_key', label: 'PRIVATE', type: 'email', mapsTo: 'email', required: true, defaultValue: 'alice@test.invalid' },
    { key: 'passcode', label: 'PRIVATE', type: 'text', mapsTo: 'custom:secret', required: false }]), JSON.stringify({ tags: ['PRIVATE'] })])).rows[0].id;
  await assert.rejects(request('/export', { pipeline, form }, other), /administrator/);
  const snapshot = await request('/export', { pipeline, form }) as { version: number; assets: Record<string, unknown> };
  assert.equal(snapshot.version, 2);
  assert.doesNotMatch(JSON.stringify(snapshot), /secret|alice|private|passcode|@|[a-f0-9]{8}-/i);
  const plan = { snapshot, select: ['pipeline', 'form'], apply: false };
  await assert.rejects(request('/deploy', { ...plan, snapshot: { ...snapshot, token: 'PRIVATE' } }));
  await assert.rejects(request('/deploy', { ...plan, select: ['flow'] }));
  await assert.rejects(request('/deploy', { ...plan, snapshot: { ...snapshot, assets: { ...snapshot.assets, page: 'PRIVATE' } } }));
  const preview = await request('/deploy', plan) as { fingerprint: string };
  await assert.rejects(request('/deploy', { ...plan, select: ['form'], apply: true, fingerprint: preview.fingerprint }), /Review/);
  const apply = () => request('/deploy', { ...plan, apply: true, fingerprint: preview.fingerprint }) as Promise<{ status: string; id: string }>;
  const copies = await Promise.all([apply(), apply()]);
  assert.deepEqual(copies.map(c => c.status).sort(), ['created', 'unchanged']);
  const id = copies[0].id;
  const created = (await db.query("SELECT id,status,fields FROM forms WHERE name LIKE 'Snapshot %'")).rows[0];
  assert.notEqual(created.id, form);
  assert.equal(created.status, 'draft');
  assert.equal(created.fields[1].mapsTo, 'none');
  await assert.rejects(request('/rollback', { id }, other), /administrator/);
  await db.query("UPDATE forms SET name='Edited' WHERE id=$1", [created.id]);
  await assert.rejects(request('/rollback', { id }), /changed/);
  await assert.rejects(apply(), /changed/);
  assert.equal((await db.query("SELECT id FROM pipelines WHERE name LIKE 'Snapshot %' AND archived_at IS NULL")).rows.length, 1);
});

test('F07-03 selected funnel remaps draft pages and form, rollback restores layout and archives only its copies', async () => {
  const funnel = (await db.query('SELECT id FROM funnels LIMIT 1')).rows[0].id;
  const form = (await db.query("SELECT id FROM forms WHERE status='published' LIMIT 1")).rows[0].id;
  const snapshot = await request('/export', { funnel, form, overview: true });
  const plan = { snapshot, select: ['funnel', 'form', 'overview'], apply: false };
  const previous = { order: ['pipeline', 'leads'], hidden: ['email'] };
  const stale = await request('/deploy', plan) as { fingerprint: string };
  await db.query("INSERT INTO user_preferences(user_id,key,value) VALUES ($1,'overview',$2) ON CONFLICT(user_id,key) DO UPDATE SET value=EXCLUDED.value",
    [admin.id, JSON.stringify(previous)]);
  await assert.rejects(request('/deploy', { ...plan, apply: true, fingerprint: stale.fingerprint }), /Review/);
  const preview = await request('/deploy', plan) as { fingerprint: string };
  const { id } = await request('/deploy', { ...plan, apply: true, fingerprint: preview.fingerprint }) as { id: string };
  const pages = (await db.query(`SELECT p.id,p.status,d.source FROM funnels f JOIN funnel_steps s ON s.funnel_id=f.id
    JOIN landing_pages p ON p.id=s.page_id JOIN designs d ON d.id=p.design_id WHERE f.name LIKE 'Snapshot %'`)).rows;
  assert.equal(pages.length, 3);
  assert.ok(pages.every(p => p.status === 'draft'));
  assert.equal(new Set(pages.map(p => p.id)).size, 3);
  const incoming = (await db.query("SELECT id FROM forms WHERE name LIKE 'Snapshot %' AND status='draft'")).rows[0];
  assert.ok(pages.some(p => p.source.includes(incoming.id)));
  await request('/rollback', { id });
  assert.equal((await db.query("SELECT id FROM landing_pages WHERE status='archived' AND id=ANY($1::uuid[])", [pages.map(p => p.id)])).rows.length, 3);
  assert.equal((await db.query("SELECT status FROM funnels WHERE id=$1", [funnel])).rows[0].status, 'active');
  assert.deepEqual((await db.query("SELECT value FROM user_preferences WHERE user_id=$1 AND key='overview'", [admin.id])).rows[0].value, previous);
  await assert.rejects(request('/rollback', { id }));
  await assert.rejects(request('/deploy', { ...plan, apply: true, fingerprint: preview.fingerprint }), /Review/);
  const { history } = await request('') as { history: { id: string; rolledBack: string | null }[] };
  assert.ok(history.find(h => h.id === id)?.rolledBack);
});

test('F07-04 only bundled email and workflow keys recreate local editable drafts', async () => {
  const output = await request('') as { options: Record<string, { id: string }[]> };
  const snapshot = await request('/export', { email: output.options.email[0].id, flow: output.options.flow[0].id });
  const plan = { snapshot, select: ['flow', 'email'], apply: false };
  const preview = await request('/deploy', plan) as { fingerprint: string };
  const { id } = await request('/deploy', { ...plan, apply: true, fingerprint: preview.fingerprint }) as { id: string };
  const email = (await db.query("SELECT html,status FROM designs WHERE name LIKE 'Snapshot %' AND kind='email'")).rows[0];
  assert.ok(email.html.length > 200);
  assert.equal(email.status, 'draft');
  assert.equal((await db.query("SELECT status FROM journey_flows WHERE name LIKE 'Snapshot %'")).rows[0].status, 'draft');
  await request('/rollback', { id });
});
