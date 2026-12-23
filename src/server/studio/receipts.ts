import { z } from 'zod';
import type { DeliveryReport, ReceiptKind } from '@/contracts/studio';
import { AppError } from '../config';
import { transaction, type Sql } from '../db';
import { settleMessage } from '../email-delivery';
import { receiptSecret } from '../email-receipts';
import { audit } from '../events';

export const reviewInput = z.strictObject({
  decision: z.enum(['accepted', 'rejected']),
  evidence: z.string().trim().regex(/^[A-Za-z0-9_.:-]{4,80}$/, 'Use a provider log reference without spaces (4–80 characters).'),
});

async function requireOperator(client: Sql, actorId: string) {
  const active = await client.query("SELECT 1 FROM users WHERE id = $1 AND role = 'admin' AND disabled_at IS NULL FOR SHARE", [actorId]);
  if (!active.rows.length) throw new AppError(403, 'An active administrator must review gateway receipts.');
}

const stale = "status = 'unconfirmed' AND created_at < now() - interval '10 minutes'";
const pending = `SELECT id, 'Ownvero CRM' AS engine, created_at AS at, NULL::text AS reference
  FROM messages WHERE mailbox_id IS NULL AND ${stale}
  UNION ALL SELECT id, engine, created_at, NULL::text FROM engine_email_attempts WHERE ${stale}`;
const receiptWindow = "r.received_at > now() - interval '30 days'";
const verified = `FROM email_receipts r
  LEFT JOIN engine_email_attempts a ON a.id = r.message_id
  LEFT JOIN messages m ON m.id = r.message_id AND m.mailbox_id IS NULL
  WHERE (m.id IS NOT NULL OR a.id IS NOT NULL) AND ${receiptWindow}`;

/** The reconciliation desk uses only opaque references. It never reads mailbox content or recipient addresses. */
export async function deliveryReport(actorId: string, kind: ReceiptKind, page: number): Promise<DeliveryReport> {
  return transaction(async client => {
    await requireOperator(client, actorId);
    const totals = await client.query<{ kind: ReceiptKind; n: string }>(
      `SELECT r.kind, count(*) AS n ${verified} GROUP BY r.kind
       UNION ALL SELECT 'pending', count(*) AS n FROM (${pending}) p`);
    const counts = { delivered: 0, bounce: 0, complaint: 0, unsubscribe: 0, pending: 0 };
    for (const row of totals.rows) counts[row.kind] = Number(row.n);
    const pageSize = 10;
    const query = kind === 'pending' ? pending
      : `SELECT r.message_id AS id, coalesce(a.engine, 'Ownvero CRM') AS engine, r.received_at AS at, r.event_id AS reference
         ${verified} AND r.kind = $3`;
    const data = await client.query<{ id: string; engine: string; at: Date; reference: string | null }>(
      `SELECT * FROM (${query}) ledger ORDER BY at DESC, id, reference LIMIT $1 OFFSET $2`,
      [pageSize, (page - 1) * pageSize, ...(kind === 'pending' ? [] : [kind])]);
    return { configured: !!receiptSecret(), counts, pageSize, items: data.rows.map(row => ({ ...row, at: row.at.toISOString() })) };
  });
}

/** This records an evidenced submission decision. It never resends and cannot mark an email delivered. */
export async function reviewHandoff(actorId: string, id: string, input: z.infer<typeof reviewInput>) {
  return transaction(async client => {
    await requireOperator(client, actorId);
    const native = await client.query(`SELECT 1 FROM messages WHERE id = $1 AND mailbox_id IS NULL AND ${stale} FOR UPDATE`, [id]);
    const outcome = input.decision === 'accepted' ? 'sent' : 'failed';
    if (native.rows.length) {
      await settleMessage(client, id, outcome, `Administrator confirmed the relay ${input.decision} this email.`);
    } else {
      const changed = await client.query(`UPDATE engine_email_attempts SET status = $2 WHERE id = $1 AND ${stale} RETURNING id`, [id, outcome]);
      if (!changed.rows.length) throw new AppError(409, 'This handoff is no longer awaiting review. Refresh the report.');
    }
    await audit(actorId, 'email.review.' + input.decision, native.rows.length ? 'message' : 'engine_email', id, input.evidence, client);
    return { reviewed: true };
  });
}
