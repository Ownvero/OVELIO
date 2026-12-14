import { z } from 'zod';
import type { Sql } from '../db';
import { audit } from '../events';
import { escapeHtml as e } from '../sites/render';

const visible = `FROM agency_reviews r JOIN rev_order_access o ON o.invoice_id=r.invoice_id
  JOIN agency_clients c ON c.id=r.client_id JOIN users u ON u.id=c.owner_id
  WHERE o.member_id=$1 AND o.status IN ('Ready to fulfil','Fulfilled','Active') AND c.stage='Active'
    AND u.disabled_at IS NULL AND u.role='admin' AND r.decision IS DISTINCT FROM 'Withdrawn'`;

// This fragment is inside the existing authenticated customer portal. Never project private project and client fields.
export async function approvalPanel(sql: Sql, member: string) {
  const rows = (await sql.query<{ id: string; order_id: string; number: string; body: string; version: number; decision: string | null; feedback: string }>(
    `SELECT r.id,o.id AS order_id,o.invoice_number AS number,r.body,r.version,r.decision,r.feedback
     ${visible} ORDER BY (r.decision IS NULL) DESC,r.posted_at DESC`, [member])).rows;
  if (!rows.length) return '';
  return `<section class="card" id="approvals"><h2>Deliverables</h2>${rows.map(r => `<article>
    <h3>${e(r.number)} · Version ${r.version}</h3><p style="white-space:pre-wrap;overflow-wrap:anywhere">${e(r.body)}</p>
    ${r.decision ? `<strong>${r.decision === 'Approved' ? 'Approved' : 'Changes requested'}</strong><p>${e(r.feedback)}</p>` :
      `<form method="post"><input type="hidden" name="action" value="review">
        <input type="hidden" name="order" value="${r.order_id}"><input type="hidden" name="review" value="${r.id}">
        <label>Feedback<input name="feedback" maxlength="600" placeholder="Optional when approving"></label>
        <button type="submit" name="decision" value="Changes" class="secondary">Request changes</button>
        <button type="submit" name="decision" value="Approved">Approve this version</button></form>`}
    </article>`).join('')}</section>`;
}

const reply = z.object({
  review: z.uuid(), order: z.uuid(), decision: z.enum(['Approved','Changes']), feedback: z.string().trim().max(600).default(''),
}).refine(input => input.decision !== 'Changes' || input.feedback, 'Describe the requested changes.');

// The caller holds the portal member and invoice locks. Serialize with client pauses, withdrawals and other decisions.
export async function decide(sql: Sql, member: string, form: Record<string,string>) {
  const input = reply.parse(form);
  const row = (await sql.query<{ id: string; task: string }>(
    `SELECT c.id,r.task_id AS task ${visible} AND o.id=$2 AND r.id=$3 AND r.decision IS NULL FOR UPDATE OF c FOR SHARE OF u`,
    [member,input.order,input.review])).rows[0];
  if (!row) return false;
  const updated = await sql.query(`UPDATE agency_reviews SET decision=$2,reviewer=$3,feedback=$4,decided_at=now()
    WHERE id=$1 AND decision IS NULL RETURNING id`, [input.review,input.decision,member,input.feedback]);
  if (!updated.rows.length) return false;
  if (input.decision === 'Approved') await sql.query('UPDATE agency_tasks SET completed_at=now() WHERE id=$1', [row.task]);
  await sql.query('UPDATE agency_clients SET revision=revision+1 WHERE id=$1', [row.id]);
  await audit(null,'agency.' + input.decision.toLowerCase(),'agency_client',row.id,input.review,sql);
  return true;
}
