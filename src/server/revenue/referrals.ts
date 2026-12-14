// Opt-in referral attribution and a review ledger. No money moves and the partner never receives a customer record.
import { z } from 'zod';
import type { Commission, Partner } from '@/contracts/orders';
import { toMinorUnits } from '@/contracts/revenue';
import { AppError } from '../config';
import { db, transaction, type Sql } from '../db';
import { getContact } from '../directory';
import { audit } from '../events';
import { readBody } from '../http';
import { numberId, page } from '../routes/shared';
import { route } from '../crm/record-route';
import { checkPurchaser } from './privacy';
import { uuid } from './shared';

const create = z.object({
  title: z.string().trim().min(1).max(120), contactId: numberId,
  percent: z.number().min(0.01).max(100).refine(value => Number(value.toFixed(2)) === value), days: z.number().int().min(1).max(365),
});
const record = z.object({
  action: z.enum(['approve', 'pay', 'recover']), amount: z.number().positive(), reference: z.string().trim().min(1).max(120).optional(),
}).refine(item => item.action === 'approve' || item.reference, 'Include the unique reference from the completed transfer.');
const partnerFields = `id, title, email, percent::float8 AS percent, days, (stopped_at IS NULL) AS active`;
const line = `SELECT order_id AS id, 'ORD-' || number AS number, invoice_id AS "invoiceId", title, email,
  expires_at AS "expiresAt", percent::float8, currency, earned::float8, paid::float8, (earned - paid)::float8 AS balance,
  coalesce(approved_amount = earned - paid, false) AS approved,
  coalesce((SELECT json_agg(json_build_object('reference',reference,'amount',amount,'date',recorded_at)
    ORDER BY recorded_at DESC) FROM rev_partner_transfers t WHERE t.order_id = c.order_id), '[]') AS transfers
  FROM rev_commissions c`;

async function requireAdmin(client: Sql, id: string) {
  const allowed = await client.query("SELECT id FROM users WHERE id = $1 AND role = 'admin' AND disabled_at IS NULL FOR SHARE", [id]);
  if (!allowed.rows.length) throw new AppError(403, 'Only an active administrator can manage commissions.');
}

export async function referralOffer(client: Sql, member: string, code: string | null) {
  if (!uuid.safeParse(code).success) return;
  const partner = (await client.query<Pick<Partner,'id' | 'title' | 'days' | 'percent'>>(`SELECT p.id, p.title, p.days, p.percent::float8
    FROM rev_partners p JOIN rev_members m ON m.id = $2 WHERE p.id = $1 AND p.stopped_at IS NULL
    AND m.contact_id <> p.contact_id AND m.email <> p.email`, [code, member])).rows[0];
  return partner;
}

// The caller holds the member and invoice locks. First attribution wins for this order, including after expiry.
export async function attribute(client: Sql, member: string, order: string, code: string) {
  if (!uuid.safeParse(code).success) return false;
  const data = (await client.query<{ days: number; currency: string }>(`SELECT p.days, o.currency
    FROM rev_partners p JOIN rev_members m ON m.id = $2 JOIN rev_orders o ON o.member_id = m.id
    JOIN rev_invoices i ON i.id = o.invoice_id
    WHERE p.id = $1 AND p.stopped_at IS NULL AND m.contact_id <> p.contact_id AND m.email <> p.email
      AND o.id = $3 AND i.status = 'open' AND i.amount_paid = 0 AND o.revoked_at IS NULL FOR SHARE OF p`, [code, member, order])).rows[0];
  if (!data) return false;
  const result = await client.query(`INSERT INTO rev_referrals (order_id,partner_id,expires_at,decimals)
    VALUES ($1,$2,now() + make_interval(days => $3),$4) ON CONFLICT DO NOTHING RETURNING order_id`,
  [order, code, data.days, toMinorUnits(1, data.currency) === 1 ? 0 : 2]);
  if (result.rows.length) await audit(null, 'partner.attributed', 'order', order, code, client);
  return Boolean(result.rows.length);
}

async function transfer(id: string, input: z.infer<typeof record>, user: string) {
  return transaction(async client => {
    await requireAdmin(client, user);
    await client.query(`SELECT r.order_id FROM rev_referrals r JOIN rev_orders o ON o.id = r.order_id
      JOIN rev_invoices i ON i.id = o.invoice_id WHERE r.order_id = $1 FOR UPDATE OF r, i`, [id]);
    // Reload after any concurrent transfer or refund. Approval is only valid at the exact reviewed amount.
    const current = (await client.query<Commission>(line + ' WHERE order_id = $1', [id])).rows[0];
    if (!current || current.balance !== (input.action === 'recover' ? -input.amount : input.amount)) {
      throw new AppError(409, 'The commission changed. Refresh and review it again.');
    }
    if (input.action === 'approve') {
      await client.query(`UPDATE rev_referrals SET approved_amount = $2, approved_at = now(), approved_by = $3 WHERE order_id = $1`,
      [id, input.amount, user]);
    } else {
      if (input.action === 'pay' && !current.approved) throw new AppError(409, 'Payment requires approval of the latest commission amount.');
      const result = await client.query(`INSERT INTO rev_partner_transfers(order_id, reference, amount, recorded_by)
        VALUES ($1,$2,$3,$4) ON CONFLICT (reference) DO NOTHING RETURNING id`, [id, input.reference, current.balance, user]);
      if (!result.rows.length) throw new AppError(409, 'That transfer reference was already recorded.');
    }
    await audit(user, 'partner.' + input.action, 'order', id, `${input.amount} ${current.currency}`, client);
    return { ok: true };
  });
}

export const partnerEndpoints = [
  route('GET', /^revenue\/partners$/, async ({ query }) => {
    const items = (await db.query<Partner>(`SELECT ${partnerFields} FROM rev_partners ORDER BY created_at DESC,id LIMIT 25 OFFSET $1`, [(page(query) - 1) * 25])).rows;
    const total = (await db.query<{ n: number }>('SELECT count(*)::int AS n FROM rev_partners')).rows[0].n;
    return { items, total };
  }, 'admin'),
  route('POST', /^revenue\/partners$/, async ({ request, user }) => {
    const input = await readBody(request, create);
    const contact = await getContact(input.contactId);
    if (!contact || !z.email().safeParse(contact.email).success) throw new AppError(400, 'Choose a partner with an email address.');
    return transaction(async client => {
      await requireAdmin(client, user.id);
      await checkPurchaser(client, contact.email);
      const item = (await client.query<Partner>(`INSERT INTO rev_partners(title,contact_id,email,percent,days,created_by)
        VALUES ($1,$2,$3,$4,$5,$6) RETURNING ${partnerFields}`, [input.title, contact.id, contact.email.trim().toLowerCase(), input.percent, input.days, user.id])).rows[0];
      await audit(user.id, 'partner.created', 'partner', item.id, input.title, client);
      return item;
    });
  }, 'admin'),
  route('POST', /^revenue\/partners\/([0-9a-f-]{36})\/stop$/, async ({ params, user }) => transaction(async client => {
    await requireAdmin(client, user.id);
    const id = uuid.parse(params[0]);
    const stopped = await client.query('UPDATE rev_partners SET stopped_at = now() WHERE id = $1 AND stopped_at IS NULL RETURNING id', [id]);
    if (!stopped.rows.length) throw new AppError(409, 'This partner link is unavailable.');
    await audit(user.id, 'partner.stopped', 'partner', id, '', client);
    return { ok: true };
  }), 'admin'),
  route('GET', /^revenue\/commissions$/, async ({ query }) => {
    const items = (await db.query<Commission>(line + ' ORDER BY accepted_at DESC, order_id LIMIT 25 OFFSET $1', [(page(query) - 1) * 25])).rows;
    const total = (await db.query<{ n: number }>('SELECT count(*)::int AS n FROM rev_referrals')).rows[0].n;
    return { items, total };
  }, 'admin'),
  route('POST', /^revenue\/commissions\/([0-9a-f-]{36})$/, async ({ request, params, user }) =>
    transfer(uuid.parse(params[0]), await readBody(request, record), user.id), 'admin'),
];
