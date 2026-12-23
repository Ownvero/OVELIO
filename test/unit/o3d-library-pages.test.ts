import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import type { Page } from '../../src/contracts';
import type { FormSummary, LandingPageSummary } from '../../src/contracts/sites';

process.env.OWNVERO_CRM_DEV_PREVIEW = 'true';
delete process.env.DATABASE_URL;

const { db } = await import('../../src/server/db');
const { sitesModule } = await import('../../src/server/sites/module');
const { listPages, pageLibrary } = await import('../../src/server/sites/pages');
const { listForms, formLibrary } = await import('../../src/server/sites/forms');
const user = { id: '00000000-0000-4000-8000-000000000001', email: 'dev@ownvero-crm.test', name: 'Developer Test', role: 'admin' as const };

async function read<T>(path: string): Promise<Page<T>> {
  const url = new URL('http://localhost/' + path);
  const entry = sitesModule.endpoints.find(item => item.method === 'GET' && item.path.test(url.pathname.slice(1)));
  assert.ok(entry);
  return await entry.handler({ request: new Request(url), params: [], query: url.searchParams, user }) as Page<T>;
}

before(async () => {
  await db.query(`WITH made AS (
    INSERT INTO designs (name, kind, updated_at, version)
      SELECT 'O3D series ' || lpad(i::text, 3, '0'), 'page', now() - i * interval '1 minute', 2 FROM generate_series(1, 503) i
      RETURNING id, name, updated_at)
    INSERT INTO landing_pages (name, slug, design_id, published_version, status, updated_at)
    SELECT name, 'series-' || right(name,3), id, CASE WHEN right(name,3) >= '501' THEN 1 ELSE 2 END,
      CASE WHEN right(name,3) = '503' THEN 'archived' ELSE 'published' END, updated_at FROM made`);
  await db.query(`WITH domain AS (
      INSERT INTO site_domains (hostname, kind, verification_token) VALUES ('library.example.test', 'custom', 'fixture') RETURNING id
    ) UPDATE landing_pages SET domain_id = domain.id FROM domain WHERE slug = 'series-502'`);
  await db.query(`INSERT INTO events (type, entity_type, entity_id, visitor_id, occurred_at)
    SELECT e.kind, 'page', p.id::text, e.visitor, now() - e.days * interval '1 day'
    FROM (VALUES ('501','page.viewed','one',0), ('501','page.viewed','one',0), ('501','page.viewed','two',0),
      ('501','page.converted','one',0), ('502','page.viewed','three',0), ('502','page.converted','three',0),
      ('502','page.converted','three',0), ('502','page.converted','old',40)) e(suffix,kind,visitor,days)
    JOIN landing_pages p ON p.slug = 'series-' || e.suffix`);
  await db.query(`INSERT INTO forms (name, fields, description, status, updated_at)
    SELECT 'O3D series ' || lpad(i::text, 3, '0'), '[{"key":"email"}]', CASE WHEN i=502 THEN 'Budget 20%_off' ELSE '' END,
      CASE WHEN i=503 THEN 'archived' ELSE 'draft' END, now() - i * interval '1 minute' FROM generate_series(1, 503) i`);
  await db.query(`INSERT INTO form_submissions (form_id, status, created_at)
    SELECT id, v.status, now() - v.days * interval '1 day'
    FROM (VALUES ('501','accepted',3), ('501','accepted',2), ('502','accepted',1), ('502','spam',0)) v(suffix,status,days)
    JOIN forms f ON f.name = 'O3D series ' || v.suffix`);
});
after(async () => { await db.close(); });

test('O3D-25 library pages search all records, unpublished edits and full public addresses before slicing', async () => {
  const legacy = await listPages({ q: 'O3D series' });
  assert.equal(legacy.length, 500);
  const result = await read<LandingPageSummary>('sites/pages?q=o3d+series&limit=25&page=21');
  assert.equal(result.total, 502);
  assert.deepEqual(result.items.map(item => item.slug), ['series-501', 'series-502']);
  assert.equal((await read<LandingPageSummary>('sites/pages?q=HTTPS://LIBRARY.EXAMPLE.TEST/series-502')).items[0].id, result.items[1].id);
  assert.equal((await read<LandingPageSummary>('sites/pages?q=/s/series-501')).items[0].id, result.items[0].id);
  const changes = await read<LandingPageSummary>('sites/pages?q=series&status=changes&limit=1&page=2');
  assert.equal(changes.total, 2);
  assert.equal(changes.items[0].slug, 'series-502');
  assert.equal(changes.items[0].hasDraftChanges, true);
  const empty = await read<LandingPageSummary>('sites/pages?status=draft&q=O3D+series&page=90');
  assert.deepEqual(empty, { total: 0, items: [], page: 1, limit: 500 });
  assert.equal((await pageLibrary({ q: 'series', status: 'archived' })).total, 1);
});

test('O3D-25 metric orders cover the whole result, preserve unique visitor rates, and break ties consistently', async () => {
  const top = await read<LandingPageSummary>('sites/pages?q=series&limit=1&sort=views');
  assert.equal(top.total, 502);
  assert.equal(top.items[0].slug, 'series-501');
  assert.equal(top.items[0].views, 3);
  assert.equal(top.items[0].visitors, 2);
  assert.equal(top.items[0].conversionRate, 50);
  const rate = await pageLibrary({ q: 'series', sort: 'rate', limit: 1 });
  assert.equal(rate.items[0].slug, 'series-502');
  assert.equal(rate.items[0].conversionRate, 100);
  assert.equal(rate.items[0].conversions, 1);
  const tie = await pageLibrary({ q: 'series', sort: 'conversions', limit: 1, page: 2 });
  assert.equal(tie.items[0].slug, 'series-502');
  assert.deepEqual((await pageLibrary({ q: 'series', sort: 'rate', limit: 1, page: 2 })).items, top.items);
});

test('O3D-26 forms sort across pages, search descriptions literally, and recover from stale bookmarks', async () => {
  assert.equal((await listForms({ q: 'O3D series' })).length, 500);
  const last = await read<FormSummary>('sites/forms?q=O3D+series&sort=name&status=draft&page=99999&limit=25');
  assert.equal(last.total, 502);
  assert.equal(last.page, 21);
  assert.equal(last.limit, 25);
  assert.deepEqual(last.items.map(item => item.name), ['O3D series 501', 'O3D series 502']);
  const ordered = await read<FormSummary>('sites/forms?q=series&sort=submissions&limit=1');
  assert.equal(ordered.items[0].submissions, 2);
  assert.equal(ordered.items[0].fieldCount, 1);
  assert.equal(ordered.items[0].name, 'O3D series 501');
  const recent = await formLibrary({ q: 'series', sort: 'latest', limit: 1 });
  assert.equal(recent.items[0].name, 'O3D series 502');
  assert.equal(recent.items[0].submissions, 1);
  assert.deepEqual((await formLibrary({ q: '%_OFF' })).items, recent.items);
  assert.equal((await formLibrary({ status: 'archived', q: 'series' })).total, 1);
});

test('O3D-26 invalid pagination and resource-specific sort or status are rejected', async () => {
  for (const input of ['pages?limit=501', 'forms?limit=0', 'pages?page=0', 'forms?page=1.5', 'pages?sort=latest', 'forms?status=changes']) {
    await assert.rejects(read('sites/' + input), { name: 'ZodError' });
  }
});
