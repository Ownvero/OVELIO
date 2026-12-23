// Contract revisions, consent and operating limits are recorded in docs/release/INTEROPERABILITY.md.
import { createHash, createHmac } from 'node:crypto';
import { z } from 'zod';
import { AppError, secretsEqual } from './config';
import { db, transaction } from './db';
import { isDevPreviewMode } from './dev-preview';
import { audit } from './events';
import { readBody } from './http';
import { postWebhook, webhookPolicy } from './outbound';
import { schedulePlatformJob } from './platform/jobs';
import { route } from './routes/shared';

const envelope = z.object({
  type:z.literal('envelope.completed'),timestamp:z.iso.datetime(),
  data:z.object({owner:z.object({id:z.string()}),envelope:z.object({
    id:z.string().regex(/^[a-zA-Z0-9_-]{1,150}$/),object:z.literal('envelope'),status:z.literal('completed'),
    completedAt:z.iso.datetime(),files:z.object({signed:z.string()}),
  })}),
});

export async function acceptCompletion(headers: Headers, raw: Buffer) {
  const secret = process.env.OWNVERO_SIGN_WEBHOOK_SECRET;
  const owner = process.env.OWNVERO_SIGN_OWNER_ID;
  if (isDevPreviewMode() || !owner || !secret || !/^whsec_[a-zA-Z0-9+/]{43}=$/.test(secret)) throw new AppError(404,'Receipt endpoint unavailable.');
  const id = headers.get('webhook-id') ?? '';
  const at = headers.get('webhook-timestamp') ?? '';
  const signature = createHmac('sha256',Buffer.from(secret.slice(6),'base64')).update(id+'.'+at+'.').update(raw).digest('base64');
  const signatures = (headers.get('webhook-signature') ?? '').split(' ');
  if (!/^msg_[a-f0-9]{32}$/.test(id) || !/^\d{10}$/.test(at) || Math.abs(Math.floor(Date.now()/1000)-Number(at))>300 ||
      !signatures.some(value => secretsEqual('v1,'+signature,value))) throw new AppError(401,'Invalid or expired receipt.');
  let json: unknown;
  try { json = JSON.parse(raw.toString('utf8')); } catch { throw new AppError(400,'Invalid JSON.'); }
  const {data} = envelope.parse(json);
  const ref = data.envelope;
  if (data.owner.id !== owner || ref.files.signed !== '/api/v1/envelopes/'+ref.id+'/files/signed') throw new AppError(403,'Unexpected owner or file.');
  const digest = createHash('sha256').update(raw).digest('hex');
  return transaction(async sql => {
    const inserted = await sql.query(`INSERT INTO signing_receipts
      (delivery,owner_ref,envelope_ref,signed_path,completed_at,payload_sha256)
      VALUES ($1,$2,$3,$4,$5,$6) ON CONFLICT DO NOTHING RETURNING delivery`,[id,owner,ref.id,ref.files.signed,ref.completedAt,digest]);
    if (!inserted.rows.length) {
      const same = await sql.query('SELECT 1 FROM signing_receipts WHERE delivery=$1 AND payload_sha256=$2',[id,digest]);
      if (!same.rows.length) throw new AppError(409,'Delivery ID previously used with a different body.');
    } else await audit(null,'receipt','ownvero_sign',id,ref.id,sql);
    return {accepted:true,duplicate:!inserted.rows.length};
  });
}

type Payment = {id:string; amount:string; currency:string};
export function ownveroRankPayload(payment: Payment, landing: string) {
  const page = new URL(landing);
  if (page.protocol !== 'https:' || page.username || page.password || payment.currency !== 'GBP' || !/^\d{1,12}(\.\d{1,2})?$/.test(payment.amount)) {
    throw new AppError(400,'Use a GBP payment and a public HTTPS landing page.');
  }
  return {eventType:'conversion', externalRef:'payment:'+payment.id,landingUrl:page.origin+page.pathname,
    valuePence:Math.round(Number(payment.amount)*100)};
}

function ownveroRankConfig() {
  const key = process.env.OWNVERO_RANK_WEBHOOK_SECRET;
  const target = process.env.OWNVERO_RANK_WEBHOOK_URL;
  if (isDevPreviewMode() || !target || !key || key.length<24) throw new AppError(409,'Ownvero Rank is not connected.');
  const url = new URL(target);
  if (url.protocol!=='https:' || url.search || !/^\/api\/webhooks\/ownvero-crm\/[a-zA-Z0-9_-]+$/.test(url.pathname)) throw new AppError(409,'Check the Ownvero Rank project endpoint.');
  webhookPolicy(url);
  return {key,url};
}

const approval = z.strictObject({payment:z.uuid(),landing:z.url({protocol:/^https$/}).max(1500)});
export const ownveroEndpoints = [
  route('GET',/^enterprise\/receipts$/,async () => (await db.query(
    'SELECT delivery,envelope_ref,signed_path,completed_at,payload_sha256 FROM signing_receipts WHERE owner_ref=$1 ORDER BY received_at DESC LIMIT 50',
    [process.env.OWNVERO_SIGN_OWNER_ID ?? null])).rows,'admin'),
  route('POST',/^enterprise\/signal$/,async ({request,user}) => {
    const {payment,landing} = await readBody(request,approval);
    const {url} = ownveroRankConfig();
    return transaction(async sql => {
      const row = (await sql.query<Payment & {access_version:string}>(
        `SELECT p.id,p.amount,p.currency,u.access_version FROM rev_payments p JOIN users u ON u.id=$2
         WHERE u.role='admin' AND u.disabled_at IS NULL AND p.id=$1 AND p.refunded=0 FOR SHARE OF u,p`,
        [payment,user.id])).rows[0];
      if (!row) throw new AppError(404,'Active payment not found.');
      const body = ownveroRankPayload(row,landing);
      const inserted = await sql.query(`INSERT INTO ownvero_rank_exports(payment_id,actor_id,approved_version,landing,target)
        VALUES($1,$2,$3,$4,$5) ON CONFLICT DO NOTHING RETURNING payment_id`,[payment,user.id,row.access_version,body.landingUrl,url.href]);
      if (!inserted.rows.length) throw new AppError(409,'This payment was already approved.');
      await audit(user.id,'approve','ownvero_rank',payment,url.host,sql);
      await schedulePlatformJob('signal.conversion',payment,{payment},{client:sql});
      return {queued:true};
    });
  },'admin'),
];

export async function exportPayment({payment}: {payment:string}) {
  const row = (await db.query<Payment & {actor_id:string; landing:string; target:string}>(
    `SELECT p.id,p.amount,p.currency,x.actor_id,x.landing,x.target FROM ownvero_rank_exports x
     JOIN users u ON u.id=x.actor_id AND u.role='admin' AND u.disabled_at IS NULL AND u.access_version=x.approved_version
     JOIN rev_payments p ON p.id=x.payment_id AND p.refunded=0 WHERE x.payment_id=$1 AND x.sent_at IS NULL`,[payment])).rows[0];
  if (!row) return;
  const {url,key} = ownveroRankConfig();
  if (row.target !== url.href) throw new Error('Ownvero Rank project binding changed.');
  const at = String(Date.now());
  const body = JSON.stringify(ownveroRankPayload(row,row.landing));
  const status = await postWebhook(url,body,{'content-type':'application/json','x-ownvero-rank-timestamp':at,
    'x-ownvero-rank-signature':'sha256='+createHmac('sha256',key).update(at+'.'+body).digest('hex')});
  if (![200,201].includes(status)) throw new Error('Ownvero Rank did not confirm the conversion.');
  await transaction(async sql => {
    const updated = await sql.query('UPDATE ownvero_rank_exports SET sent_at=now() WHERE payment_id=$1 AND sent_at IS NULL RETURNING payment_id',[payment]);
    if (updated.rows.length) await audit(row.actor_id,'accepted','ownvero_rank',payment,url.host,sql);
  });
}
