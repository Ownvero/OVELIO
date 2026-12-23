import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import type { User } from '../../src/contracts';
import type { Prospect, ProspectPage } from '../../src/contracts/prospects';

process.env.OWNVERO_CRM_DEV_PREVIEW = 'true';
delete process.env.DATABASE_URL;
const { db } = await import('../../src/server/db');
const { crmModule } = await import('../../src/server/crm/module');
const { searchCompanies } = await import('../../src/server/directory');
const { devPreviewContacts } = await import('../../src/server/dev-preview');
after(async () => { await db.close(); });

const dev: User = { id: '00000000-0000-4000-8000-000000000001', email: 'dev@ownvero-crm.test', name: 'Developer Test', role: 'admin' };
const maya: User = { id: '00000000-0000-4000-8000-000000000002', email: 'maya@ownvero-crm.test', name: 'Maya Chen', role: 'marketer' };
const evidence = { source: 'licensed', reference: 'Directory licence 182', rights: 'The licence permits internal CRM storage.', confirmed: true };
const company = { name: 'Copper Studio', domain: 'WWW.COPPER.EXAMPLE', city: 'London', country: 'GB', industry: 'Media', ...evidence };
async function call<T = Prospect>(path: string, body?: unknown, user: User = dev) {
  const method = body === undefined ? 'GET' : 'POST';
  const url = new URL('http://localhost/crm/prospects' + path);
  const route = url.pathname.slice(1);
  const entry = crmModule.endpoints.find(item => item.method === method && item.path.test(route));
  assert.ok(entry, route);
  assert.equal(entry.role, 'marketer');
  const request = new Request(url, { method, body: JSON.stringify(body) });
  return await entry.handler({ request, user, params: entry.path.exec(route)!.slice(1), query: url.searchParams }) as T;
}
const action = (record: Prospect, name: string, user = dev) =>
  call('/' + record.id + '/' + name, { version: record.version, confirm: true }, user);

test('F18-01 a reviewed company can be found, enriched and imported exactly once without changing consent or creating people', async () => {
  await db.query('SELECT 1');
  const people = structuredClone(devPreviewContacts());
  const created = await call('', company);
  assert.equal(created.domain, 'copper.example');
  assert.equal(created.status, 'ready');
  const edited = await call('/' + created.id + '/enrich', { ...evidence, version: 1, industry: 'Audio', country: 'GB', city: 'Leeds' });
  assert.equal(edited.version, 2);
  await assert.rejects(action(created, 'import'), { status: 409 });
  const result = await call<ProspectPage>('?q=studio&industry=audio&country=gb&status=ready');
  assert.equal(result.total, 1);
  assert.equal(result.items[0].city, 'Leeds');
  assert.equal(result.items[0].evidence.length, 2);
  assert.equal((await call<ProspectPage>('?industry=Media')).total, 0);
  const attempts = await Promise.allSettled([action(edited, 'import'), action(edited, 'import')]);
  assert.ok(attempts.some(item => item.status === 'fulfilled'));
  const imported = await action(edited, 'import');
  assert.equal(imported.status, 'imported');
  const matches = await searchCompanies('Copper Studio');
  assert.equal(matches.length, 1);
  assert.equal(imported.companyId, matches[0].id);
  assert.equal(matches[0].website, 'https://copper.example');
  assert.equal(matches[0].city, 'Leeds');
  assert.deepEqual(devPreviewContacts(), people);
});

test('F18-02 reject missing rights, personal data, unsafe domains and unreviewed changes', async () => {
  for (const change of [
    { reference: '' }, { rights: '' }, { confirmed: false }, { source: 'scraped' }, { domain: '127.0.0.1' },
    { domain: 'https://co.example' }, { domain: 'localhost' }, { email: 'person@example.test' },
    { reference: 'person@example.test' }, { name: 'A name +44 7700 900124' }, { reference: 'https://co.example?token=x' },
  ]) {
    await assert.rejects(call('', { ...company, domain: 'reject.example', ...change }), { name: 'ZodError' });
  }
  const existing = await call('', { ...company, domain: 'blocked.example', name: 'Blocked Ltd' });
  await assert.rejects(call('/' + existing.id + '/import', { version: existing.version }), /confirm/);
  const blocked = await action(existing, 'suppress');
  assert.equal(blocked.status, 'suppressed');
  await assert.rejects(action(blocked, 'import'), { status: 409 });
  await assert.rejects(call('', { ...company, domain: 'www.BLOCKED.example' }, maya), { status: 409 });
  assert.equal((await searchCompanies('Blocked Ltd')).length, 0);
});

test('F18-03 members cannot inspect another curator’s prospects, override company ownership or act after revocation', async () => {
  const item = await call('', { ...company, name: 'Northbridge Studio', domain: 'northbridge.example' }, maya);
  assert.equal((await call<ProspectPage>('?q=northbridge')).total, 0);
  await assert.rejects(action(item, 'import'), { status: 404 });
  await assert.rejects(action(item, 'suppress'), { status: 404 });
  await assert.rejects(action(item, 'import', maya), { status: 403 });
  await db.query('UPDATE users SET disabled_at = now() WHERE id = $1', [maya.id]);
  try {
    await assert.rejects(call('', undefined, maya), { status: 403 });
    await assert.rejects(action(item, 'suppress', maya), { status: 403 });
  } finally {
    await db.query('UPDATE users SET disabled_at = NULL WHERE id = $1', [maya.id]);
  }
});

test('F18-04 an uncertain write permits read-only reconciliation and never retries a create', async () => {
  const item = await call('', { ...company, name: 'Unconfirmed Ltd', domain: 'uncertain.example' });
  await db.query("UPDATE crm_prospects SET status = 'unconfirmed' WHERE id = $1", [item.id]);
  await assert.rejects(action(item, 'import'), { status: 409 });
  await assert.rejects(action(item, 'check'), { status: 409 });
  assert.equal((await searchCompanies(item.name)).length, 0);
  const { createCompany } = await import('../../src/server/directory');
  const actual = await createCompany({ name: item.name, website: 'https://www.uncertain.example' });
  assert.equal((await action(item, 'check')).companyId, actual.id);
  assert.equal((await searchCompanies(item.name)).length, 1);
});

test('F18-06 Ownvero Leads shortlist keeps only reviewed company facts, dated source origins and no contact data', async () => {
  const { parseOwnveroLeads } = await import('../../src/components/crm/ownvero-leads-file');
  const { default: Papa } = await import('papaparse');
  const company = {
    lead_id: 'private-identifier', company: 'Forest Studio', website: 'https://www.forest.example/team?q=private',
    name: '', role: '', sector: 'Design', location: 'UK', source_url: 'https://forest.example/private',
    record_sources_json: JSON.stringify([{ date: '2023-10-04', url: 'https://forest.example/team/private?contact=private', source_ids: ['private'] }]),
    company_email: 'info@forest.example', company_phone: '+44 7700 900123', contact_evidence_json: 'private',
  };
  const csv = '\uFEFF' + Papa.unparse([
    company, { ...company, name: 'A Person' }, { ...company, record_sources_json: 'broken' },
    { ...company, website: 'javascript:alert(1)' }, { ...company, role: 'Designer' }, company,
    { ...company, record_sources_json: JSON.stringify([{ date: '2026-02-29', url: 'https://forest.example' }]) },
  ]);
  const result = parseOwnveroLeads(csv);
  assert.deepEqual(result, { skipped: 6, items: [{
    name: 'Forest Studio', domain: 'forest.example', industry: 'Design', reference: 'https://forest.example · observed 2023-10-04',
  }] });
  assert.throws(() => parseOwnveroLeads('company,website,name,review_status\nForest,https://forest.example,,accepted'), /shortlist/);
  assert.throws(() => parseOwnveroLeads(Papa.unparse([{ ...company, suppressed: 'yes' }])), /shortlist/);
});

test('F18-08 a valid observed date survives the API privacy check without admitting phone numbers or paths', async () => {
  const sourced = { ...company, source: 'ownvero_leads', domain: 'source.example' };
  for (const reference of ['+44 7700 900123', 'https://source.example/me · observed 2024-03-21',
    'https://source.example · observed 2024-02-31', 'https://source.example · observed 2120-01-01']) {
    await assert.rejects(call('', { ...sourced, reference }), { name: 'ZodError' });
  }
  const reference = 'https://source.example · observed 2024-03-21';
  assert.equal((await call('', { ...sourced, reference })).evidence[0].reference, reference);
});
