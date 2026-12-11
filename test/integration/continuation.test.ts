// Disposable Compose projects only. A new address ties the dry run, public quiz and CRM lookup together.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import type { Contact, ImportPreview, ImportRun } from '../../src/contracts/index';
import type { ContactReviews } from '../../src/contracts/reviews';
import type { FormSubmissionRow } from '../../src/contracts/sites';
import type { NewsletterDraft } from '../../src/contracts/studio';
import { apiClient, eventually, testEnv } from './client';

// Both checks run as the same administrator. Reuse that session so this full suite and
// the three subsequent browser logins stay inside the real per-account login limit.
let primarySession: ReturnType<typeof apiClient> | undefined;

test('O3F-05 a discarded dry run leaves no contact, a public quiz creates one with its real score and no opt-in', { timeout: 180000 }, async () => {
  const env = testEnv();
  const api = await (primarySession ??= apiClient(env));
  const email = 'quiz-' + randomUUID() + '@example.test';
  const contacts = async () => (await api.get<{ items: Contact[] }>('/contacts?q=' + encodeURIComponent(email)))
    .items.filter(contact => contact.email === email);
  const draft = await api.get<{ run: ImportRun; preview: ImportPreview }>('/crm/imports', 'POST', {
    csv: 'email,first_name\n' + email + ',First\n' + email + ',Second\n', fileName: 'trial.csv',
  });
  const path = '/crm/imports/' + draft.run.id;
  await api.get<ImportRun>(path + '/start', 'POST', { mapping: draft.preview.mapping, dryRun: true, updateExisting: false });
  const run = await eventually('dry run', () => api.get<ImportRun>(path),
    value => value.status === 'done' || value.status === 'failed', 120000);
  assert.equal(run.status, 'done');
  assert.deepEqual([run.created, run.skipped, run.errors], [1, 1, 0]);
  assert.equal((await api.response(path, 'DELETE')).status, 204);
  assert.equal((await api.response(path + '/issues')).status, 404);
  assert.equal((await contacts()).length, 0);

  const { id } = await api.get<{ id: string }>('/sites/forms', 'POST', {
    name: 'Quiz ' + randomUUID(), settings: { showQuizScore: true },
    fields: [
      { key: 'email', label: 'Email', type: 'email', mapsTo: 'email', required: true },
      { key: 'minutes', label: 'Minutes in an hour?', type: 'radio', required: true,
        mapsTo: 'none', options: ['30', '60'], quiz: { correct: '60', points: 2 } },
    ],
  });
  const response = await fetch(env.origin + '/api/public/forms/' + id + '/submit', {
    method: 'POST', headers: { 'content-type': 'application/json', origin: env.origin },
    body: JSON.stringify({ email, minutes: '60', quiz_score: 100 }),
  });
  const result = await response.json() as { ok: boolean; submissionId: string; message: string };
  assert.equal(response.status, 200);
  assert.equal(result.ok, true);
  assert.match(result.message, /You scored 2 out of 2/);
  const rows = await api.get<{ items: FormSubmissionRow[] }>('/sites/forms/' + id + '/submissions');
  const saved = rows.items.find(row => row.id === result.submissionId);
  assert.ok(saved?.contactId);
  assert.deepEqual(saved.quiz, { score: 2, possible: 2 });
  assert.equal(saved.consentGiven, false);
  assert.deepEqual((await contacts()).map(contact => contact.id), [saved.contactId]);
  const reviews = await api.get<ContactReviews>('/crm/contacts/' + saved.contactId + '/reviews');
  assert.equal(reviews.email, email);
  assert.deepEqual(reviews.history, []);
});

test('O3F-06 a newsletter variant and recurrence persist without making a public campaign', async () => {
  const api = await (primarySession ??= apiClient());
  const draft = await api.get<NewsletterDraft>('/studio/newsletters', 'POST', { templateKey: 'announce-update', name: 'Edition ' + randomUUID() });
  const path = '/studio/newsletters/' + draft.id;
  const changed = await api.get<NewsletterDraft>(path, 'PATCH', {
    version: draft.version, subject: 'First subject', subjectB: 'Other subject', repeatWeeks: 2,
  });
  const saved = await api.get<NewsletterDraft>(path);
  assert.equal(saved.version, changed.version);
  assert.equal(saved.subjectB, 'Other subject');
  assert.equal(saved.repeatWeeks, 2);
  assert.equal(saved.publicArchive, false);
  assert.equal(saved.engineCampaignId, null);
  assert.equal((await api.response(path, 'PATCH', { version: draft.version, subject: 'Stale edit' })).status, 409);
  assert.equal((await api.get<NewsletterDraft>(path)).subject, 'First subject');
  await api.get(path + '/archive', 'POST');
  assert.equal((await api.response(path, 'DELETE')).status, 204);
});
