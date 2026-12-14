import { createHash } from 'node:crypto';
import type { User } from '@/contracts';
import { lockEditScope, recordVisible } from '../crm/record-access';
import type { ChannelConsentState, ChannelMessage, ChannelSendResult, MessagingChannel } from '@/contracts/channels';
import type { DirectoryContact } from '@/contracts/platform';
import { renderMergeTags } from '@/contracts/merge-tags';
import { AppError } from '../config';
import { db, transaction } from '../db';
import type { Sql } from '../db';
import { isDevPreviewMode } from '../dev-preview';
import { getContact, listAllContacts, upsertContact } from '../directory';
import { audit, emitEvent } from '../events';
import { providerBlockers, twilioConfig, twilioSend, whatsappConfig, whatsappSend } from './providers';
import type { ProviderReply, WhatsAppPayload } from './providers';

export const channelLabels: Record<MessagingChannel, string> = { sms: 'SMS', whatsapp: 'WhatsApp' };
const WINDOW_MS = 24 * 60 * 60 * 1000;

/** A phone number in E.164 (+ and up to 15 digits), or null. National numbers without a country code are not guessed. */
export function normalizePhone(raw: string | null | undefined): string | null {
  if (!raw) return null;
  let value = raw.trim().replace(/^whatsapp:/i, '').replace(/\(0\)/g, '').replace(/[\s().\-/]/g, '');
  if (value.startsWith('00')) value = '+' + value.slice(2);
  return /^\+[1-9]\d{6,14}$/.test(value) ? value : null;
}

/* ── Consent ─────────────────────────────────────────────────────────────────────────────────────────────── */

type ConsentRow = { status: 'opted_in' | 'opted_out'; evidence: string; source: string; created_at: Date };

export async function channelConsent(channel: MessagingChannel, address: string, client: Sql = db): Promise<ChannelConsentState> {
  const row = (await client.query<ConsentRow>(
    'SELECT status, evidence, source, created_at FROM channel_consents WHERE channel = $1 AND address = $2 ORDER BY id DESC LIMIT 1',
    [channel, address])).rows[0];
  return row ? { status: row.status, evidence: row.evidence, source: row.source, at: row.created_at.toISOString() } : { status: 'none', evidence: '', source: '', at: null };
}

// Old direct sends have no contact_id. An unlinked message or a second
// contact with the same phone number cannot bypass the first contact's scope.
export function visibleNumber(viewer: string, address: string) {
  return `NOT EXISTS (
    SELECT 1 FROM (
      SELECT contact_id FROM channel_messages prior WHERE prior.address=${address} AND prior.contact_id IS NOT NULL
      UNION SELECT contact_id FROM channel_consents evidence WHERE evidence.address=${address} AND evidence.contact_id IS NOT NULL
    ) known WHERE NOT ${recordVisible(viewer,{contactId:'known.contact_id'})}
  )`;
}

export async function assertNumberVisible(client: Sql, viewer: string, address: string) {
  const permitted = await client.query(`SELECT 1 WHERE ${visibleNumber('$1','$2')}`,[viewer,address]);
  if (!permitted.rowCount) throw new AppError(403,'This number has restricted contact history.');
}

async function lockDestination(client: Sql, channel: MessagingChannel, address: string) {
  await client.query('SELECT pg_advisory_xact_lock(64337019,hashtext($1))',[channel + ':' + address]);
}

export async function recordChannelConsent(input: {
  channel: MessagingChannel; address: string; contactId?: number | null; status: 'opted_in' | 'opted_out'; evidence: string; source: string; userId?: string | null;
}, client: Sql = db): Promise<void> {
  if (client === db) return transaction(sql => recordChannelConsent(input,sql));
  await lockDestination(client,input.channel,input.address);
  if (input.userId) await assertNumberVisible(client,input.userId,input.address);
  const evidence = input.evidence.trim().slice(0, 500);
  if (evidence.length < 3) throw new AppError(400, 'Record where and when the contact gave or withdrew consent.');
  await client.query(
    `INSERT INTO channel_consents (channel, address, contact_id, status, evidence, source, recorded_by) VALUES ($1, $2, $3, $4, $5, $6, $7)`,
    [input.channel, input.address, input.contactId ?? null, input.status, evidence, input.source.slice(0, 120), input.userId ?? null]);
  await audit(input.userId ?? null, `channel.consent_${input.status}`, 'channel_consent', `${input.channel}:${input.address}`,
    `${channelLabels[input.channel]} ${input.status === 'opted_in' ? 'consent recorded' : 'opt-out recorded'}: ${evidence}`, client);
}

/** When WhatsApp's customer-service window (24 hours from the customer's last message) closes, or null if closed. */
export async function whatsappWindowEndsAt(address: string, client: Sql = db): Promise<Date | null> {
  const last = (await client.query<{ at: Date | null }>(
    `SELECT max(created_at) AS at FROM channel_messages WHERE channel = 'whatsapp' AND direction = 'inbound' AND address = $1`, [address])).rows[0]?.at;
  if (!last) return null;
  const ends = new Date(last.getTime() + WINDOW_MS);
  return ends.getTime() > Date.now() ? ends : null;
}

/** Opt-out and opt-in keywords, matched against the whole message. Twilio's default opt-in YES is left out on purpose. */
const stopWords = new Set(['STOP', 'STOPALL', 'UNSUBSCRIBE', 'CANCEL', 'END', 'QUIT', 'OPTOUT', 'REVOKE']);
const startWords = new Set(['START', 'UNSTOP']);
export function consentKeyword(body: string): 'stop' | 'start' | null {
  const word = body.trim().replace(/[\s.!]+$/, '').toUpperCase();
  return stopWords.has(word) ? 'stop' : startWords.has(word) ? 'start' : null;
}

/* ── Sending ─────────────────────────────────────────────────────────────────────────────────────────────── */

type Common = {
  /** The number to send to. Defaults to the contact's phone number. */
  to?: string;
  contactId?: number | null;
  /** Where it came from: 'flow:<id>', 'sales:<user id>'. */
  source: string;
  createdBy?: string | null;
  role?: User['role'];
  verifyAuthority?: (client: Sql) => boolean | Promise<boolean>;
  /** The same key never sends twice; the first result is returned. */
  idempotencyKey?: string;
};
export type SmsInput = Common & { body: string };
export type WhatsAppInput = Common & {
  /** Free-form text. Only allowed inside the 24-hour customer-service window. */
  body?: string;
  /** An approved message template. Required outside the window. */
  template?: { name: string; language: string; parameters?: string[] };
};

type Stored = { id: string; status: ChannelSendResult['status'] | 'sending'; status_reason: string };

function contactValues(contact: DirectoryContact | null): Record<string, string> {
  return {
    'contact.first_name': contact?.firstName ?? '', 'contact.last_name': contact?.lastName ?? '', 'contact.full_name': contact ? contact.name : '',
    'contact.email': contact?.email ?? '', 'contact.company': contact?.company ?? '', 'contact.position': contact?.position ?? '',
    'contact.phone': contact?.phone ?? '', current_year: String(new Date().getFullYear()),
  };
}

const plain = (value: string) => value.normalize('NFC').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '').replace(/\r\n?/g, '\n').trim();

function asResult(row: Stored, duplicate: boolean): ChannelSendResult {
  return row.status === 'sending'
    ? { messageId: row.id, status: 'not_sent', reason: 'A send with this key is still in progress.', duplicate }
    : { messageId: row.id, status: row.status, reason: row.status_reason, duplicate };
}

type Sender = (address: string) => Promise<ProviderReply>;

async function recipient(input: Common) {
  const contact = input.contactId ? await getContact(input.contactId) : null;
  if (input.contactId && !contact) throw new AppError(404, 'That contact was not found.');
  const address = normalizePhone(input.to ?? contact?.phone);
  if (!address) throw new AppError(400, 'Add a phone number in international format, such as +44 7700 900123.');
  return { contact, address };
}

const hold = 'Delivery unconfirmed. Do not retry. An administrator must check provider history in Settings → SMS & WhatsApp.';

async function dispatch(channel: MessagingChannel, input: Common, target: { contact: DirectoryContact | null; address: string },
  content: { body: string; template: WhatsAppInput['template'] | null },
  prepare: (client: Sql) => Promise<Sender | null>, extraCheck?: (address: string, client: Sql) => Promise<string | null>): Promise<ChannelSendResult> {
  const { contact, address } = target;
  const source = input.source.slice(0, 120);
  const contactId = contact?.id ?? input.contactId ?? null;
  const fingerprint = createHash('sha256').update(JSON.stringify([channel,address,contactId,source,input.createdBy ?? null,content])).digest('hex');
  const check = async (client: Sql) => {
    if (input.createdBy) {
      const actor = (await client.query<{ id:string; role:User['role'] }>(
        "SELECT id,role FROM users WHERE id=$1 AND disabled_at IS NULL AND role IN ('admin','marketer') FOR SHARE", [input.createdBy])).rows[0];
      if (!actor || (input.role && actor.role !== input.role)) throw new AppError(403, 'Sender access changed.');
      await lockEditScope(client,actor,{ contactId });
      await assertNumberVisible(client,actor.id,address);
    }
    if (input.verifyAuthority && !await input.verifyAuthority(client)) throw new AppError(403,'The workflow no longer has permission to send.');
  };

  // Commit the hold first. A terminated process must leave a record that also
  // stops a fresh request ID, even when the provider response was never saved.
  const claim = await transaction(async client => {
    await check(client);
    await lockDestination(client,channel,address);
    const earlier = (await client.query<Stored & { payload_hash:string | null }>(
      `SELECT id,status,status_reason,payload_hash FROM channel_messages
       WHERE idempotency_key=$1 OR (channel=$2 AND address=$3 AND status='unconfirmed')
       ORDER BY (idempotency_key=$1) DESC NULLS LAST LIMIT 1`,[input.idempotencyKey ?? null,channel,address])).rows[0];
    if (earlier) {
      if (earlier.payload_hash !== fingerprint) throw new AppError(409, 'A prior handoff needs review or this key belongs to a different request.');
      return { duplicate:true as const, result:asResult(earlier,true) };
    }
    const reserved = (await client.query<{id:string}>(
      `INSERT INTO channel_messages(channel,direction,status,status_reason,contact_id,address,body,template_name,template_language,
          source,idempotency_key,created_by,payload_hash)
       VALUES ($1,'outbound','unconfirmed',$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
       ON CONFLICT (idempotency_key) DO NOTHING RETURNING id`,
      [channel,hold,contactId,address,content.body,content.template?.name ?? null,content.template?.language ?? null,
        source,input.idempotencyKey ?? null,input.createdBy ?? null,fingerprint])).rows[0];
    if (!reserved) throw new AppError(409,'This request ID was already used.');
    return { duplicate:false as const, id:reserved.id };
  });
  if (claim.duplicate) return claim.result;

  let dispatched = false;
  try {
    return await transaction(async client => {
      await check(client);
      const live = await client.query("SELECT 1 FROM channel_messages WHERE id=$1 AND status='unconfirmed' FOR UPDATE",[claim.id]);
      if (!live.rowCount) throw new AppError(409,'The handoff has already been reviewed.');
      const finish = async (status: ChannelSendResult['status'], reason: string, reply?: ProviderReply) => {
        await client.query(
          `UPDATE channel_messages SET status=$2,status_reason=$3,provider_message_id=$4,delivery_status=$5,
             delivery_updated_at=CASE WHEN $5::text IS NULL THEN NULL ELSE now() END,
             sent_at=CASE WHEN $2='sent' THEN now() END WHERE id=$1`,
          [claim.id,status,reason,reply?.ok ? reply.providerMessageId : null,reply?.ok ? reply.providerStatus : null]);
        if (status === 'sent') await emitEvent({
          type: channel === 'sms' ? 'sms.sent' : 'whatsapp.sent', contactId, entityType:'channel_message', entityId:claim.id,
          source, actorId:input.createdBy ?? null, idempotencyKey:`${channel}.sent:${claim.id}`,
          properties:{ to:address, preview:(content.template ? `Template ${content.template.name}` : content.body).slice(0,280) },
        },client);
        return {messageId:claim.id,status,reason,duplicate:false};
      };
      const send = await prepare(client);
      await lockDestination(client,channel,address);
      const refusal = extraCheck ? await extraCheck(address,client) : null;
      const consent = await channelConsent(channel,address,client);
      if (consent.status !== 'opted_in') {
        return finish('blocked',consent.status === 'opted_out'
          ? `Not sent: ${address} opted out of ${channelLabels[channel]} (${consent.evidence}).`
          : `Not sent: no ${channelLabels[channel]} consent is recorded for ${address}. Record it with evidence first.`);
      }
      if (refusal) return finish('blocked',refusal);
      if (!send) {
        const blocking = providerBlockers();
        return finish('not_sent', isDevPreviewMode() && blocking.length
          ? 'Not sent: the developer preview never contacts SMS or WhatsApp providers. The message is stored here.'
          : blocking.length ? `Not sent: ${blocking[0]}`
            : `Not sent: ${channel === 'sms' ? 'Twilio SMS' : 'WhatsApp Business'} is not connected. An admin can connect it in Settings › SMS & WhatsApp.`);
      }
      if (input.verifyAuthority && !await input.verifyAuthority(client)) throw new AppError(403,'Workflow access changed before dispatch.');
      dispatched = true;
      const receipt = await send(address);
      if (receipt.ok) return finish('sent',`Accepted by ${channel === 'sms' ? 'Twilio' : 'WhatsApp'}.`,receipt);
      if (receipt.refusal === 'opted_out') {
        await recordChannelConsent({channel,address,contactId,status:'opted_out',source:`${channel}:provider`,
          evidence:`${channel === 'sms' ? 'Twilio' : 'WhatsApp'} reported the number opted out (error ${receipt.code}) on ${new Date().toISOString()}`},client);
      }
      return finish(receipt.refusal ? 'blocked' : 'failed',receipt.reason,receipt);
    });
  } catch (error) {
    // A network failure, malformed receipt, uniqueness conflict or failed local
    // commit can all occur after provider acceptance. Never clear the hold.
    if (dispatched) return {messageId:claim.id,status:'unconfirmed',reason:hold,duplicate:false};
    await db.query(`UPDATE channel_messages SET status='blocked',status_reason='The dispatch check failed.'
      WHERE id=$1 AND status='unconfirmed'`,[claim.id]);
    throw error;
  }
}

/** Sends one SMS through Twilio. Exported for workflow steps (send_sms). */
export async function sendSms(input: SmsInput): Promise<ChannelSendResult> {
  const target = await recipient(input);
  const body = renderMergeTags(plain(input.body ?? ''), contactValues(target.contact), { html: false });
  if (!body) throw new AppError(400, 'Write the message.');
  if (body.length > 1600) throw new AppError(400, 'Keep SMS messages under 1,600 characters.');
  return dispatch('sms', input, target, { body, template: null }, async client => {
    const config = await twilioConfig(client);
    return config ? address => twilioSend(config, address, body) : null;
  });
}

/** Sends one WhatsApp message through the Cloud API. Exported for workflow steps (send_whatsapp). */
export async function sendWhatsApp(input: WhatsAppInput): Promise<ChannelSendResult> {
  const target = await recipient(input);
  const template = input.template?.name?.trim()
    ? { name: input.template.name.trim(), language: (input.template.language || 'en').trim(), parameters: (input.template.parameters ?? []).map(value => plain(String(value)).slice(0, 1024)) }
    : null;
  if (template && (!/^[a-z0-9_]{1,512}$/.test(template.name) || !/^[a-z]{2,3}(_[A-Z]{2})?$/.test(template.language))) {
    throw new AppError(400, 'Enter the approved template name (lowercase, digits and underscores) and a language code such as en or en_US.');
  }
  const body = template ? '' : renderMergeTags(plain(input.body ?? ''), contactValues(target.contact), { html: false });
  if (!template && !body) throw new AppError(400, 'Write the message or choose an approved template.');
  if (body.length > 4096) throw new AppError(400, 'Keep WhatsApp messages under 4,096 characters.');
  const payload: WhatsAppPayload = template ? { kind: 'template', ...template } : { kind: 'text', body };
  return dispatch('whatsapp', input, target, { body, template }, async client => {
    const config = await whatsappConfig(client);
    return config ? address => whatsappSend(config, address, payload) : null;
  }, async (address,client) => {
    if (template || await whatsappWindowEndsAt(address,client)) return null;
    return 'Not sent: the 24-hour customer-service window is closed (the customer has not messaged in the last 24 hours). Choose an approved template.';
  });
}

/* ── Inbound ─────────────────────────────────────────────────────────────────────────────────────────────── */

/** Finds the contact for a number: earlier messages and consent first, then the directory. Creates one when none matches. */
export async function contactForPhone(channel: MessagingChannel, address: string, name?: string): Promise<number> {
  const linked = (await db.query<{ contact_id: string }>(
    `SELECT contact_id FROM (
       SELECT contact_id, created_at FROM channel_messages WHERE address = $1 AND contact_id IS NOT NULL
       UNION ALL SELECT contact_id, created_at FROM channel_consents WHERE address = $1 AND contact_id IS NOT NULL
     ) known ORDER BY created_at DESC LIMIT 1`, [address])).rows[0];
  if (linked) return Number(linked.contact_id);
  const match = (await listAllContacts(5000)).find(contact => normalizePhone(contact.phone) === address);
  if (match) return match.id;
  // The directory is keyed by email, so a number with no contact gets an address in the reserved .invalid domain,
  // which can never receive mail. Replace it when the real address is known.
  const [firstName, ...rest] = (name ?? '').trim().slice(0, 120).split(/\s+/);
  const { contact } = await upsertContact({
    email: `phone-${address.slice(1)}@${channel}.invalid`, phone: address, firstName: firstName || undefined, lastName: rest.join(' ') || undefined,
    tags: [channel === 'sms' ? 'sms' : 'whatsapp'], source: `${channelLabels[channel]}: first message from ${address}`,
  });
  return contact.id;
}

export type InboundMessage = { channel: MessagingChannel; providerMessageId: string; from: string; body: string; at?: Date; profileName?: string };

/** Stores one inbound message. A redelivery of the same provider message id changes nothing. */
export async function receiveChannelMessage(input: InboundMessage): Promise<{ stored: boolean; messageId: string | null; contactId: number | null; keyword: 'stop' | 'start' | null }> {
  const address = normalizePhone(input.from);
  if (!address || !input.providerMessageId) return { stored: false, messageId: null, contactId: null, keyword: null };
  const known = (await db.query<{ id: string; contact_id: string | null }>(
    'SELECT id, contact_id FROM channel_messages WHERE channel = $1 AND provider_message_id = $2', [input.channel, input.providerMessageId])).rows[0];
  if (known) return { stored: false, messageId: known.id, contactId: known.contact_id == null ? null : Number(known.contact_id), keyword: null };
  const contactId = await contactForPhone(input.channel, address, input.profileName);
  const body = plain(input.body).slice(0, 4096);
  const at = input.at && input.at.getTime() <= Date.now() ? input.at : new Date();
  const inserted = (await db.query<{ id: string }>(
    `INSERT INTO channel_messages (channel, direction, status, status_reason, contact_id, address, body, source, provider_message_id, created_at)
     VALUES ($1, 'inbound', 'received', '', $2, $3, $4, $5, $6, $7)
     ON CONFLICT (channel, provider_message_id) WHERE provider_message_id IS NOT NULL DO NOTHING RETURNING id`,
    [input.channel, contactId, address, body, `${input.channel}:inbound`, input.providerMessageId, at])).rows[0];
  if (!inserted) return { stored: false, messageId: null, contactId, keyword: null };
  const keyword = consentKeyword(body);
  if (keyword) {
    await recordChannelConsent({
      channel: input.channel, address, contactId, status: keyword === 'stop' ? 'opted_out' : 'opted_in', source: `${input.channel}:keyword`,
      evidence: `Replied "${body.slice(0, 20)}" by ${channelLabels[input.channel]} from ${address} on ${at.toISOString()} (message ${input.providerMessageId.slice(0, 80)})`,
    });
  }
  await emitEvent({
    type: input.channel === 'sms' ? 'sms.received' : 'whatsapp.received', contactId, entityType: 'channel_message', entityId: inserted.id,
    source: `${input.channel}:inbound`, occurredAt: at, idempotencyKey: `${input.channel}.received:${input.providerMessageId}`,
    properties: { from: address, preview: body.slice(0, 280), keyword },
  });
  return { stored: true, messageId: inserted.id, contactId, keyword };
}

const deliveryRank: Record<string, number> = {
  accepted: 1, scheduled: 1, queued: 1, sending: 2, sent: 3, delivered: 4, undelivered: 4, failed: 4, canceled: 4, read: 5,
};

/**
 * Applies a provider's delivery status to the outbound message with that provider id. Only provider data is stored,
 * and a late callback never moves a message back (a "sent" arriving after "delivered" is ignored).
 */
export async function applyDeliveryStatus(input: { channel: MessagingChannel; providerMessageId: string; status: string; error?: string | null; at?: Date }) {
  const status = input.status.toLowerCase().replace(/[^a-z_]/g, '').slice(0, 40);
  if (!status || !input.providerMessageId) return false;
  const current = (await db.query<{ id: string; delivery_status: string | null; contact_id: string | null; address: string }>(
    `SELECT id, delivery_status, contact_id, address FROM channel_messages WHERE channel = $1 AND provider_message_id = $2 AND direction = 'outbound'`,
    [input.channel, input.providerMessageId])).rows[0];
  if (!current) return false;
  const rank = deliveryRank[status] ?? 4;
  if (current.delivery_status && (deliveryRank[current.delivery_status] ?? 4) > rank) return false;
  const updated = await db.query(
    `UPDATE channel_messages SET delivery_status = $2, delivery_error = $3, delivery_updated_at = $4
     WHERE id = $1 AND delivery_status IS NOT DISTINCT FROM $5`,
    [current.id, status, input.error?.slice(0, 300) || null, input.at ?? new Date(), current.delivery_status]);
  return (updated.rowCount ?? 0) > 0;
}

/* ── Reads ───────────────────────────────────────────────────────────────────────────────────────────────── */

type MessageRow = {
  id: string; channel: MessagingChannel; direction: 'outbound' | 'inbound'; status: ChannelMessage['status']; status_reason: string;
  delivery_status: string | null; delivery_error: string | null; address: string; body: string; template_name: string | null;
  contact_id: string | null; created_at: Date;
};

export const messageColumns = 'id, channel, direction, status, status_reason, delivery_status, delivery_error, address, body, template_name, contact_id, created_at';

export function toChannelMessage(row: MessageRow): ChannelMessage {
  return {
    id: row.id, channel: row.channel, direction: row.direction, status: row.status, statusReason: row.status_reason,
    deliveryStatus: row.delivery_status, deliveryError: row.delivery_error, address: row.address, body: row.body,
    templateName: row.template_name, contactId: row.contact_id == null ? null : Number(row.contact_id), createdAt: row.created_at.toISOString(),
  };
}

export async function channelMessages(filter: { contactId?: number; address?: string | null; limit?: number; viewer?: User }): Promise<ChannelMessage[]> {
  const { rows } = await db.query<MessageRow>(
    `SELECT ${messageColumns} FROM channel_messages
     WHERE ($1::bigint IS NULL OR contact_id = $1 OR ($2::text IS NOT NULL AND address = $2 AND contact_id IS NULL))
       AND ($4::uuid IS NULL OR ${recordVisible('$4',{contactId:'contact_id'})}) ORDER BY created_at DESC LIMIT $3`,
    [filter.contactId ?? null, filter.address ?? null, Math.min(filter.limit ?? 30, 200), filter.viewer?.id ?? null]);
  return rows.map(toChannelMessage);
}

