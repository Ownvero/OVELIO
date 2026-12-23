// A portal code is delivered by the operator after identity verification. Neither it nor the
// resulting session credential belongs in an address, log, local storage or console session.
import { z } from 'zod';
import { maxOrderItems, type Lesson, type OrderItem } from '@/contracts/orders';
import { appOrigin } from '../config';
import { transaction, type Sql } from '../db';
import { isDevPreviewMode, requestOrigin } from '../dev-preview';
import { audit } from '../events';
import { approvalPanel, decide } from '../agency/portal';
import { escapeHtml as e } from '../sites/render';
import { addPost, discussion } from './discussion';
import { attribute, referralOffer } from './referrals';
import { erasurePending } from './privacy';
import { itemSummary, portalDigest } from './orders';
import { shell } from './public';
import { formatMoney, newToken, tokenPattern, uuid, workspace } from './shared';

const path = '/portal/access';
type Member = { id: string; name: string; email: string; contact_id: string };
type OrderRow = {
  id: string; number: string; items: OrderItem[]; invoice_number: string; token: string; total: string; amount_refunded: string;
  partner: string | null; amount_paid: string; currency: string; status: string;
};
type Enrolment = {
  id: string; position: number; course_id: string; title: string; lessons: Lesson[]; days: number; ends_at: Date;
  certificate: string | null; issued: Date | null; passed: number[]; status: string;
};

const enrollmentSql = `SELECT o.order_id AS id, o.position, c.id AS course_id, c.title, c.lessons, o.ends_at, o.status,
  floor(extract(epoch FROM now() - o.started_at)/86400)::int AS days,
  cert.id AS certificate, cert.issued_at AS issued,
  ARRAY(SELECT lesson FROM rev_progress WHERE member_id = o.member_id AND course_id = o.course_id AND passed_at IS NOT NULL) AS passed
  FROM rev_order_item_access o JOIN rev_courses c ON c.id = o.course_id
  LEFT JOIN rev_certificates cert ON cert.member_id = o.member_id AND cert.course_id = c.id
  WHERE o.member_id = $1 AND o.status IN ('Active','Trial')`;
const date = (d: Date) => new Date(d).toUTCString();

function session(request: Request) {
  const m = /(?:^|;\s*)ownvero_crm_member=([\w-]{32})(?:;|$)/.exec(request.headers.get('cookie') || '');
  return m && portalDigest(m[1]);
}

function redirect(request: Request, token?: string, result = '') {
  const headers = new Headers({ location: path + result, 'cache-control': 'no-store' });
  const secure = (isDevPreviewMode() ? requestOrigin(request) : appOrigin()).startsWith('https:');
  if (token !== undefined) headers.set('set-cookie',
    `ownvero_crm_member=${token}; Path=/portal/; HttpOnly; SameSite=Strict; Max-Age=${token ? 604800 : 0}${secure ? '; Secure' : ''}`);
  return new Response(null, { status: 303, headers });
}

async function lookup(client: Sql, request: Request, edit = false) {
  const digest = session(request);
  if (!digest) return;
  const member = (await client.query<Member>(`SELECT id, email, name, contact_id FROM rev_members
    WHERE session_hash = $1 AND session_expires > now() FOR ${edit ? 'UPDATE' : 'SHARE'}`, [digest])).rows[0];
  if (member && !await erasurePending(client, member.email)) return member;
}

function assessment(item: Lesson) {
  if (!item.question) return '';
  if (!item.choices) return `<label>${e(item.question)}<input type="text" name="answer" required maxlength="120" autocomplete="off"></label>`;
  return `<fieldset style="min-width:0"><legend>${e(item.question)}</legend>${item.choices.map(choice =>
    `<label><input type="radio" name="answer" value="${e(choice)}" required> ${e(choice)}</label>`).join('')}</fieldset>`;
}

function lessons(member: Member, course: Enrolment, conversation: string) {
  const next = course.lessons.findIndex((_, i) => !course.passed.includes(i));
  const outline = course.lessons.map((item, i) => {
    const open = item.day <= course.days;
    const passed = course.passed.includes(i);
    const name = `${i + 1}. ${e(item.title)}`;
    const heading = i === 0 || course.lessons[i - 1].module !== item.module ? `<h3>${e(item.module)}</h3>` : '';
    if (!open) return `${heading}<p>${name} · Available after ${item.day} days</p>`;
    if (!passed && i !== next) return `${heading}<p>${name} · Finish the previous lesson first</p>`;
    return `${heading}<details${passed ? '' : ' open'}><summary>${name}${passed ? ' · Completed' : ''}</summary>
      ${item.image ? `<img loading="lazy" src="${e(item.image)}" alt="${e(item.alt ?? '')}" style="max-width:100%;height:auto">` : ''}
      <p style="white-space:pre-wrap">${e(item.body)}</p>
      ${item.resource ? `<p><a href="${e(item.resource)}" download>Download lesson notes (PDF)</a></p>` : ''}
      ${passed ? '' : `<form method="post">
      <input type="hidden" name="action" value="complete"><input type="hidden" name="order" value="${course.id}">
      <input type="hidden" name="position" value="${course.position}">
      <input type="hidden" name="lesson" value="${i}">
      ${assessment(item)}
      <button>${item.question ? 'Check answer' : 'Complete lesson'}</button></form>`}</details>`;
  }).join('');
  return `<section class="card" id="course-${course.id}-${course.position}"><h2>${e(course.title)}</h2>
    <div class="meta">${course.status} until ${date(course.ends_at)}</div>
    <progress value="${course.passed.length}" max="${course.lessons.length}" aria-label="Lessons completed"></progress>
    ${course.passed.length} of ${course.lessons.length} lessons complete
    ${outline}
    ${course.certificate && course.issued ? `<aside class="certificate"><h2>Certificate of completion</h2>
    <strong>${e(member.name)}</strong> completed ${e(course.title)} on ${date(course.issued)}.
    <p class="fine">Certificate ${course.certificate}</p></aside>` : ''}${conversation}</section>`;
}

function orderSummary(row: OrderRow, offer: Awaited<ReturnType<typeof referralOffer>>) {
  return `<article><div class="meta">ORD-${row.number} · ${e(row.status)}</div>
    <strong>Total ${formatMoney(Number(row.total), row.currency)}</strong>
    <ul>${row.items.map(item => `<li>${item.quantity} × ${e(item.product)} · ${formatMoney(item.total, row.currency)}
      ${item.course ? ' · ' + e(item.course) : ''} · ${e(item.status)}</li>`).join('')}</ul>
    <div>Paid ${formatMoney(Number(row.amount_paid), row.currency)}${Number(row.amount_refunded) ? ' · Refunded ' + formatMoney(Number(row.amount_refunded), row.currency) : ''}</div>
    <a href="/pay/${e(row.token)}">View invoice ${e(row.invoice_number)}</a>
    ${row.partner ? `<p class="fine">Referral recorded for ${e(row.partner)}</p>` :
      offer && row.items.some(item => ['Trial','Awaiting payment'].includes(item.status)) && !Number(row.amount_paid) ? `<form method="post">
        <input type="hidden" name="order" value="${row.id}"><input type="hidden" name="ref" value="${offer.id}">
        <p>Referred by ${e(offer.title)}? If you choose to credit this order, the partner can earn ${offer.percent}% when you pay within ${offer.days} days. Your price stays the same. This choice is final.</p>
        <button name="action" value="refer">Credit this referral</button></form>` : ''}</article>`;
}

async function page(body: string, status = 200) {
  const response = shell(await workspace(), 'Customer portal', `<div class="member">${body}</div>`, status);
  response.headers.set('content-security-policy', "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'; img-src 'self'");
  response.headers.set('referrer-policy', 'same-origin');
  response.headers.set('x-content-type-options', 'nosniff');
  return response;
}

function login(error = '') {
  return page(`<section class="card"><h1>Customer portal</h1><p>Sign in to view purchases and continue your courses.</p>
    ${error ? `<p role="alert">${e(error)}</p>` : ''}
    <form method="post"><input type="hidden" name="action" value="login">
    <label for="code">One-time code</label><input id="code" type="password" name="code" required maxlength="64" autocomplete="one-time-code">
    <button>Sign in</button></form><p class="fine">Codes expire after 24 hours. Contact the team that issued your invoice for a new code.</p></section>`, error ? 401 : 200);
}

export async function memberPage(request: Request) {
  const data = await transaction(async client => {
    const member = await lookup(client, request);
    if (!member) return;
    const orders = await client.query<OrderRow>(`SELECT o.id, o.number, basket.items, i.number AS invoice_number, i.token, o.total,
      i.amount_refunded, i.amount_paid, o.currency, basket.status, p.title AS partner FROM rev_orders o ${itemSummary}
      LEFT JOIN rev_referrals r ON r.order_id = o.id LEFT JOIN rev_partners p ON p.id = r.partner_id
      JOIN rev_invoices i ON i.id = o.invoice_id WHERE o.member_id = $1 ORDER BY o.number DESC`, [member.id]);
    const courses = await client.query<Enrolment>(enrollmentSql + ' ORDER BY o.number DESC, o.position', [member.id]);
    const appointments = await client.query<{ title: string; starts_at: Date; status: string }>(`SELECT title, starts_at, status FROM calendar_appointments
      WHERE contact_id = $1 AND lower(trim(guest_email)) = $2 AND starts_at >= now() ORDER BY starts_at`, [member.contact_id, member.email]);
    const agreements = await client.query<{ title: string; number: string; accepted_at: Date }>(`SELECT title, number, accepted_at FROM rev_quotes
      WHERE contact_id = $1 AND lower(trim(contact_email)) = $2 AND lower(trim(signer_email)) = $2 AND status = 'accepted'
      ORDER BY accepted_at DESC`, [member.contact_id, member.email]);
    const conversations: string[] = [];
    for (const c of courses.rows) conversations.push(await discussion(client, member.id, c.id, c.course_id, c.position));
    const offer = await referralOffer(client, member.id, new URL(request.url).searchParams.get('ref'));
    return { member, offer, approvals: await approvalPanel(client, member.id), conversations, orders: orders.rows, courses: courses.rows, appointments: appointments.rows, agreements: agreements.rows };
  });
  if (!data) return login();
  const { member, courses, orders, agreements, appointments } = data;
  const retry = new URL(request.url).searchParams.get('retry') === '1';
  return page(`<section class="card noprint"><h1>${e(member.name)}</h1>${e(member.email)}
    <form method="post"><button class="secondary" name="action" value="logout">Sign out</button></form></section>
    ${retry ? '<p role="alert" class="notice err">That answer did not match. Read the lesson and try again.</p>' : ''}
    ${data.approvals}
    ${courses.map((c, i) => lessons(member, c, data.conversations[i])).join('')}
    <section class="card"><h2>Orders and invoices</h2>${orders.map(order => orderSummary(order, data.offer)).join('')}</section>
    ${appointments.length ? `<section class="card"><h2>Upcoming appointments</h2>${appointments.map(a => `<p>${e(a.title)} · ${date(a.starts_at)} · ${e(a.status)}</p>`).join('')}</section>` : ''}
    ${agreements.length ? `<section class="card"><h2>Signed agreements</h2>${agreements.map(a => `<p>${e(a.number)} · ${e(a.title)} · ${date(a.accepted_at)}</p>`).join('')}</section>` : ''}`);
}

const attempt = z.object({ action: z.literal('complete'), order: uuid, lesson: z.coerce.number().int().min(0).max(49), answer: z.string().trim().max(120).default('') });

export async function memberAction(request: Request, form: Record<string, string>) {
  if (form.action === 'login') {
    const code = form.code?.trim() ?? '';
    const token = newToken();
    const valid = tokenPattern.test(code) && await transaction(async client => {
      const member = (await client.query<{ id: string; email: string }>(`UPDATE rev_members SET code_hash = NULL, code_expires = NULL,
        session_hash = $2, session_expires = now() + interval '7 days' WHERE code_hash = $1 AND code_expires > now() RETURNING id, email`,
      [portalDigest(code), portalDigest(token)])).rows[0];
      if (member && await erasurePending(client, member.email)) return false;
      if (member) await audit(null, 'portal.login', 'member', member.id, '', client);
      return Boolean(member);
    });
    const ref = uuid.safeParse(new URL(request.url).searchParams.get('ref'));
    return valid ? redirect(request, token, ref.success ? '?ref=' + ref.data : '') : login('This code has expired or is invalid.');
  }
  const result = await transaction(async client => {
    const member = await lookup(client, request, true);
    if (!member) return 'login';
    if (form.action === 'logout') {
      await client.query('UPDATE rev_members SET session_hash = NULL, session_expires = NULL WHERE id = $1', [member.id]);
      return 'logout';
    }
    const orderId = uuid.parse(form.order);
    // Serialize with the posting of refunds before taking the current entitlement snapshot.
    await client.query(`SELECT i.id FROM rev_invoices i JOIN rev_orders o ON o.invoice_id = i.id
      WHERE o.member_id = $1 AND o.id = $2 FOR SHARE OF i`, [member.id, orderId]);
    if (form.action === 'review') return await decide(client, member.id, form) ? '#approvals' : 'denied';
    if (form.action === 'refer') return await attribute(client, member.id, orderId, form.ref) ? '' : 'denied';
    const pos = z.string().regex(/^\d{1,2}$/).transform(Number).pipe(z.number().max(maxOrderItems - 1)).safeParse(form.position ?? '0');
    if (!pos.success) return 'denied';
    const course = (await client.query<Enrolment>(enrollmentSql + ' AND o.order_id = $2 AND o.position = $3', [member.id, orderId, pos.data])).rows[0];
    if (!course) return 'denied';
    if (form.action === 'post') {
      return await addPost(client, member.id, course.course_id, form) ? '#discussion-' + orderId + '-' + course.position : 'denied';
    }
    const input = attempt.parse(form);
    const index = input.lesson;
    const item = course.lessons[index];
    if (!item || item.day > course.days || course.lessons.slice(0, index).some((_, i) => !course.passed.includes(i))) return 'denied';
    if (course.passed.includes(index)) return '';
    const correct = item.answer.toLowerCase() === input.answer.toLowerCase();
    await client.query(`INSERT INTO rev_progress (member_id, course_id, lesson, passed_at)
      VALUES ($1,$2,$3,CASE WHEN $4 THEN now() END) ON CONFLICT (member_id,course_id,lesson)
      DO UPDATE SET attempts = rev_progress.attempts + 1, passed_at = EXCLUDED.passed_at`, [member.id, course.course_id, index, correct]);
    if (!correct) return '?retry=1';
    if (course.passed.length + 1 === course.lessons.length) {
      await client.query(`INSERT INTO rev_certificates (member_id,course_id) VALUES ($1,$2) ON CONFLICT DO NOTHING`, [member.id, course.course_id]);
      await audit(null, 'course.completed', 'order', course.id, course.title, client);
    }
    return '#course-' + course.id + '-' + course.position;
  });
  if (result === 'login') return login('Your session has ended. Request another code to continue.');
  if (result === 'denied') return page('<p>That action is unavailable. <a href="/portal/access">Return to your account</a></p>', 403);
  return redirect(request, result === 'logout' ? '' : undefined, result === 'logout' ? '' : result);
}
