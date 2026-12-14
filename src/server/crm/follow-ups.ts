import { activityColumns, lockEditScope, recordVisible } from './record-access';
import { z } from 'zod';
import type { FollowUpPage } from '@/contracts/crm';
import { AppError } from '../config';
import { db, transaction } from '../db';
import { audit } from '../events';
import { json, readBody } from '../http';
import { createTask } from '../records';
import { type Entry } from '../routes/shared';
import { route } from './record-route';
import { dealSelect, toDeal, type DealQueryRow } from './shared';

const owned = `d.owner_id = $1 AND d.status = 'open' AND d.archived_at IS NULL AND ${recordVisible('$1', { dealId: 'd.id' })}`;
export const noOpenTask = `NOT EXISTS (SELECT 1 FROM tasks t WHERE t.deal_id = d.id AND t.status = 'open' AND ${recordVisible('$1', { taskId: 't.id' })})`;

// Match dealHealth exactly. Compare elapsed 24-hour periods for stage age, and UTC dates for expected close.
// Keep the latest interaction lookups separate so each can stop on its own index. Exclude private mailbox data.
const overdue = "d.expected_close_date < ($2::timestamptz AT TIME ZONE 'UTC')::date";
const risk = `(${overdue} OR
  (s.rotting_days IS NOT NULL AND coalesce(
    (SELECT max(h.changed_at) FROM deal_stage_history h WHERE h.deal_id = d.id AND h.to_stage_id = d.stage_id),
    d.created_at) <= $2::timestamptz - (s.rotting_days + 1) * interval '24 hours') OR
  coalesce(greatest(
    (SELECT max(a.occurred_at) FROM activities a WHERE a.deal_id = d.id AND a.mailbox_id IS NULL AND ${recordVisible('$1', activityColumns)}),
    (SELECT max(a.occurred_at) FROM activities a WHERE a.contact_id = d.contact_id AND a.mailbox_id IS NULL AND ${recordVisible('$1', activityColumns)})
  ), d.created_at) < $2::timestamptz - interval '336 hours')`;

export async function riskPreview(owner: string, now: number) {
  const result = await db.query<DealQueryRow>(`${dealSelect(owner)}
    WHERE ${owned} AND ${risk}
    ORDER BY (${overdue}) DESC NULLS LAST, d.expected_close_date, d.amount DESC, d.id LIMIT 6`,
    [owner, new Date(now)]);
  return result.rows.map(row => toDeal(row, now));
}

// A page is a small batch for reviewing. Recompute the order on each refresh so resolved deals drop out.
async function followUps(owner: string, offset: number): Promise<FollowUpPage> {
  const now = Date.now();
  const limit = 10;
  const order = 'past_due DESC, at_risk DESC, expected_close_date, currency, amount DESC, id';
  const result = await db.query<DealQueryRow & { total: string }>(`
    WITH candidates AS (
      SELECT d.id, d.expected_close_date, d.currency, d.amount, count(*) OVER () AS total,
        (${overdue}) IS TRUE AS past_due, ${risk} IS TRUE AS at_risk
      FROM deals d JOIN pipeline_stages s ON s.id = d.stage_id
      WHERE ${owned} AND ${noOpenTask}
    ), batch AS (
      SELECT * FROM candidates ORDER BY ${order} LIMIT $3 OFFSET $4
    )
    SELECT chosen.*, b.total FROM batch b
    JOIN LATERAL (${dealSelect(owner)} WHERE d.id = b.id AND ${owned}) chosen ON true
    ORDER BY b.past_due DESC, b.at_risk DESC, b.expected_close_date, b.currency, b.amount DESC, b.id`, [owner, new Date(now), limit, offset]);
  if (!result.rows.length && offset) return followUps(owner, 0);
  return { offset, total: Number(result.rows[0]?.total ?? 0), items: result.rows.map(row => toDeal(row, now)) };
}

const plan = z.strictObject({
  dealId: z.uuid(), title: z.string().trim().min(1).max(300),
  type: z.enum(['follow_up', 'call', 'email', 'meeting']),
  dueAt: z.iso.datetime({ offset: true }).refine(value => Date.parse(value) > Date.now(), 'Choose a future due time.'),
});

export const followUpEndpoints: Entry[] = [
  route('GET', /^crm\/my-work\/follow-ups$/, async ({ query, user }) =>
    followUps(user.id, z.coerce.number().int().min(0).max(10_000_000).parse(query.get('offset') ?? 0)), 'marketer'),
  route('POST', /^crm\/my-work\/follow-ups$/, async ({ request, user }) => {
    const input = await readBody(request, plan, 4096);
    const result = await transaction(async client => {
      // Never accept owner or link IDs from the browser. Lock before rechecking for a concurrent plan.
      const { rows: [deal] } = await client.query<{ id: string; company_id: string | null; contact_id: string | null }>(
        `SELECT d.id, d.company_id, d.contact_id FROM deals d WHERE ${owned} AND d.id = $2 FOR UPDATE`,
        [user.id, input.dealId]);
      if (!deal) throw new AppError(404, 'This deal is no longer in your open pipeline. Refresh the queue.');
      await lockEditScope(client, user, { dealId: deal.id });
      const existing = await client.query(`SELECT 1 FROM tasks WHERE deal_id = $1 AND status = 'open' AND ${recordVisible('$2', { taskId: 'tasks.id' })} LIMIT 1`, [deal.id, user.id]);
      if (existing.rows.length) throw new AppError(409, 'This deal already has an open task. Refresh the queue to continue.');
      const task = await createTask({
        ...input, actorId: user.id, assigneeId: user.id, source: 'manual',
        companyId: deal.company_id ? Number(deal.company_id) : null,
        contactId: deal.contact_id ? Number(deal.contact_id) : null,
      }, client);
      await audit(user.id, 'create', 'task', task.id, 'Planned in My work for deal ' + deal.id, client);
      return { id: task.id, title: task.title, dueAt: task.due_at };
    });
    return json(result, 201);
  }, 'marketer'),
];
