import { createHash } from 'node:crypto';
import { z } from 'zod';
import type { Course, Order, Orders } from '@/contracts/orders';
import { priceLine } from '@/contracts/revenue';
import { AppError } from '../config';
import { db, transaction, type Sql } from '../db';
import { getContact } from '../directory';
import { audit } from '../events';
import { readBody } from '../http';
import { numberId, page, route } from '../routes/shared';
import { loadProduct } from './catalog';
import { issueInvoice } from './invoices';
import { checkPurchaser } from './privacy';
import { currency, money, newToken, uuid } from './shared';

export const portalDigest = (secret: string) => createHash('sha256').update(secret).digest('hex');
const title = z.string().trim().min(1).max(120);
const lesson = z.object({
  image: z.string().regex(/^\/media\/[a-f0-9-]{36}\/[\w.-]{1,120}\.(png|jpe?g|webp|gif)$/).optional(), alt: z.string().trim().max(300).optional(),
  module: title, title, body: z.string().trim().min(1).max(8000), day: z.number().int().min(0),
  question: z.string().trim().max(300), answer: z.string().trim().max(120),
}).refine(item => !item.image || item.alt, 'Describe the lesson image.').refine(item => Boolean(item.question) === Boolean(item.answer), 'Supply both the question and its answer, or leave both blank.');
const courseInput = z.object({
  productId: uuid, title, days: z.number().int().min(1).max(3650), lessons: z.array(lesson).min(1).max(50),
}).refine(c => c.lessons.every((item, i) => item.day < c.days && item.day >= (c.lessons[i - 1]?.day ?? 0)),
  'Keep release days in order and within the membership term.');
const orderInput = z.object({
  requestId: uuid, contactId: numberId, productId: uuid, courseId: uuid.nullable().default(null),
  trialDays: z.number().int().min(0).max(30).default(0), total: money, currency,
}).refine(value => !value.trialDays || value.courseId, 'Trials require a course.');

const courseFields = 'id, title, days, product_id AS "productId", jsonb_array_length(lessons) AS lessons';
const orderFields = `SELECT o.id, 'ORD-' || o.number AS number, o.invoice_id AS "invoiceId", o.invoice_number AS "invoiceNumber",
  m.name AS customer, m.email, o.product_name AS product, o.total::float8, o.currency, o.amount_paid::float8 AS paid,
  o.amount_refunded::float8 AS refunded, o.status, c.title AS course, o.ends_at AS "endsAt",
  coalesce(jsonb_array_length(c.lessons), 0) AS lessons,
  (SELECT count(p.passed_at)::int FROM rev_progress p WHERE p.member_id = m.id AND p.course_id = o.course_id) AS passed,
  coalesce((SELECT sum(p.attempts)::int FROM rev_progress p WHERE p.member_id = m.id AND p.course_id = o.course_id), 0) AS attempts
  FROM rev_order_access o JOIN rev_members m ON m.id = o.member_id LEFT JOIN rev_courses c ON c.id = o.course_id`;

async function admin(client: Sql, actor: string) {
  const current = await client.query("SELECT id FROM users WHERE id = $1 AND disabled_at IS NULL AND role = 'admin' FOR SHARE", [actor]);
  if (!current.rows.length) throw new AppError(403, 'An active administrator is required.');
}

async function listOrders(query: URLSearchParams): Promise<Orders> {
  const q = (query.get('q') ?? '').trim().slice(0, 120);
  const where = `WHERE strpos(lower(concat_ws(' ', 'ORD-' || o.number, o.invoice_number, o.product_name, m.name, m.email, c.title)),lower($1)) > 0`;
  const items = (await db.query<Order>(orderFields + ' ' + where + ' ORDER BY o.number DESC LIMIT 25 OFFSET $2', [q, (page(query) - 1) * 25])).rows;
  const total = (await db.query<{ n: number }>(`SELECT count(*)::int AS n FROM rev_order_access o
    JOIN rev_members m ON m.id = o.member_id LEFT JOIN rev_courses c ON c.id = o.course_id ` + where, [q])).rows[0].n;
  return { items, total };
}

async function createOrder(input: z.infer<typeof orderInput>, actor: string): Promise<Order> {
  const contact = await getContact(input.contactId);
  if (!contact || !z.email().safeParse(contact.email).success) throw new AppError(400, 'Choose a contact with an email address.');
  const email = contact.email.trim().toLowerCase();
  return transaction(async client => {
    await admin(client, actor);
    await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 96))', [input.requestId]);
    const old = (await client.query<Order & { same: boolean }>(`SELECT item.*, (
        m.contact_id = $2 AND m.email = $3 AND o.product_id = $4 AND o.course_id IS NOT DISTINCT FROM $5
        AND o.currency = $6 AND o.total = $7 AND coalesce(o.trial_until - o.created_at, interval '0') = make_interval(days => $8)) AS same
      FROM rev_orders o JOIN rev_members m ON m.id = o.member_id JOIN (${orderFields}) item ON item.id = o.id
      WHERE o.request_id = $1`, [input.requestId, contact.id, email, input.productId, input.courseId, input.currency, input.total, input.trialDays])).rows[0];
    if (old) {
      if (!old.same) throw new AppError(409, 'That request was already used for a different order.');
      return old;
    }
    await client.query('SELECT id FROM rev_products WHERE id = $1 FOR SHARE', [input.productId]);
    const product = await loadProduct(input.productId, client);
    if (product.archived || product.billing !== 'one_time') throw new AppError(409, 'Select an active one-time product.');
    const line = priceLine({ productId: product.id, name: product.name, quantity: 1, unitPrice: product.unitPrice, taxRate: product.taxRate });
    if (line.total <= 0 || line.total !== input.total || product.currency !== input.currency) throw new AppError(409, 'Reload the catalogue and confirm the current price.');
    const member = (await client.query<{ id: string }>(`INSERT INTO rev_members (contact_id, name, email) VALUES ($1, $2, $3)
      ON CONFLICT (contact_id, email) DO UPDATE SET name = EXCLUDED.name RETURNING id`, [contact.id, contact.name, email])).rows[0];
    await checkPurchaser(client, email);
    if (input.courseId) {
      const course = (await client.query<{ days: number }>('SELECT days FROM rev_courses WHERE id = $1 AND product_id = $2', [input.courseId, product.id])).rows[0];
      if (!course || input.trialDays > course.days) throw new AppError(400, 'Choose a matching course and keep its trial within the membership term.');
      const previous = await client.query(`SELECT 1 FROM rev_order_access WHERE member_id = $1 AND course_id = $2
        AND (status IN ('Active','Trial','Awaiting payment') OR $3::int > 0) LIMIT 1`, [member.id, input.courseId, input.trialDays]);
      if (previous.rows.length) throw new AppError(409, 'Renew after the current term or close the open order. Trials are only available on the first order.');
    }
    const invoice = await issueInvoice({
      kind: 'manual', contactId: contact.id, contactEmail: email, contactName: contact.name, companyName: contact.company,
      description: product.name, currency: product.currency, lines: [line], actorId: actor,
    }, client);
    const saved = (await client.query<{ id: string }>(`INSERT INTO rev_orders
      (member_id, product_id, course_id, product_name, invoice_id, request_id, created_by, trial_until, total, currency)
      VALUES ($1,$2,$3,$4,$5,$6,$7,CASE WHEN $8::int > 0 THEN now() + make_interval(days => $8) END,$9,$10) RETURNING id`,
    [member.id, product.id, input.courseId, product.name, invoice.id, input.requestId, actor, input.trialDays, line.total, product.currency])).rows[0];
    await audit(actor, 'order.created', 'order', saved.id, invoice.number, client);
    return (await client.query<Order>(orderFields + ' WHERE o.id = $1', [saved.id])).rows[0];
  });
}

const update = z.object({ action: z.enum(['fulfil', 'revoke', 'invite', 'signout']) });

async function changeOrder(id: string, action: z.infer<typeof update>['action'], actor: string) {
  return transaction(async client => {
    await admin(client, actor);
    const order = (await client.query<{ member_id: string; invoice_id: string }>('SELECT member_id, invoice_id FROM rev_orders WHERE id = $1', [id])).rows[0];
    if (!order) throw new AppError(404, 'Order not found.');
    // The portal takes locks in this same order. Invoice state is checked again after waiting for a payment or refund.
    await client.query('SELECT id FROM rev_members WHERE id = $1 FOR UPDATE', [order.member_id]);
    await client.query('SELECT id FROM rev_invoices WHERE id = $1 FOR UPDATE', [order.invoice_id]);
    const current = (await client.query<Order>(orderFields + ' WHERE o.id = $1', [id])).rows[0];
    await audit(actor, 'order.' + action, 'order', id, current.invoiceNumber, client);
    if (action === 'invite' || action === 'signout') {
      if (action === 'invite') await checkPurchaser(client, current.email);
      const code = action === 'invite' ? newToken() : null;
      await client.query(`UPDATE rev_members SET session_hash = NULL, session_expires = NULL, code_hash = $2,
        code_expires = CASE WHEN $2::text IS NOT NULL THEN now() + interval '1 day' END WHERE id = $1`,
      [order.member_id, code && portalDigest(code)]);
      return { code };
    }
    if (action === 'fulfil') {
      if (current.status !== 'Ready to fulfil') throw new AppError(409, 'Only a settled, unfulfilled order can be marked fulfilled.');
      await client.query('UPDATE rev_orders SET fulfilled_at = now() WHERE id = $1', [id]);
    } else {
      if (!current.course || !['Trial', 'Active', 'Awaiting payment'].includes(current.status)) throw new AppError(409, 'That membership cannot be revoked.');
      if (!current.paid) await client.query("UPDATE rev_invoices SET status = 'void', updated_at = now() WHERE id = $1", [order.invoice_id]);
      await client.query('UPDATE rev_orders SET revoked_at = now() WHERE id = $1', [id]);
    }
    return { ok: true };
  });
}

export const orderEndpoints = [
  route('GET', /^revenue\/orders$/, async ({ query }) => listOrders(query), 'admin'),
  route('POST', /^revenue\/orders$/, async ({ request, user }) => createOrder(await readBody(request, orderInput), user.id), 'admin'),
  route('POST', /^revenue\/orders\/([0-9a-f-]{36})$/, async ({ request, params, user }) =>
    changeOrder(uuid.parse(params[0]), (await readBody(request, update)).action, user.id), 'admin'),
  route('GET', /^revenue\/courses$/, async () => ({
    items: (await db.query<Course>(`SELECT ${courseFields} FROM rev_courses ORDER BY created_at DESC`)).rows,
  }), 'admin'),
  route('POST', /^revenue\/courses$/, async ({ request, user }) => {
    const input = await readBody(request, courseInput);
    return transaction(async client => {
      await admin(client, user.id);
      const product = await loadProduct(input.productId, client);
      if (product.archived || product.billing !== 'one_time' || product.unitPrice <= 0) throw new AppError(409, 'Choose a one-time product with a positive price.');
      const images = [...new Set(input.lessons.flatMap(item => item.image ? [item.image] : []))];
      if (images.length) {
        const found = await client.query("SELECT 1 FROM media_files WHERE '/media/' || uuid || '/' || filename = ANY($1::text[])", [images]);
        if (found.rows.length !== images.length) throw new AppError(400, 'Choose an available workspace image.');
      }
      const course = (await client.query<Course>(`INSERT INTO rev_courses (title, days, product_id, lessons, created_by)
        VALUES ($1,$2,$3,$4,$5) RETURNING ${courseFields}`, [input.title, input.days, product.id, JSON.stringify(input.lessons), user.id])).rows[0];
      await audit(user.id, 'course.created', 'course', course.id, course.title, client);
      return course;
    });
  }, 'admin'),
];
