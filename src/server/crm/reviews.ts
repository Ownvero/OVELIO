// The configured link is included in an email. Ownvero CRM never fetches it or infers a review from a click.
import { createHash } from 'node:crypto';
import { z } from 'zod';
import type { ContactReviews } from '@/contracts/reviews';
import { AppError } from '../config';
import { db, transaction } from '../db';
import { devPreviewCompany, isDevPreviewMode } from '../dev-preview';
import { getContact } from '../directory';
import { audit } from '../events';
import { readBody } from '../http';
import { sendEmail, type MessageStatus } from '../mailer';
import { company } from '../reporting';
import { assertCanRead, canStillEdit, lockEditableRecords } from './record-access';
import type { User } from '@/contracts';
import { numberId, type Entry } from '../routes/shared';
import { route } from './record-route';

function reviewUrl(value: string) {
  if (!value) return '';
  const url = URL.parse(value);
  if (!url || url.protocol !== 'https:' || url.username || url.password || url.port ||
    /[\s\\<>"{}]/.test(value) || !z.regexes.domain.test(url.hostname) ||
    /(?:^|\.)(?:localhost|local|internal|invalid|example|test|onion|home|lan|arpa|example\.(?:com|net|org))$/i.test(url.hostname)) {
    throw new AppError(400, 'Enter a public HTTPS review page without credentials or a custom port.');
  }
  return url.href;
}

async function destination() {
  const result = await db.query<{ value: string }>("SELECT value FROM settings WHERE key = 'crm_review_link'");
  return reviewUrl(result.rows[0]?.value ?? '');
}

async function saveDestination(url: string, actorId: string) {
  const value = reviewUrl(url);
  await transaction(async client => {
    await client.query("INSERT INTO settings (key, value) VALUES ('crm_review_link', $1) ON CONFLICT (key) DO UPDATE SET value = excluded.value", [JSON.stringify(value)]);
    await audit(actorId, 'review_link.updated', 'settings', 'crm_review_link', value ? new URL(value).hostname : 'Disabled', client);
  });
  return { url: value };
}

type AttemptRow = { id: string; destination: string; status: MessageStatus | null; status_reason: string | null; created_at: Date };

async function reviews(contactId: number): Promise<ContactReviews> {
  const contact = await getContact(contactId);
  if (!contact) throw new AppError(404, 'Contact not found.');
  const [url, workspace, attempts] = await Promise.all([
    destination(), isDevPreviewMode() ? devPreviewCompany() : company(),
    db.query<AttemptRow>(
      "SELECT r.id, r.destination, r.created_at, m.status, m.status_reason " +
      "FROM crm_review_requests r LEFT JOIN messages m ON m.idempotency_key = 'review:' || r.request_key " +
      "WHERE coalesce(m.contact_id, r.contact_id) = $1 ORDER BY r.id DESC LIMIT 10", [contactId],
    ),
  ]);
  const history = attempts.rows.map(row => ({
    id: String(row.id), destination: row.destination, createdAt: new Date(row.created_at).toISOString(),
    status: row.status ?? 'unconfirmed' as const,
    reason: row.status_reason || 'No result recorded. Check the gateway before sending again.',
  }));
  const email = contact.email.trim().toLowerCase();
  const problem = !url ? 'An administrator must set a review link for this workspace.'
    : !workspace.postalAddress.trim() ? 'Add the workspace postal address in Settings before sending.'
    : !z.email().safeParse(email).success ? 'Add a valid email address to this contact.'
    : history[0]?.status === 'unconfirmed'
      ? 'A request is awaiting a result. Refresh to check its status.' : '';
  // Same contact, destination and preceding request produce one key across retries, tabs and team members.
  const requestKey = createHash('sha256').update(JSON.stringify([contactId, email, url, history[0]?.id])).digest('hex');
  return { url, email, requestKey, problem, history };
}

async function sendRequest(contactId: number, requestKey: string, actor: User) {
  const actorId = actor.id;
  await assertCanRead(actor, { contactId });
  const state = await reviews(contactId);
  if (requestKey !== state.requestKey) {
    const previous = await db.query('SELECT 1 FROM crm_review_requests WHERE contact_id = $1 AND request_key = $2', [contactId, requestKey]);
    if (previous.rows.length) return { duplicate: true };
    throw new AppError(409, 'The contact or review link changed. Refresh and check the details.');
  }
  if (state.problem) throw new AppError(409, state.problem);
  if (isDevPreviewMode() && process.env.SMTP_GATEWAY_HOST && process.env.SMTP_OWNVERO_CRM_PASSWORD) {
    throw new AppError(409, 'Review requests cannot use a live gateway in preview.');
  }
  // Claim before calling the relay. A process interruption can leave an unconfirmed attempt but the same
  // confirmation can never send twice, even if the mailer had no chance to persist the outcome.
  const claimed = await transaction(async client => {
    await lockEditableRecords(client, actor, 'contact', [contactId]);
    const result = await client.query(
      'INSERT INTO crm_review_requests (request_key, contact_id, destination, created_by) VALUES ($1, $2, $3, $4) ON CONFLICT DO NOTHING RETURNING id',
      [requestKey, contactId, state.url, actorId],
    );
    if (!result.rows.length) return false;
    await audit(actorId, 'review_request.started', 'contact', String(contactId), new URL(state.url).hostname, client);
    return true;
  });
  if (!claimed) return { duplicate: true };
  const link = state.url.replaceAll('&', '&amp;');
  const result = await sendEmail({
    category: 'marketing', source: 'crm:review', to: state.email, contactId, createdBy: actorId,
    subject: 'How was your experience with {{workspace.name}}?',
    html: '<p>Hello {{contact.first_name | there}},</p><p>We would welcome your honest feedback about your experience with {{workspace.name}}.</p>' +
      '<p><a href="' + link + '">Write a review</a></p><p>Thank you for your time.</p>',
    idempotencyKey: 'review:' + requestKey, verifyAuthority: () => canStillEdit(actor, { contactId }),
  });
  await audit(actorId, 'review_request.' + result.status, 'contact', String(contactId), result.messageId);
  return { duplicate: result.duplicate };
}

export const reviewEndpoints: Entry[] = [
  route('PUT', /^crm\/review-link$/, async ({ request, user }) => {
    const body = await readBody(request, z.strictObject({ url: z.string().trim().max(1000) }));
    return saveDestination(body.url, user.id);
  }, 'admin'),
  route('GET', /^crm\/contacts\/(\d+)\/reviews$/, async ({ params, user }) => {
    const contactId = numberId.parse(params[0]);
    await assertCanRead(user, { contactId });
    return reviews(contactId);
  }, 'marketer'),
  route('POST', /^crm\/contacts\/(\d+)\/reviews$/, async ({ request, params, user }) => {
    const body = await readBody(request, z.strictObject({ requestKey: z.string().regex(/^[a-f0-9]{64}$/) }));
    return sendRequest(numberId.parse(params[0]), body.requestKey, user);
  }, 'marketer'),
];
