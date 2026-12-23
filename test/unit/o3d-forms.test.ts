import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { visibleFieldKeys, type FormField } from '../../src/contracts/sites';

process.env.OWNVERO_CRM_DEV_PREVIEW = 'true';
delete process.env.DATABASE_URL;
const { db } = await import('../../src/server/db');
const forms = await import('../../src/server/sites/forms');
const pub = await import('../../src/server/sites/public');
const user = { id: '00000000-0000-4000-8000-000000000001', email: 'dev@ownvero-crm.test', name: 'Developer Test', role: 'admin' as const, disabled: false };
const meta = { ip: '203.0.113.13', cookieVisitorId: null, referer: null };
const email: FormField = { key: 'email', label: 'Email', type: 'email', mapsTo: 'email', required: true };

after(async () => { await db.close(); });

test('O3D-10 the preview and submit pipeline agree on unchecked and multi-choice conditions', () => {
  const fields: FormField[] = [
    { key: 'buyer', label: 'Buyer', type: 'checkbox', required: false, mapsTo: 'none' },
    { key: 'company', label: 'Company', type: 'text', required: true, mapsTo: 'company', showIf: [{ field: 'buyer', operator: 'not_empty' }] },
    { key: 'plans', label: 'Plans', type: 'checkboxes', options: ['Solo', 'Team'], required: true, mapsTo: 'none' },
    { key: 'notes', label: 'Notes', type: 'text', required: true, mapsTo: 'none', showIf: [{ field: 'plans', operator: 'checked' }] },
  ];
  const answers = { plans: ['Solo'], notes: 'Next week' };
  const result = forms.validateAnswers(fields, answers);
  assert.deepEqual(Object.keys(result.values).sort(), [...visibleFieldKeys(fields, answers)].sort());
  assert.equal(result.values.buyer, 'no', 'the stored checkbox answer remains explicit');
  assert.deepEqual(result.errors, {});
  assert.ok(forms.validateAnswers(fields, { plans: [] }).errors.plans);
});

test('O3D-11 invalid calendar dates, oversized values and repeated single choices do not silently pass', () => {
  const fields: FormField[] = [
    { key: 'event', label: 'Date', type: 'date', mapsTo: 'none', required: true },
    { key: 'code', label: 'Code', type: 'text', mapsTo: 'none', required: true, validation: { pattern: '[A-Z]{3}' } },
    { key: 'pick', label: 'Pick', type: 'radio', mapsTo: 'none', options: ['A', 'B'], required: true },
  ];
  assert.deepEqual(Object.keys(forms.validateAnswers(fields, { event: '2026-02-30', code: 'a'.repeat(501), pick: ['A', 'B'] }).errors), ['event', 'code', 'pick']);
  assert.deepEqual(forms.validateAnswers(fields, { event: '2028-02-29', code: 'YES', pick: 'A' }).errors, {});
});

test('O3D-12 form-specific confirmation consent is enforced even for a previously opted-in contact', async () => {
  const design = (await db.query<{ id: string }>(`INSERT INTO designs (kind, name, subject, html) VALUES ('email', 'O3D confirmation', 'Confirmation', '<p>Received</p>') RETURNING id`)).rows[0];
  const form = await forms.createForm({ name: 'O3D confirmation', fields: [email], settings: { confirmationDesignId: design.id, consent: { enabled: true, text: 'Send a confirmation', required: false } } }, user);
  const address = 'o3d.confirmation@example.test';
  const opted = await pub.submitForm(form.id, { email: address, _consent: 'yes' }, meta);
  assert.ok(opted.result.ok);
  const next = await pub.submitForm(form.id, { email: address }, meta);
  assert.ok(next.result.ok);
  const { items } = await forms.listSubmissions(form.id);
  assert.equal(items.find(item => item.consentGiven)?.emailStatus, 'not_sent', 'no relay in preview');
  assert.equal(items.find(item => !item.consentGiven)?.emailStatus, 'blocked');
});

const question: FormField = {
  key: 'time', label: 'How many minutes are in an hour?', type: 'radio', required: true,
  mapsTo: 'none', options: ['30', '60'], quiz: { correct: '60', points: 2 },
};

test('O3D-14 quiz scores use only validated visible answers, remain stable after edits and protect the answer key', async () => {
  const fields: FormField[] = [email, question, {
    key: 'seconds', label: 'Seconds in an hour?', type: 'select', options: ['600', '3600'], required: true,
    mapsTo: 'none', quiz: { correct: '3600', points: 4 }, showIf: [{ field: 'time', operator: 'equals', value: '60' }],
  }];
  const { id } = await forms.createForm({ name: 'O3D time', fields, settings: { showQuizScore: true } }, user);
  const embedded = await pub.embedPayload(id, 'https://example.test');
  assert.doesNotMatch(embedded!.html, /correct|quiz|points/i);
  assert.doesNotMatch(await (await pub.serveFormPage(id)).text(), /"correct"|"quiz"|"points"/);
  const address = 'o3d.time@example.test';
  const wrong = await pub.submitForm(id, { email: address, time: '30', seconds: '3600', quiz_score: 10 }, meta);
  assert.ok(wrong.result.ok);
  assert.match(wrong.result.message, /You scored 0 out of 2/);
  const invalid = await pub.submitForm(id, { email: address, time: '60', seconds: '50' }, meta);
  assert.equal(invalid.status, 422);
  const right = await pub.submitForm(id, { email: address, time: '60', seconds: '3600' }, meta);
  assert.ok(right.result.ok);
  assert.match(right.result.message, /You scored 6 out of 6/);
  const event = await db.query<{ properties: { quiz: object } }>(`SELECT properties FROM events WHERE entity_id = $1 AND type = 'form.submitted' AND properties->>'submissionId' = $2`, [id, right.result.submissionId]);
  assert.deepEqual(event.rows[0].properties.quiz, { score: 6, possible: 6 });
  await forms.updateForm(id, { fields: [email, { ...question, quiz: { correct: '60', points: 5 } }], settings: { showQuizScore: false } }, user);
  const hidden = await pub.submitForm(id, { email: address, time: '60' }, meta);
  assert.ok(hidden.result.ok);
  assert.doesNotMatch(hidden.result.message, /scored/);
  const { items } = await forms.listSubmissions(id);
  assert.equal(items.length, 3);
  assert.deepEqual(items.map(item => item.quiz).sort((a, b) => a!.score - b!.score), [{ score: 0, possible: 2 }, { score: 5, possible: 5 }, { score: 6, possible: 6 }]);
  assert.match(await forms.submissionsCsv(id), /Quiz score,Possible points\r\n[\s\S]*,0,2\r\n/);
});

test('O3D-15 quiz setup refuses unsupported questions, missing answer keys, duplicates and invalid weights', async () => {
  for (const bad of [
    { ...question, type: 'checkboxes' as const },
    { ...question, options: ['30', '45'] },
    { ...question, options: ['30', '60', '60'] },
    { ...question, quiz: { correct: '60', points: 0 } },
  ]) await assert.rejects(forms.createForm({ name: 'O3D invalid quiz', fields: [email, bad] }, user));
});

test('O3D-16 survey results count accepted respondents once per option and require marketer access', async () => {
  const { sitesModule } = await import('../../src/server/sites/module');
  const fields: FormField[] = [email, { key: 'interest', label: 'Interest', type: 'checkboxes', options: ['A', 'B'], required: false, mapsTo: 'none' }];
  const { id } = await forms.createForm({ name: 'O3D survey', fields }, user);
  assert.equal(sitesModule.endpoints.find(item => item.method === 'GET' && item.path.source.includes('results'))?.role, 'marketer');
  for (const [index, values] of [{ interest: ['A', 'B', 'B'] }, { interest: ['B'] }, { interest: ['A'], _website: 'bot' }, {}].entries()) {
    assert.ok((await pub.submitForm(id, { email: `o3d.survey.${index}@example.test`, ...values }, meta)).result.ok);
  }
  assert.deepEqual(await forms.choiceResults(id), [{ key: 'interest', label: 'Interest', answered: 2, options: [{ label: 'A', selected: 1 }, { label: 'B', selected: 2 }] }]);
});
