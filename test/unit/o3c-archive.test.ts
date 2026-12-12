import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { createListmonk } from '../../src/server/listmonk';
import { newsletterView } from '../../src/server/studio/public-archive';

const uuid = '00000000-0000-4000-8000-000000000001';
const subscriber = '00000000-0000-4000-8000-000000000002';
const personal = `/campaign/${uuid}/${subscriber}`;
const url = 'https://engine.example';
const reply = (data: unknown) => Response.json({ data });

function fixture(historical = false) {
  const item = { id: 3, uuid, name: 'Internal name', subject: 'Unrendered subject', type: 'regular',
    archive: true, archive_slug: 'spring', status: 'scheduled', sent: 0 };
  const state = { enabled: true, outage: false, hiddenPage: false, idReads: 0, historyReads: 0, views: [] as string[] };
  const engine = createListmonk({ url, username: 'service', password: 'fixture', fetch: async (input, init) => {
    const { pathname, searchParams } = new URL(String(input));
    assert.equal(init?.cache, 'no-store');
    assert.equal(init?.redirect, 'error');
    if (state.outage) return new Response('upstream error details', { status: 500 });
    const page = Number(searchParams.get('page'));
    if (pathname === '/api/settings') return reply({ 'app.enable_public_archive': state.enabled });
    if (pathname === '/api/campaigns') {
      assert.equal(searchParams.get('status'), 'finished');
      assert.equal(searchParams.get('no_body'), 'true');
      if (historical && page < 5) {
        return reply({ results: [{ ...item, uuid: subscriber, id: 4, archive: false }], total: 201, per_page: 50 });
      }
      if (page === 5) state.historyReads++;
      // Deliberately ignore the status filter. Independently enforce the live result.
      return reply({ results: [item], total: historical ? 201 : 1, per_page: 50 });
    }
    if (pathname === '/api/campaigns/3') {
      state.idReads++;
      return reply(item);
    }
    const headers = new Headers(init?.headers);
    assert.equal(headers.get('authorization'), null);
    assert.equal(headers.get('cookie'), null);
    if (pathname === '/api/public/archive') {
      if (state.hiddenPage && page === 1) return reply({ results: [{ uuid: subscriber, subject: 'Hidden' }], total: 21 });
      return reply({ results: page === (state.hiddenPage ? 2 : 1) ? [{ uuid, subject: 'Public <headline>' }] : [], total: 1 });
    }
    assert.ok(pathname === '/archive/' + uuid || pathname === personal);
    assert.equal(searchParams.size, 0);
    state.views.push(pathname);
    return new Response('<article>Newsletter body</article>', {
      headers: { 'Content-Type': 'text/html', 'Set-Cookie': 'engine=private' },
    });
  } });
  const get = (path: string) => newsletterView(new Request('https://app.example' + path, {
    headers: { Authorization: 'Bearer private', Cookie: 'session=private' },
  }), engine);
  return { get, item, state };
}

test('C13 scheduled, partial and zero-send campaigns have no public or subscriber web view', async () => {
  const { item, get, state } = fixture();
  for (const [status, sent] of [['draft', 0], ['scheduled', 0], ['running', 1], ['paused', 1],
    ['cancelled', 1], ['finished', 0], ['finished', -1], ['finished', '1'], ['finished', null]] as const) {
    Object.assign(item, { status, sent });
    for (const path of ['/archive/spring', '/archive/latest', '/archive/' + uuid, personal]) {
      assert.equal((await get(path)).status, 404, status + ' ' + path);
    }
    const page = await get('/archive');
    assert.equal(page.status, 200);
    assert.doesNotMatch(await page.text(), /headline|spring|Internal name/);
  }
  assert.deepEqual(state.views, []);
});

test('C13 true completion, archive withdrawal, private browser links, disabled settings and outages', async () => {
  const { item, get, state } = fixture();
  Object.assign(item, { status: 'finished', sent: 1 });
  const html = await (await get('/archive')).text();
  assert.match(html, /href="\/archive\/spring">Public &lt;headline&gt;/);
  assert.doesNotMatch(html, /Internal name|Unrendered/);
  for (const path of ['/archive/spring?token=discard', '/archive/' + uuid, '/archive/latest', personal]) {
    const result = await get(path);
    assert.equal(result.status, 200);
    assert.equal(result.headers.get('set-cookie'), null);
    assert.equal(result.headers.get('cache-control'), 'private, no-store');
    assert.match(result.headers.get('content-security-policy')!, /sandbox/);
    assert.match(await result.text(), /Newsletter body/);
  }
  assert.deepEqual(state.views, [...Array(3).fill('/archive/' + uuid), personal]);
  item.archive = false;
  assert.equal((await get('/archive/spring')).status, 404);
  assert.equal((await get(personal)).status, 200);
  item.archive = true;
  state.enabled = false;
  for (const path of ['/archive', '/archive/latest', '/archive/spring', '/archive/' + uuid]) {
    assert.equal((await get(path)).status, 404);
  }
  state.outage = true;
  const failure = await get('/archive/spring');
  assert.equal(failure.status, 503);
  assert.doesNotMatch(await failure.text(), /upstream error details/);
});

test('C13 old URLs use a single-flight ID index but re-check permission and identity on every hit', async () => {
  const { item, state, get } = fixture(true);
  Object.assign(item, { status: 'finished', sent: 1 });
  const misses = await Promise.all(Array.from({ length: 6 }, (_, i) => get('/archive/missing-' + i)));
  assert.ok(misses.every(r => r.status === 404));
  assert.equal(state.historyReads, 1);
  assert.equal(state.idReads, 0);
  assert.equal((await get('/archive?page=99999')).status, 404);
  for (const path of ['/archive/spring', '/archive/' + uuid, '/archive/latest', personal]) {
    assert.equal((await get(path)).status, 200);
  }
  assert.equal(state.idReads, 4);
  item.archive_slug = 'new-name';
  assert.equal((await get('/archive/spring')).status, 404);
  item.archive = false;
  assert.equal((await get('/archive/' + uuid)).status, 404);
  assert.equal((await get('/archive/latest')).status, 404);
  assert.doesNotMatch(await (await get('/archive')).text(), /headline/);
  item.sent = 0;
  assert.equal((await get(personal)).status, 404);
  assert.equal(state.historyReads, 1);
});

test('C13 latest skips ineligible rows and a sparse page links to the next page', async () => {
  const { item, state, get } = fixture();
  Object.assign(item, { status: 'finished', sent: 1 });
  state.hiddenPage = true;
  const page = await (await get('/archive')).text();
  assert.doesNotMatch(page, /Hidden|No published newsletters yet/);
  assert.match(page, /Older newsletters/);
  assert.match(await (await get('/archive?page=2')).text(), /headline/);
  assert.equal((await get('/archive/latest')).status, 200);
});

test('C13 deployment gates all web views, preserving only allowed Listmonk assets and tracking paths', () => {
  const file = readFileSync('deploy/Caddyfile', 'utf8');
  const listmonk = new RegExp(file.match(/path_regexp listmonk (\S+)/)![1]);
  const gated = new RegExp(file.match(/path_regexp newsletterViews (\S+)/)![1]);
  assert.match(file, /handle @newsletterViews \{\s*reverse_proxy app:3000 \{\s*header_up -Authorization\s*header_up -Cookie/);
  for (const path of ['/archive', '/archive/latest', '/archive/spring', '/archive/' + uuid, personal]) {
    assert.ok(gated.test(path));
    assert.ok(!listmonk.test(path));
  }
  for (const path of ['/archive.xml', '/api/public/archive', '/archive/', '/archive/%2Fspring', personal + '/']) {
    assert.ok(!listmonk.test(path));
  }
  for (const path of [personal + '/px.png', '/public/custom.css', '/public/static/app.css', '/uploads/image.png',
    `/subscription/${uuid}/${subscriber}`, `/link/${uuid}/${subscriber}/${uuid}`]) {
    assert.ok(listmonk.test(path));
  }
});
