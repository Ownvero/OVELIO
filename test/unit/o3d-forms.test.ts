import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { visibleFieldKeys, type FormField } from '../../src/contracts/sites';

process.env.OVELIO_DEV_PREVIEW = 'true';
delete process.env.DATABASE_URL;
const { db } = await import('../../src/server/db');
const forms = await import('../../src/server/sites/forms');
const pub = await import('../../src/server/sites/public');
const user = { id: '00000000-0000-4000-8000-000000000001', email: 'dev@ovelio.test', name: 'Developer Test', role: 'admin' as const, disabled: false };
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
