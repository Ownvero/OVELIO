// The native mailer reserves messages before SMTP. For the two engine accounts,
// the gateway is the last shared point before handing off to the outside relay.
import { createHash } from 'node:crypto';
import { z } from 'zod';
import { emailKey } from './config';
import { db } from './db';

const digest = (value: Buffer | string) => createHash('sha256').update(value).digest('hex');

function identities(engine: string, raw: Buffer, recipientKeys: string[]) {
  const headerEnd = raw.indexOf('\r\n\r\n');
  if (headerEnd < 0) throw new Error('Invalid SMTP message.');
  const lines = raw.subarray(0, headerEnd).toString('latin1').replace(/\r\n[ \t]+/g, ' ').split('\r\n');
  const field = (name: string) => lines.find(line => line.slice(0, name.length + 1).toLowerCase() === name + ':')?.slice(name.length + 1).trim();
  if (field('x-ownvero-crm-delivery-id') !== undefined) throw new Error('Reserved delivery header.');
  // Listmonk v6.2.0 internal/manager/manager.go:525-527 sets the campaign header,
  // internal/messenger/email/email.go:179-189 generates a fresh Message-Id per attempt.
  const uuid = engine === 'listmonk' && z.uuid().safeParse(field('x-listmonk-campaign'));
  const campaign = uuid && uuid.success ? uuid.data.toLowerCase() : null;
  const identity = campaign ?? (field('message-id') || digest(raw));
  const key = (value: string) => digest(JSON.stringify([engine, recipientKeys, value]));
  return { attemptKey: key(identity), pendingKey: key(campaign ?? field('subject') ?? ''), campaign };
}

export async function relayEngineEmail(
  engine: 'listmonk' | 'mautic', recipients: string[], raw: Buffer, send: (message: Buffer) => Promise<unknown>,
) {
  const keys = recipients.map(emailKey).sort();
  const { campaign, attemptKey, pendingKey } = identities(engine, raw, keys);
  const attempt = (await db.query<{ id: string }>(
    `INSERT INTO engine_email_attempts (engine, recipient_keys, campaign_uuid, attempt_key, pending_key)
     VALUES ($1, $2, $3, $4, $5) ON CONFLICT DO NOTHING RETURNING id`, [engine, keys, campaign, attemptKey, pendingKey])).rows[0];
  if (!attempt) {
    const accepted = await db.query("SELECT 1 FROM engine_email_attempts WHERE attempt_key = $1 AND status = 'sent'", [attemptKey]);
    if (accepted.rows.length) return;
    throw new Error('Previous relay attempt requires confirmation.');
  }
  try {
    await send(Buffer.concat([Buffer.from(`X-Ownvero-CRM-Delivery-Id: ${attempt.id}\r\n`), raw]));
  } catch (error) {
    const code = (error as { responseCode?: number }).responseCode;
    // A specific negative SMTP response is safe to distinguish from a dropped socket.
    // Permit the engine's normal backoff only after an explicit transient rejection.
    if (code && code >= 400 && code < 500) {
      await db.query("DELETE FROM engine_email_attempts WHERE id = $1 AND status = 'unconfirmed'", [attempt.id]);
    } else if (code && code >= 500 && code < 600) {
      await db.query("UPDATE engine_email_attempts SET status = 'failed' WHERE id = $1 AND status = 'unconfirmed'", [attempt.id]);
    }
    throw error;
  }
  await db.query("UPDATE engine_email_attempts SET status = 'sent' WHERE id = $1 AND status = 'unconfirmed'", [attempt.id]);
}
