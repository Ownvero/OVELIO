// Home › My work (Ownvero CRM 3.0, workstream B): one aggregate read of what needs the signed-in user today. Everything is
// scoped to the viewer: deals they own, open tasks assigned to them, leads they own, and unread conversations in
// mailboxes they may read (the same mailbox access check as the inbox). The weighted pipeline is an estimate.
import { recordVisible } from './record-access';
import type { User } from '@/contracts';
import type { MyWork, MyWorkStage } from '@/contracts/crm';
import { db } from '../db';
import { withRecordViewer, route } from './record-route';
import type { Entry } from '../routes/shared';
import { countUnreadThreads } from './inbox';
import { listLeads } from './leads';
import { followUpEndpoints, noOpenTask, riskPreview } from './follow-ups';
import { loadPipelines, taskSelect } from './shared';
import type { TaskQueryRow } from './shared';
import { mapTasks } from './tasks';

export function myWork(user: Pick<User, 'id' | 'name'>): Promise<MyWork> {
  return withRecordViewer(user.id, () => readMyWork(user));
}

async function readMyWork(user: Pick<User, 'id' | 'name'>): Promise<MyWork> {
  const now = Date.now();
  const [atRiskDeals, pipelineRows, tasks, taskCounts, leads, pipelines, unreadThreads, any] = await Promise.all([
    riskPreview(user.id, now),
    db.query<{ stage_id: string; currency: string; count: string; unplanned: string; total: string; weighted: string }>(
      `SELECT d.stage_id, d.currency, count(*) AS count, count(*) FILTER (WHERE ${noOpenTask}) AS unplanned, sum(d.amount) AS total,
         sum(round(d.amount * coalesce(d.probability, s.probability) / 100, 2)) AS weighted
       FROM deals d JOIN pipeline_stages s ON s.id = d.stage_id
       WHERE d.owner_id = $1 AND ${recordVisible('$1', { dealId: 'd.id' })} AND d.status = 'open' AND d.archived_at IS NULL
       GROUP BY d.stage_id, d.currency`, [user.id]),
    Promise.all([
      db.query<TaskQueryRow>(`${taskSelect} WHERE t.assignee_id = $1 AND ${recordVisible('$1', { taskId: 't.id' })} AND t.status = 'open' AND t.due_at < date_trunc('day', now()) + interval '1 day'
        ORDER BY t.due_at ASC, t.priority = 'high' DESC LIMIT 25`, [user.id]),
      db.query<TaskQueryRow>(`${taskSelect} WHERE t.assignee_id = $1 AND ${recordVisible('$1', { taskId: 't.id' })} AND t.status = 'open' AND t.due_at >= date_trunc('day', now()) + interval '1 day'
        AND t.due_at < date_trunc('day', now()) + interval '8 days' ORDER BY t.due_at ASC LIMIT 8`, [user.id]),
    ]).then(async ([due, later]) => {
      const items = await mapTasks([...due.rows, ...later.rows]);
      return { priorities: items.slice(0, due.rows.length), upcoming: items.slice(due.rows.length) };
    }),
    db.query<{ today: string; overdue: string }>(
      `SELECT count(*) FILTER (WHERE due_at >= date_trunc('day', now()) AND due_at < date_trunc('day', now()) + interval '1 day' AND due_at >= now()) AS today,
         count(*) FILTER (WHERE due_at < now()) AS overdue
       FROM tasks WHERE assignee_id = $1 AND ${recordVisible('$1', { taskId: 'tasks.id' })} AND status = 'open'`, [user.id]),
    listLeads({ ownerId: user.id, status: 'open' }, { limit: 6 }),
    loadPipelines(),
    countUnreadThreads(user.id),
    db.query(`SELECT EXISTS (SELECT 1 FROM deals WHERE archived_at IS NULL AND ${recordVisible('$1', { dealId: 'deals.id' })})
      OR EXISTS (SELECT 1 FROM lead_qualifications WHERE ${recordVisible('$1', { contactId: 'contact_id', dealId: 'converted_deal_id' })}) AS any`, [user.id]),
  ]);
  const pipeline = pipelines.find(item => item.isDefault) ?? pipelines[0] ?? null;
  // Totals in one currency only: the default pipeline's. Deals in other currencies are not converted.
  const currency = pipeline?.currency ?? pipelineRows.rows[0]?.currency ?? 'GBP';
  const same = pipelineRows.rows.filter(row => row.currency === currency);
  const sum = (key: 'total' | 'weighted') => same.reduce((total, row) => total + Math.round(Number(row[key]) * 100), 0) / 100;
  const stages: MyWorkStage[] = pipeline ? pipeline.stages.filter(stage => stage.outcome === 'open').map(stage => {
    const row = same.find(item => item.stage_id === stage.id);
    return { stageId: stage.id, name: stage.name, count: Number(row?.count ?? 0), total: Number(row?.total ?? 0), weighted: Number(row?.weighted ?? 0) };
  }) : [];
  return {
    user: { id: user.id, name: user.name },
    currency,
    kpis: {
      openPipeline: sum('total'), weightedPipeline: sum('weighted'),
      openDeals: pipelineRows.rows.reduce((count, row) => count + Number(row.count), 0),
      currencyDeals: same.reduce((count, row) => count + Number(row.count), 0),
      tasksToday: Number(taskCounts.rows[0].today), tasksOverdue: Number(taskCounts.rows[0].overdue),
      withoutTask: pipelineRows.rows.reduce((count, row) => count + Number(row.unplanned), 0),
      newLeads: leads.counts.new, unreadThreads,
    },
    ...tasks,
    leads: leads.items,
    atRiskDeals,
    pipeline: pipeline ? { id: pipeline.id, name: pipeline.name, currency: pipeline.currency, stages } : null,
    hasData: Boolean((any.rows[0] as { any: boolean }).any),
  };
}

export const myWorkEndpoints: Entry[] = [
  ...followUpEndpoints,
  route('GET', /^crm\/my-work$/, async ({ user }) => myWork(user), 'analyst'),
];
