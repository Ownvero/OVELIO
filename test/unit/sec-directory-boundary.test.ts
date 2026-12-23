import assert from 'node:assert/strict';
import { after, test } from 'node:test';

process.env.OWNVERO_CRM_DEV_PREVIEW = 'true';
delete process.env.DATABASE_URL;
const { db } = await import('../../src/server/db');
const { devPreviewTeam } = await import('../../src/server/dev-preview');
const { recordBoundary } = await import('../../src/server/record-boundary');
const { recordViewer, withRecordViewer } = await import('../../src/server/record-viewer');
const { route } = await import('../../src/server/insights/access');
const { searchContacts, getContacts, upsertContact, getContact } = await import('../../src/server/directory');
const { sendEmail, setMailTransport } = await import('../../src/server/mailer');
const { audienceEndpoints } = await import('../../src/server/routes/audience');
const [admin, rep] = devPreviewTeam();
const denied = { status: 403 };

after(async () => { setMailTransport(undefined); await db.close(); });
const assign = (id: number, user: string) => db.query(
  "INSERT INTO record_owners(object,record_id,owner_id) VALUES ('contact',$1,$2) ON CONFLICT (object,record_id) DO UPDATE SET owner_id=excluded.owner_id", [id,user]);
const create = async (key: string) => (await upsertContact({
  email: key + '@example.test', consent: 'opted_in', evidence: 'Synthetic fixture', source: 'test',
})).contact;

test('C14-38 a cold authenticated request seeds the preview before consulting record ownership', { timeout: 60_000 }, async () => {
  const parties = await Promise.all([admin, rep].map(actor =>
    recordBoundary(actor, 'GET', 'contacts', async () => {
      assert.equal(recordViewer()?.id, actor.id);
      assert.ok((await searchContacts('')).length > 0);
      return (await db.query('SELECT id FROM users WHERE id=$1', [actor.id])).rows[0].id;
    })));
  assert.deepEqual(parties, [admin.id, rep.id]);
  assert.equal(recordViewer(), undefined);
});

test('C14-32 nested identities, directory search, detail, notes and conflicting email upserts', async () => {
  const privateRow = await create('owned-boundary');
  await assign(privateRow.id, admin.id);
  await recordBoundary(rep, 'GET', 'contacts', async () => {
    assert.equal(recordViewer()?.id, rep.id);
    assert.equal((await searchContacts(privateRow.email)).length, 0);
    assert.equal((await getContacts([privateRow.id])).size, 0);
    await assert.rejects(getContact(privateRow.id), denied);
    await assert.rejects(create('owned-boundary'), denied);
    await assert.rejects(withRecordViewer(admin, async () => {}), denied);
  });
  assert.equal(recordViewer(), undefined);
  for (const suffix of ['', '/notes', '/timeline']) {
    const path = 'contacts/' + privateRow.id + suffix;
    const endpoint = audienceEndpoints.find(entry => entry.method === 'GET' && entry.path.test(path))!;
    await assert.rejects(endpoint.handler({ user: rep, params: [String(privateRow.id)], query: new URLSearchParams(),
      request: new Request('http://localhost/' + path) }), denied);
  }
  await assert.rejects(recordBoundary(rep, 'POST', 'campaigns/12/start', async () => assert.fail('unscoped engine call')), denied);
  await assert.rejects(recordBoundary(rep, 'POST', 'suppressions', async () => assert.fail('Workspace suppression write')), denied);
  for (const path of ['suppressions', 'reports', 'reports/1', 'segment-options', 'Websites/123/Export', 'links/charts',
    'pixels', 'CAMPAIGNS/1', 'Contacts/' + privateRow.id + '/notes', 'studio/newsletters/1/render']) {
    await assert.rejects(recordBoundary(rep, 'GET', path, async () => assert.fail('Unscoped request to ' + path)), denied);
  }
  await recordBoundary(admin, 'GET', 'contacts', async () => assert.equal((await getContact(privateRow.id))?.email, privateRow.email));
});

test('C14-33 a reassignment and immediate re-grant invalidate the buffered response', async () => {
  const contact = await create('moving-boundary');
  await assign(contact.id, rep.id);
  await assert.rejects(recordBoundary(rep, 'GET', 'contacts/' + contact.id, async () => {
    const data = await getContact(contact.id);
    await assign(contact.id, admin.id);
    await assign(contact.id, rep.id);
    return data;
  }), denied);
  assert.equal(recordViewer(), undefined);
});

test('C14-34 report aggregates, rankings and exports share a scoped transaction that resets on error', async () => {
  const a = await create('report-a');
  const b = await create('report-b');
  await assign(a.id, admin.id);
  await assign(b.id, rep.id);
  await db.query("INSERT INTO events(type,contact_id) VALUES ('scope.report',$1),('scope.report',$2)", [a.id,b.id]);
  const count = async () => (await db.query("SELECT count(*)::int AS total FROM events WHERE type='scope.report'")).rows[0].total;
  const context = { user: rep, request: new Request('http://localhost/'), params: [], query: new URLSearchParams() };
  const endpoint = route('GET', /^report$/, count);
  assert.equal(await endpoint.handler(context), 1);
  assert.equal(await endpoint.handler({ ...context, user: admin }), 2);
  const failed = route('GET', /^report$/, async () => { assert.equal(await count(), 1); throw new Error('Interrupted'); });
  await assert.rejects(failed.handler(context), /Interrupted/);
  assert.equal(await count(), 2);
  assert.equal((await db.query('SELECT * FROM ownvero_crm_reports.events')).rowCount, 0);
});

test('C14-35 sender loses access during preparation and an unconfirmed transport is never replayed', async () => {
  const contact = await create('mail-access');
  await assign(contact.id, rep.id);
  let calls = 0;
  setMailTransport({ sendMail: async () => { calls++; throw new Error('Ambiguous response'); } } as unknown as Parameters<typeof setMailTransport>[0]);
  const input = { to: contact.email, subject: 'Synthetic', html: '<p>Test</p>', category: 'sales' as const, source: 'scope',
    contactId: contact.id, createdBy: rep.id, idempotencyKey: 'restricted-synthetic' };
  const result = await sendEmail({ ...input, verifyAuthority: async () => { await assign(contact.id, admin.id); return true; } });
  assert.equal(result.status, 'blocked');
  assert.equal(calls, 0);
  await assign(contact.id, rep.id);
  const again = { ...input, idempotencyKey: 'unconfirmed-synthetic' };
  assert.equal((await sendEmail(again)).status, 'unconfirmed');
  assert.equal((await sendEmail(again)).duplicate, true);
  assert.equal(calls, 1);
});

test('C14-39 suppressions cannot use a stale directory entry or a private consent projection', async t => {
  const { manualSuppress, receiveSuppression } = await import('../../src/server/audience');
  const { mautic } = await import('../../src/server/mautic');
  const { listmonk } = await import('../../src/server/listmonk');
  const { emailKey } = await import('../../src/server/config');
  const person = await create('consent-projection');
  const key = emailKey(person.email);
  await db.query("INSERT INTO contact_state (contact_id,email_key,consent) VALUES ($1,$2,'opted_in') ON CONFLICT (contact_id) DO UPDATE SET email_key=$2", [person.id, key]);
  await assign(person.id, admin.id);
  t.mock.method(mautic, 'findContact', async () => null);
  t.mock.method(listmonk, 'findSubscriber', async () => null);
  const mirror = t.mock.method(mautic, 'setSuppressed', async () => assert.fail('unauthorised effect'));
  await assert.rejects(manualSuppress(person.email, 'manual', 'operator', rep), denied);
  await assert.rejects(manualSuppress(person.email, 'erasure', 'operator', rep), denied);
  await assert.rejects(manualSuppress(person.email, 'manual', 'operator', admin, person.id), { status: 409 });
  assert.equal((await db.query('SELECT 1 FROM suppressions WHERE email_key=$1', [key])).rowCount, 0);
  assert.equal(mirror.mock.callCount(), 0);
  await receiveSuppression(person.email, 'unsubscribe', 'recipient withdrawal');
  assert.equal((await db.query('SELECT consent FROM contact_state WHERE contact_id=$1', [person.id])).rows[0].consent, 'suppressed');
});
