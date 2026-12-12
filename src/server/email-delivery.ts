import type { Sql } from './db';
import { emitEvent } from './events';

type MessageRow = {
  id: string; status: 'sent' | 'unconfirmed' | 'blocked' | 'failed'; status_reason: string;
  campaign_id: string | null; contact_id: string | null; design_id: string | null;
  category: string; created_at: Date; subject: string; source: string; created_by: string | null;
};

/** Complete the same reservation once, even when a provider callback races our SMTP acknowledgement. */
export async function settleMessage(client: Sql, messageId: string, status: 'sent' | 'blocked' | 'failed', reason: string) {
  const changed = await client.query<MessageRow>(
    `UPDATE messages SET status = $2, status_reason = $3,
       sent_at = CASE WHEN $2 = 'sent' THEN created_at END
     WHERE id = $1 AND status = 'unconfirmed' AND mailbox_id IS NULL
     RETURNING id, created_at, status, status_reason, campaign_id, contact_id, design_id, category, subject, source, created_by`,
    [messageId, status, reason]);
  const row = changed.rows[0];
  if (row?.status === 'sent') {
    await emitEvent({
      type: 'email.sent', occurredAt: row.created_at, contactId: row.contact_id ? Number(row.contact_id) : null, campaignId: row.campaign_id,
      entityType: 'message', entityId: row.id, source: row.source, actorId: row.created_by,
      properties: { category: row.category, subject: row.subject, designId: row.design_id },
      idempotencyKey: 'email.sent:' + row.id,
    }, client);
  }
  return row;
}
