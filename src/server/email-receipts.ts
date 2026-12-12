import { z } from 'zod';
import { receiveSuppression } from './audience';
import { AppError, emailKey } from './config';
import { transaction } from './db';
import { devPreviewContacts, isDevPreviewMode } from './dev-preview';
import { settleMessage } from './email-delivery';
import { emitEvent } from './events';

export function receiptSecret() {
  const key = process.env.DELIVERY_WEBHOOK_SECRET;
  return key && key.trim().length >= 32 && key !== process.env.SUPPRESSION_WEBHOOK_SECRET && key !== process.env.CONTACT_HMAC_KEY ? key : null;
}

export const receiptBody = z.strictObject({
  eventId: z.string().regex(/^[a-zA-Z0-9_.:@-]{1,180}$/),
  messageId: z.uuid(), email: z.email().max(254).toLowerCase(),
  type: z.enum(['delivered', 'bounce', 'complaint', 'unsubscribe']),
  occurredAt: z.iso.datetime({ offset: true }).transform(iso => new Date(iso)),
});

const eventTypes = {
  delivered: 'email.delivered', bounce: 'email.bounced', complaint: 'email.complained', unsubscribe: 'email.unsubscribed',
} as const;

type Target = { contact_id?: string | null; campaign_id?: string | null; created_at: Date; status: string };

/** A replay is successful but has no side effects, including after a subsequent consent change. */
export async function applyEmailReceipt(receipt: z.infer<typeof receiptBody>) {
  const { messageId, eventId, type, email, occurredAt } = receipt;
  const key = emailKey(email);
  const duplicate = await transaction(async client => {
    const native = (await client.query<Target>(
      `SELECT contact_id, campaign_id, created_at, status FROM messages
       WHERE id = $1 AND to_email = $2 AND mailbox_id IS NULL AND provider_message_id IS NOT NULL
         AND status IN ('unconfirmed','sent','failed') FOR UPDATE`, [messageId, email])).rows[0];
    const target = native ?? (await client.query<Target>(
      'SELECT status, created_at FROM engine_email_attempts WHERE id = $1 AND $2 = ANY(recipient_keys) FOR UPDATE',
      [messageId, key])).rows[0];
    if (!target) throw new AppError(404, 'Unknown delivery.');
    if (occurredAt.getTime() < target.created_at.getTime() - 300000 || occurredAt.getTime() > Date.now() + 300000) {
      throw new AppError(400, 'Receipt date is outside the delivery window.');
    }
    const inserted = await client.query(
      `INSERT INTO email_receipts (event_id, message_id, recipient_key, kind, occurred_at)
       VALUES ($1,$2,$3,$4,$5) ON CONFLICT DO NOTHING RETURNING event_id`, [eventId, messageId, key, type, occurredAt]);
    if (!inserted.rows.length) {
      const collision = await client.query(
        `SELECT 1 FROM email_receipts WHERE event_id = $1 AND
          (message_id <> $2 OR recipient_key <> $3 OR kind <> $4 OR occurred_at <> $5)`, [eventId, messageId, key, type, occurredAt]);
      if (collision.rows.length) throw new AppError(409, 'Receipt identifier already used.');
      return true;
    }
    if (target.status === 'unconfirmed') {
      const status = type === 'bounce' ? 'failed' : 'sent';
      if (native) await settleMessage(client, messageId, status,
        type === 'bounce' ? 'Provider reported a permanent bounce.' : 'Handoff confirmed by a signed provider receipt.');
      else await client.query('UPDATE engine_email_attempts SET status = $2 WHERE id = $1', [messageId, status]);
    }
    if (type !== 'delivered') {
      await client.query('SELECT pg_advisory_xact_lock(64337002)');
      await receiveSuppression(email, type, 'Signed provider receipt ' + eventId, client);
    }
    const contactId = native?.contact_id ?? (await client.query<{ contact_id: string }>(
      'SELECT contact_id FROM contact_state WHERE email_key = $1', [key])).rows[0]?.contact_id;
    await emitEvent({
      type: eventTypes[type], contactId: contactId ? Number(contactId) : null, campaignId: native?.campaign_id ?? null,
      entityType: native ? 'message' : 'engine_email', entityId: messageId,
      source: 'provider-receipt', occurredAt, idempotencyKey: 'email-receipt:' + eventId,
    }, client);
    return false;
  });
  if (!duplicate && type !== 'delivered' && isDevPreviewMode()) {
    const contact = devPreviewContacts().find(item => item.email === email);
    if (contact) { contact.suppressed = true; contact.consent = 'suppressed'; }
  }
  return duplicate;
}
