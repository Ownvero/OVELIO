// Meta Messenger Platform v27.0. One thread per (connection, Page-scoped ID).
// Neither a name nor a profile ID from a different Page is an identity match.
import { z } from 'zod';
import type { User } from '@/contracts';
import { AppError, secretsEqual } from '../config';
import { transaction } from '../db';
import { getContact } from '../directory';
import { lockEditableRecords } from '../crm/record-access';
import { audit } from '../events';
import { readBodyBytes } from '../http';
import { connected, type For, providerJson, ProviderRefusal } from './connections';
import { verifyMetaSignature } from './webhooks';

const graph = 'https://graph.facebook.com/v27.0/';
const authorization = (config: For<'messenger'>) => 'Bearer ' + config.accessToken;

export async function verifyPage(config: For<'messenger'>) {
  const page = await providerJson(graph + 'me?fields=id', { headers: { authorization: authorization(config) } });
  if (!z.object({ id: z.literal(config.page) }).safeParse(page).success) throw new AppError(409, 'Use a Page token for the selected Page.');
}

const payload = z.object({
  object: z.literal('page'),
  entry: z.array(z.object({
    id: z.string(), messaging: z.array(z.object({
      sender: z.object({ id: z.string() }), recipient: z.object({ id: z.string() }), timestamp: z.number().int().positive(),
      message: z.object({
        mid: z.string().min(1).max(512), text: z.string().max(8192).optional(), is_echo: z.boolean().optional(),
        metadata: z.string().optional(), attachments: z.array(z.unknown()).optional()
      }).optional(),
    })).max(200).optional()
  })).max(100),
});

export async function messengerWebhook(request: Request) {
  const link = await connected('messenger');
  const { page, verifyToken, appSecret } = link.config;
  if (request.method === 'GET') {
    const query = new URL(request.url).searchParams;
    const challenge = query.get('hub.challenge') ?? '';
    if (query.get('hub.mode') !== 'subscribe' || !secretsEqual(verifyToken, query.get('hub.verify_token') ?? '') || !/^\d{1,128}$/.test(challenge)) {
      throw new AppError(403, 'The verify token or challenge does not match.');
    }
    return new Response(challenge, { headers: { 'content-type': 'text/plain', 'cache-control': 'no-store' } });
  }
  const raw = await readBodyBytes(request, 256 * 1024);
  if (!verifyMetaSignature(appSecret, raw, request.headers.get('x-hub-signature-256'))) throw new AppError(403, 'The Messenger signature does not match.');
  let body: unknown;
  try { body = JSON.parse(raw.toString('utf8')); } catch { throw new AppError(400, 'Invalid Messenger payload.'); }
  const parsed = payload.safeParse(body);
  if (!parsed.success) throw new AppError(400, 'Invalid Messenger notification.');
  await transaction(async sql => {
    await connected('messenger', link.owner, sql, link.revision);
    for (const entry of parsed.data.entry) {
      if (entry.id !== page) continue;
      for (const event of entry.messaging ?? []) {
        const msg = event.message;
        if (!msg || (!msg.text && !msg.attachments?.length) || event.timestamp > Date.now() + 60_000) continue;
        const echo = !!msg.is_echo;
        const [source, target] = echo ? [event.recipient.id, event.sender.id] : [event.sender.id, event.recipient.id];
        if (target !== page || source === page || !/^\d{1,40}$/.test(source)) continue;
        const at = new Date(event.timestamp);
        // Replayed notifications must not extend the standard messaging window.
        if ((await sql.query('SELECT 1 FROM messenger_messages WHERE connection_id=$1 AND remote_id=$2', [link.id, msg.mid])).rowCount) continue;
        const thread = (await sql.query<{ id: string }>(
          `INSERT INTO messenger_threads(connection_id,person,last_inbound,updated_at) VALUES ($1,$2,$3,$4)
           ON CONFLICT (connection_id,person) DO UPDATE SET last_inbound=greatest(messenger_threads.last_inbound,EXCLUDED.last_inbound),
             updated_at=greatest(messenger_threads.updated_at,EXCLUDED.updated_at) RETURNING id`,
          [link.id, source, echo ? null : at, at])).rows[0];
        // The delivery echo can arrive before the HTTP response, after it, or
        // even in lieu of a response if the network failed during handoff.
        const metadata = z.uuid().safeParse(msg.metadata);
        if (echo && metadata.success) {
          const matched = await sql.query(
            `UPDATE messenger_messages SET status='sent', remote_id=$3, occurred_at=$4
             WHERE thread_id=$1 AND id=$2 AND status='held' AND body=$5`,
            [thread.id, metadata.data, msg.mid, at, msg.text ?? '']);
          if (matched.rowCount) {
            await audit(null, 'messenger.echo', 'messenger_message', metadata.data, 'Signed send receipt', sql);
            continue;
          }
        }
        await sql.query(
          `INSERT INTO messenger_messages (connection_id,thread_id,status,remote_id,body,occurred_at)
           VALUES ($1,$2,$3,$4,$5,$6) ON CONFLICT (connection_id,remote_id) DO NOTHING`,
          [link.id, thread.id, echo ? 'sent' : 'received', msg.mid, msg.text ?? '[Attachment · view in Messenger]', at]);
      }
    }
  });
  return new Response(null, { status: 200 });
}

export const identitySchema = z.object({ id: z.uuid(), label: z.string().trim().max(100), contact: z.number().int().positive().max(2147483647).nullable().optional() });
export async function identify(user: User, { id, label, contact }: z.infer<typeof identitySchema>) {
  const link = await connected('messenger', user.id);
  if (contact && !await getContact(contact)) throw new AppError(404, 'The contact was not found.');
  return transaction(async sql => {
    await connected('messenger', user.id, sql, link.revision);
    await lockEditableRecords(sql, user, 'contact', contact ? [contact] : []);
    const result = await sql.query('UPDATE messenger_threads SET label=$3,contact_id=$4 WHERE id=$1 AND connection_id=$2',
      [id, link.id, label, contact ?? null]);
    if (!result.rowCount) throw new AppError(404, 'Conversation not found.');
    await audit(user.id, 'messenger.identity', 'messenger_thread', id, 'Updated conversation identity', sql);
    return { saved: true };
  });
}

export const replySchema = z.object({ id: z.uuid(), body: z.string().trim().min(1).max(2000), key: z.uuid() });
export async function reply(owner: string, { id, body, key }: z.infer<typeof replySchema>) {
  const link = await connected('messenger', owner);
  const pending = await transaction(async sql => {
    await connected('messenger', owner, sql, link.revision);
    const thread = (await sql.query<{ person: string; allowed: boolean }>(
      `SELECT person,last_inbound > now()-interval '24 hours' AND last_inbound <= now() AS allowed
       FROM messenger_threads WHERE id=$1 AND connection_id=$2 FOR UPDATE`, [id, link.id])).rows[0];
    if (!thread) throw new AppError(404, 'Conversation not found.');
    const prior = (await sql.query<{ status: string; body: string; thread_id: string }>(
      'SELECT status,body,thread_id FROM messenger_messages WHERE connection_id=$1 AND request_key=$2', [link.id, key])).rows[0];
    if (prior?.status === 'sent' && prior.body === body && prior.thread_id === id) return null;
    if (!thread.allowed) throw new AppError(409, 'The 24-hour response window has closed.');
    const row = (await sql.query<{ id: string }>(
      `INSERT INTO messenger_messages(connection_id,thread_id,status,request_key,body)
       VALUES ($1,$2,'held',$3,$4) ON CONFLICT DO NOTHING RETURNING id`, [link.id, id, key, body])).rows[0];
    if (!row) throw new AppError(409, 'An earlier reply is held or the request was already used. Check Messenger before sending.');
    await sql.query('UPDATE messenger_threads SET updated_at=now() WHERE id=$1', [id]);
    await audit(owner, 'messenger.reserved', 'messenger_message', row.id, 'Reserved a response', sql);
    return { id: row.id, person: thread.person };
  });
  if (!pending) return { sent: true };
  const receipt = await transaction(async sql => {
    const { config } = await connected('messenger', owner, sql, link.revision);
    const fresh = await sql.query(`SELECT 1 FROM messenger_threads t JOIN messenger_messages m ON m.thread_id=t.id
      WHERE t.id=$1 AND m.id=$2 AND t.connection_id=$3 AND m.status='held' AND t.person=$4
        AND t.last_inbound>clock_timestamp()-interval '24 hours' AND t.last_inbound<=clock_timestamp()
        FOR UPDATE OF t,m`, [id,pending.id,link.id,pending.person]);
    if (!fresh.rowCount) throw new AppError(409, 'Check this response and the latest customer message.');
    return providerJson(graph + config.page + '/messages', {
      method: 'POST', headers: { authorization: authorization(config), 'content-type': 'application/json' },
      body: JSON.stringify({ recipient: { id: pending.person }, messaging_type: 'RESPONSE', message: { text: body, metadata: pending.id } }),
    });
  }).catch(async error => {
    if (error instanceof ProviderRefusal) {
      await transaction(async sql => {
        const released = await sql.query("UPDATE messenger_messages SET status='rejected' WHERE id=$1 AND status='held'", [pending.id]);
        if (released.rowCount) await audit(owner, 'messenger.rejected', 'messenger_message', pending.id, 'Page refused the reply', sql);
      });
      throw error;
    }
    return null;
  });
  const parsed = z.object({ recipient_id: z.literal(pending.person), message_id: z.string().min(1).max(512) }).safeParse(receipt);
  if (!parsed.success) throw new AppError(502, 'Reply held. Delivery is uncertain. Check the Page for a response before taking action.');
  await transaction(async sql => {
    // Some external echoes lack metadata. Collapse only the same provider ID
    // in this thread, never two messages that merely share text.
    await sql.query(`DELETE FROM messenger_messages WHERE thread_id=$1 AND remote_id=$2 AND status='sent' AND request_key IS NULL`,
      [id, parsed.data.message_id]);
    const sent = await sql.query(`UPDATE messenger_messages SET status='sent',remote_id=$2 WHERE id=$1 AND status='held'`,
      [pending.id, parsed.data.message_id]);
    if (sent.rowCount) await audit(owner, 'messenger.accepted', 'messenger_message', pending.id, 'Page accepted a response', sql);
  });
  return { sent: true };
}
