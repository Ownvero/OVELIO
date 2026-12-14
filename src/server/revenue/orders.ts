import { createHash } from 'node:crypto';
import { z } from 'zod';
import type { Course, CourseReport, Order, Orders } from '@/contracts/orders';
import { maxOrderItems, maxOrderQuantity } from '@/contracts/orders';
import { priceLine, totals } from '@/contracts/revenue';
import { AppError } from '../config';
import { db, transaction, type Sql } from '../db';
import { getContact } from '../directory';
import { audit } from '../events';
import { readBody } from '../http';
import { numberId, page } from '../routes/shared';
import { route } from '../crm/record-route';
import { loadProduct } from './catalog';
import { issueInvoice } from './invoices';
import { checkPurchaser } from './privacy';
import { currency, money, newToken, productSelect, toProduct, type ProductRow, uuid } from './shared';

export const portalDigest = (secret: string) => createHash('sha256').update(secret).digest('hex');
const title = z.string().trim().min(1).max(120);
const lesson = z.object({
  image: z.string().regex(/^\/media\/[a-f0-9-]{36}\/[\w.-]{1,120}\.(png|jpe?g|webp|gif)$/).optional(), alt: z.string().trim().max(300).optional(),
  resource: z.string().regex(/^\/media\/[a-f0-9-]{36}\/[\w.-]{1,120}\.pdf$/).optional(),
  choices: z.array(z.string().trim().min(1).max(120)).min(2).max(8).optional(),
  module: title, title, body: z.string().trim().min(1).max(8000), day: z.number().int().min(0),
  question: z.string().trim().max(300), answer: z.string().trim().max(120),
}).refine(item => {
  if (!item.choices) return true;
  const options = new Set(item.choices.map(option => option.toLowerCase()));
  return options.size === item.choices.length && options.has(item.answer.toLowerCase());
}, 'Use distinct choices and include the correct answer.').refine(item => !item.image || item.alt, 'Describe the lesson image.').refine(item => Boolean(item.question) === Boolean(item.answer), 'Supply both the question and its answer, or leave both blank.');
const courseInput = z.object({
  productId: uuid, title, days: z.number().int().min(1).max(3650), lessons: z.array(lesson).min(1).max(50),
}).refine(c => c.lessons.every((item, i) => item.day < c.days && item.day >= (c.lessons[i - 1]?.day ?? 0)),
  'Keep release days in order and within the membership term.');
const itemShape = {
  productId: uuid.toLowerCase(), courseId: uuid.toLowerCase().nullable().default(null),
  trialDays: z.number().int().min(0).max(30).default(0), total: money,
  quantity: z.number().int().min(1).max(maxOrderQuantity).default(1),
};
const identity = { requestId: uuid.toLowerCase(), contactId: numberId, currency };
const orderInput = z.union([
  z.strictObject({ ...identity, total: money, items: z.array(z.strictObject(itemShape)).min(1).max(maxOrderItems) }),
  // Accept existing single-product clients, but never silently ignore extra items.
  z.strictObject({ ...identity, ...itemShape }).transform(({ requestId, contactId, currency, ...item }) =>
    ({ requestId, contactId, currency, items: [item], total: item.total })),
]).refine(({ items }) => new Set(items.map(i => i.productId)).size === items.length, 'Use quantity instead of repeating a product.')
  .refine(({ items }) => items.every(i => !i.trialDays || i.courseId), 'Trials require a course.')
  .refine(({ items }) => items.every(i => !i.courseId || i.quantity === 1), 'A course grants access to one learner.');

const courseFields = 'id, title, days, product_id AS "productId", jsonb_array_length(lessons) AS lessons';

// Shared by the operator and member views, scoped to an already selected order.
export const itemSummary = `CROSS JOIN LATERAL (
    SELECT json_agg(json_build_object(
      'position', a.position, 'productId', a.product_id, 'product', a.product_name, 'quantity', a.quantity, 'total', a.total,
      'courseId', a.course_id, 'trialDays', a.trial_days, 'course', c.title, 'endsAt', a.ends_at, 'status', a.status,
      'lessons', coalesce(jsonb_array_length(c.lessons), 0), 'passed', progress.passed, 'attempts', progress.attempts
    ) ORDER BY a.position) AS items,
    CASE WHEN count(DISTINCT a.status) = 1 THEN min(a.status)
         WHEN bool_or(a.status = 'Refunded') THEN 'Refunded'
         WHEN bool_or(a.status = 'Void') THEN 'Void'
         WHEN bool_or(a.status = 'Ready to fulfil') THEN 'Ready to fulfil'
         WHEN bool_or(a.status = 'Awaiting payment') THEN 'Awaiting payment'
         ELSE 'Mixed' END AS status
    FROM rev_order_item_access a LEFT JOIN rev_courses c ON c.id = a.course_id
    CROSS JOIN LATERAL (
      SELECT count(p.passed_at)::int AS passed, coalesce(sum(p.attempts),0)::int AS attempts
      FROM rev_progress p WHERE p.member_id = a.member_id AND p.course_id = a.course_id
    ) progress WHERE a.order_id = o.id
  ) basket`;

const orderTables = `FROM rev_orders o JOIN rev_members m ON m.id = o.member_id JOIN rev_invoices i ON i.id = o.invoice_id`;
const orderFields = `SELECT o.id, 'ORD-' || o.number AS number, o.invoice_id AS "invoiceId", i.number AS "invoiceNumber",
  m.name AS customer, m.email, o.product_name AS product, o.total::float8, o.currency, i.amount_paid::float8 AS paid,
  i.amount_refunded::float8 AS refunded, basket.status, basket.items,
  basket.items -> 0 ->> 'course' AS course, basket.items -> 0 ->> 'endsAt' AS "endsAt",
  (basket.items -> 0 ->> 'lessons')::int AS lessons, (basket.items -> 0 ->> 'passed')::int AS passed,
  (basket.items -> 0 ->> 'attempts')::int AS attempts
  ${orderTables} ${itemSummary}`;

async function admin(client: Sql, actor: string) {
  const current = await client.query("SELECT id FROM users WHERE id = $1 AND disabled_at IS NULL AND role = 'admin' FOR SHARE", [actor]);
  if (!current.rows.length) throw new AppError(403, 'An active administrator is required.');
}

async function listOrders(query: URLSearchParams): Promise<Orders> {
  const q = (query.get('q') ?? '').trim().slice(0, 120);
  const where = ` WHERE strpos(lower(concat_ws(' ', 'ORD-' || o.number, i.number, m.name, m.email)),lower($1)) > 0 OR EXISTS
    (SELECT 1 FROM rev_order_item_access a LEFT JOIN rev_courses c ON c.id = a.course_id
     WHERE a.order_id = o.id AND strpos(lower(concat_ws(' ', a.product_name, c.title)), lower($1)) > 0)`;
  const items = (await db.query<Order>(orderFields + where + ' ORDER BY o.number DESC LIMIT 25 OFFSET $2', [q, (page(query) - 1) * 25])).rows;
  const total = (await db.query<{ n: number }>(`SELECT count(*)::int AS n ${orderTables}` + where, [q])).rows[0].n;
  return { items, total };
}

type Basket = z.infer<typeof orderInput>;

async function pricedItems(client: Sql, input: Basket) {
  const products = (await client.query<ProductRow>(`${productSelect} WHERE p.id = ANY($1::uuid[]) ORDER BY p.id FOR SHARE OF p`,
    [input.items.map(item => item.productId)])).rows.map(toProduct);
  const lines = input.items.map(item => {
    const product = products.find(p => p.id === item.productId);
    if (!product || product.archived || product.billing !== 'one_time') throw new AppError(409, 'Select an active one-time product.');
    if (product.currency !== input.currency) throw new AppError(409, 'Choose products in the same currency.');
    const line = priceLine({ productId: product.id, name: product.name, quantity: item.quantity, unitPrice: product.unitPrice, taxRate: product.taxRate });
    if (line.total <= 0 || line.total !== item.total) throw new AppError(409, 'Reload the catalogue and confirm the current price.');
    return line;
  });
  if (totals(lines).total !== input.total) throw new AppError(409, 'Reload the catalogue and confirm the total price.');
  return lines;
}

async function createOrder(input: Basket, actor: string): Promise<Order> {
  const contact = await getContact(input.contactId);
  if (!contact || !z.email().safeParse(contact.email).success) throw new AppError(400, 'Choose a contact with an email address.');
  const email = contact.email.trim().toLowerCase();
  return transaction(async client => {
    await admin(client, actor);
    await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 96))', [input.requestId]);
    await checkPurchaser(client, email);
    const previousOrder = (await client.query<{ id: string; same: boolean }>(`SELECT o.id, (m.contact_id = $2 AND m.email = $3) AS same
      FROM rev_orders o JOIN rev_members m ON m.id = o.member_id WHERE o.request_id = $1`, [input.requestId, contact.id, email])).rows[0];
    if (previousOrder) {
      const old = (await client.query<Order>(orderFields + ' WHERE o.id = $1', [previousOrder.id])).rows[0];
      const matches = old.items.length === input.items.length && old.items.every((saved, i) => {
        const item = input.items[i];
        return saved.productId === item.productId && saved.quantity === item.quantity && saved.total === item.total &&
          saved.courseId === item.courseId && saved.trialDays === item.trialDays;
      });
      if (!previousOrder.same || !matches || old.total !== input.total || old.currency !== input.currency) {
        throw new AppError(409, 'That request was already used for a different order.');
      }
      return old;
    }
    const lines = await pricedItems(client, input);
    // The upsert locks this member until commit, including concurrent orders with different request IDs.
    const member = (await client.query<{ id: string }>(`INSERT INTO rev_members (contact_id, name, email) VALUES ($1, $2, $3)
      ON CONFLICT (contact_id, email) DO UPDATE SET name = EXCLUDED.name RETURNING id`, [contact.id, contact.name, email])).rows[0];
    await checkPurchaser(client, email);
    for (const item of input.items) {
      if (!item.courseId) continue;
      const course = (await client.query<{ days: number }>('SELECT days FROM rev_courses WHERE id = $1 AND product_id = $2', [item.courseId, item.productId])).rows[0];
      if (!course || item.trialDays > course.days) throw new AppError(400, 'Choose a matching course and keep its trial within the membership term.');
      const previous = await client.query(`SELECT 1 FROM rev_order_item_access WHERE member_id = $1 AND course_id = $2
        AND (status IN ('Active','Trial','Awaiting payment') OR $3::int > 0) LIMIT 1`, [member.id, item.courseId, item.trialDays]);
      if (previous.rows.length) throw new AppError(409, 'Renew after the current term or close the open order. Trials are only available on the first order.');
    }
    const invoice = await issueInvoice({
      kind: 'manual', contactId: contact.id, contactEmail: email, contactName: contact.name, companyName: contact.company,
      description: lines.length === 1 ? lines[0].name : `${lines[0].name} + ${lines.length - 1} more`, currency: input.currency, lines, actorId: actor,
    }, client);
    const first = input.items[0];
    const saved = (await client.query<{ id: string }>(`INSERT INTO rev_orders
      (member_id, product_id, course_id, product_name, invoice_id, request_id, created_by, trial_until, total, currency)
      VALUES ($1,$2,$3,$4,$5,$6,$7,CASE WHEN $8::int > 0 THEN now() + make_interval(days => $8) END,$9,$10) RETURNING id`,
    [member.id, first.productId, first.courseId, lines[0].name, invoice.id, input.requestId, actor, first.trialDays, input.total, input.currency])).rows[0];
    for (const [position, item] of input.items.entries()) {
      if (position === 0) continue;
      await client.query(`INSERT INTO rev_order_extra_items(order_id, position, product_id, course_id, trial_until)
        VALUES ($1,$2,$3,$4,CASE WHEN $5::int > 0 THEN now() + make_interval(days => $5) END)`,
      [saved.id, position, item.productId, item.courseId, item.trialDays]);
    }
    await audit(actor, 'order.created', 'order', saved.id, invoice.number, client);
    return (await client.query<Order>(orderFields + ' WHERE o.id = $1', [saved.id])).rows[0];
  });
}

const update = z.object({
  action: z.enum(['fulfil', 'revoke', 'invite', 'signout']), position: z.number().int().min(0).max(maxOrderItems - 1).optional(),
});

async function changeOrder(id: string, { action, position }: z.infer<typeof update>, actor: string) {
  return transaction(async client => {
    await admin(client, actor);
    const order = (await client.query<{ member_id: string; invoice_id: string }>('SELECT member_id, invoice_id FROM rev_orders WHERE id = $1', [id])).rows[0];
    if (!order) throw new AppError(404, 'Order not found.');
    // The portal takes locks in this same order. Invoice state is checked again after waiting for a payment or refund.
    await client.query('SELECT id FROM rev_members WHERE id = $1 FOR UPDATE', [order.member_id]);
    await client.query('SELECT id FROM rev_invoices WHERE id = $1 FOR UPDATE', [order.invoice_id]);
    const current = (await client.query<Order>(orderFields + ' WHERE o.id = $1', [id])).rows[0];
    const detail = position === undefined ? '' : ` · item ${position + 1}`;
    await audit(actor, 'order.' + action, 'order', id, current.invoiceNumber + detail, client);
    if (action === 'invite' || action === 'signout') {
      if (action === 'invite') await checkPurchaser(client, current.email);
      const code = action === 'invite' ? newToken() : null;
      await client.query(`UPDATE rev_members SET session_hash = NULL, session_expires = NULL, code_hash = $2,
        code_expires = CASE WHEN $2::text IS NOT NULL THEN now() + interval '1 day' END WHERE id = $1`,
      [order.member_id, code && portalDigest(code)]);
      return { code };
    }
    const item = current.items.find(i => i.position === (position ?? (current.items.length === 1 ? 0 : -1)));
    if (!item) throw new AppError(400, 'Choose a valid order item.');
    if (action === 'fulfil') {
      if (item.status !== 'Ready to fulfil') throw new AppError(409, 'Only a settled, unfulfilled order can be marked fulfilled.');
    } else {
      if (!item.course || !['Trial', 'Active', 'Awaiting payment'].includes(item.status)) throw new AppError(409, 'That membership cannot be revoked.');
      if (!current.paid) await client.query("UPDATE rev_invoices SET status = 'void', updated_at = now() WHERE id = $1", [order.invoice_id]);
    }
    const column = action === 'fulfil' ? 'fulfilled_at' : 'revoked_at';
    if (item.position === 0) await client.query(`UPDATE rev_orders SET ${column} = now() WHERE id = $1`, [id]);
    else await client.query(`UPDATE rev_order_extra_items SET ${column} = now() WHERE order_id = $1 AND position = $2`, [id, item.position]);
    return { ok: true };
  });
}

// A learner can renew without losing progress. Count them once and exclude lapsed memberships.
async function report(courseId: string, actor: string): Promise<CourseReport> {
  return transaction(async client => {
    await admin(client, actor);
    const result = await client.query<CourseReport>(`WITH audience AS (
        SELECT member_id, min(started_at) AS started_at FROM rev_order_item_access
        WHERE course_id = $1 AND status IN ('Active','Trial') GROUP BY member_id
      ), curriculum AS (
        SELECT item ->> 'module' AS module, item ->> 'title' AS title, (item ->> 'day')::int AS day, n - 1 AS lesson
        FROM rev_courses c, jsonb_array_elements(c.lessons) WITH ORDINALITY AS l(item,n) WHERE c.id = $1
      ), metrics AS (
        SELECT l.lesson, l.module, l.title, l.day,
          count(a.member_id) FILTER (WHERE extract(epoch FROM now() - a.started_at) >= l.day * 86400) AS released,
          coalesce(sum(p.attempts),0) AS attempts, count(p.passed_at) AS passed
        FROM curriculum l LEFT JOIN audience a ON true
        LEFT JOIN rev_progress p ON p.member_id = a.member_id AND p.course_id = $1 AND p.lesson = l.lesson
        GROUP BY l.lesson, l.module, l.title, l.day
      )
      SELECT (SELECT count(*)::int FROM audience) AS learners,
        (SELECT count(*)::int FROM audience a JOIN rev_certificates c ON c.member_id = a.member_id WHERE c.course_id = $1) AS certificates,
        json_agg(m ORDER BY m.lesson) AS lessons FROM metrics m HAVING count(*) > 0`, [courseId]);
    if (!result.rows.length) throw new AppError(404, 'Course not found.');
    return result.rows[0];
  });
}

export const orderEndpoints = [
  route('GET', /^revenue\/courses\/([0-9a-f-]{36})\/report$/, async ({ params, user }) => report(uuid.parse(params[0]), user.id), 'admin'),
  route('GET', /^revenue\/orders$/, async ({ query }) => listOrders(query), 'admin'),
  route('POST', /^revenue\/orders$/, async ({ request, user }) => createOrder(await readBody(request, orderInput), user.id), 'admin'),
  route('POST', /^revenue\/orders\/([0-9a-f-]{36})$/, async ({ request, params, user }) =>
    changeOrder(uuid.parse(params[0]), await readBody(request, update), user.id), 'admin'),
  route('GET', /^revenue\/courses$/, async () => ({
    items: (await db.query<Course>(`SELECT ${courseFields} FROM rev_courses ORDER BY created_at DESC`)).rows,
  }), 'admin'),
  route('POST', /^revenue\/courses$/, async ({ request, user }) => {
    const input = await readBody(request, courseInput);
    return transaction(async client => {
      await admin(client, user.id);
      const product = await loadProduct(input.productId, client);
      if (product.archived || product.billing !== 'one_time' || product.unitPrice <= 0) throw new AppError(409, 'Choose a one-time product with a positive price.');
      const files = [...new Set(input.lessons.flatMap(item => [item.image, item.resource].filter(Boolean)))];
      if (files.length) {
        const found = await client.query(`SELECT 1 FROM media_files WHERE '/media/' || uuid || '/' || filename = ANY($1::text[])
          AND content_type IN ('application/pdf','image/png','image/jpeg','image/webp','image/gif') FOR SHARE`, [files]);
        if (found.rows.length !== files.length) throw new AppError(400, 'Choose an available workspace image or PDF.');
      }
      const course = (await client.query<Course>(`INSERT INTO rev_courses (title, days, product_id, lessons, created_by)
        VALUES ($1,$2,$3,$4,$5) RETURNING ${courseFields}`, [input.title, input.days, product.id, JSON.stringify(input.lessons), user.id])).rows[0];
      await audit(user.id, 'course.created', 'course', course.id, course.title, client);
      return course;
    });
  }, 'admin'),
];
