import { z } from 'zod';
import type { Client, ClientBoard, Portfolio } from '@/contracts/agency';
import { AppError } from '../config';
import { transaction, type Sql } from '../db';

export async function current(sql: Sql, actor: string) {
  const { rows: [user] } = await sql.query<{ role: string }>('SELECT role FROM users WHERE id=$1 AND disabled_at IS NULL FOR SHARE', [actor]);
  if (!user) throw new AppError(403, 'An active account is required.');
  return user.role;
}

// All counts, orderings and financial reads start with the same scope. Roles are rechecked in the database.
const scope = `SELECT c.*,m.grant_id, CASE WHEN c.owner_id=$1 THEN 'owner' ELSE m.access END AS access
  FROM agency_clients c JOIN users u ON u.id=c.owner_id AND u.disabled_at IS NULL AND u.role='admin'
  JOIN users viewer ON viewer.id=$1 AND viewer.disabled_at IS NULL AND viewer.role IN ('admin','marketer')
  LEFT JOIN agency_members m ON m.client_id=c.id AND m.user_id=$1
  WHERE (c.owner_id=$1 OR (m.user_id IS NOT NULL AND c.stage<>'Archived'))
  AND ($2::uuid IS NULL OR c.id=$2)`;

export async function lock(sql: Sql, actor: string, id: string, write: boolean) {
  const found = (await sql.query<{ access: Client['access']; stage: Client['stage']; revision: number; owner_id: string; currency: string; grant_id: string | null }>(
    scope + (write ? ' FOR UPDATE OF c' : ' FOR SHARE OF c') + ' FOR SHARE OF u', [actor,id])).rows[0];
  if (!found) throw new AppError(404, 'Client not found.');
  // A concurrent revoke may have committed while the join above was waiting on the client row.
  if (found.access !== 'owner') {
    const member = (await sql.query<{ access: Client['access']; grant_id: string }>('SELECT access,grant_id FROM agency_members WHERE client_id=$1 AND user_id=$2 FOR SHARE', [id,actor])).rows[0];
    if (!member) throw new AppError(404, 'Client not found.');
    found.access = member.access;
    found.grant_id = member.grant_id;
  }
  return found;
}

async function summaries(sql: Sql, actor: string, id: string | null) {
  return (await sql.query<Client>(`WITH visible AS MATERIALIZED (${scope}),
    mine AS (SELECT id FROM visible WHERE access='owner'),
    billing AS (SELECT a.client_id, sum(i.amount_paid-i.amount_refunded) AS received,
        sum(round((i.amount_paid-i.amount_refunded)*i.subtotal/nullif(i.total,0),2)) AS net,
        sum(CASE WHEN i.status='open' THEN greatest(i.total-i.amount_paid,0) ELSE 0 END) AS outstanding
      FROM mine JOIN agency_invoices a ON a.client_id=mine.id JOIN rev_invoices i ON i.id=a.invoice_id
      WHERE i.status IN ('paid','open') GROUP BY a.client_id),
    costs AS (SELECT client_id,sum(amount) FILTER(WHERE category='advertising') AS advertising,
        sum(amount) FILTER(WHERE category='expense') AS expense
      FROM mine JOIN agency_costs c ON c.client_id=mine.id GROUP BY client_id),
    labour AS (SELECT t.client_id,sum(round(l.hourly*l.minutes/60,2)) AS pay
      FROM mine JOIN agency_tasks t ON mine.id=t.client_id JOIN agency_time l ON t.id=l.task_id GROUP BY t.client_id),
    jobs AS (SELECT t.client_id,count(*)::int AS open, count(*) FILTER(WHERE t.due<current_date)::int AS overdue,
        count(*) FILTER(WHERE t.kind='Campaign')::int AS campaigns,count(DISTINCT lower(t.project))::int AS projects,
        min(t.due) AS next
      FROM visible v JOIN agency_tasks t ON t.client_id=v.id AND (v.access<>'contractor' OR (t.assignee=$1 AND t.assignee_grant=v.grant_id))
      WHERE t.completed_at IS NULL GROUP BY t.client_id)
    SELECT v.id,v.name,v.currency,v.revision,v.stage,v.access,l.origin,
      CASE WHEN v.access='owner' THEN v.hourly::float8 END AS hourly,
      CASE WHEN v.access='owner' THEN v.health END AS health,
      CASE WHEN v.access='owner' THEN v.renewal END AS renewal,
      CASE WHEN v.access<>'contractor' THEN v.objective END AS objective,
      coalesce(j.open,0) AS open, coalesce(j.overdue,0) AS overdue,coalesce(j.campaigns,0) AS campaigns,
      coalesce(j.projects,0) AS projects,j.next,
      CASE WHEN v.access='owner' THEN jsonb_build_object('received',coalesce(b.received,0),'net',coalesce(b.net,0),
        'outstanding',coalesce(b.outstanding,0),'labour',coalesce(h.pay,0),'advertising',coalesce(c.advertising,0),
        'expense',coalesce(c.expense,0),'profit',coalesce(b.net,0)-coalesce(c.advertising,0)-coalesce(c.expense,0)-coalesce(h.pay,0)) END AS finances
    FROM visible v LEFT JOIN workspace_links l ON l.id=v.link_id AND l.owner_id=$1 AND v.access='owner'
    LEFT JOIN jobs j ON j.client_id=v.id LEFT JOIN billing b ON b.client_id=v.id LEFT JOIN costs c ON c.client_id=v.id
    LEFT JOIN labour h ON h.client_id=v.id ORDER BY overdue DESC,j.next,lower(v.name),v.id`, [actor,id])).rows;
}

export function portfolio(actor: string): Promise<Portfolio> {
  return transaction(async sql => {
    const admin = await current(sql, actor) === 'admin';
    const clients = await summaries(sql, actor, null);
    const links = admin ? (await sql.query<Portfolio['links'][number]>(`SELECT id,label,origin FROM workspace_links l WHERE owner_id=$1
      AND NOT EXISTS (SELECT 1 FROM agency_clients c WHERE c.link_id=l.id) ORDER BY label`, [actor])).rows : [];
    const workload = admin ? (await sql.query<Portfolio['workload'][number]>(`WITH clients AS (
        SELECT id FROM agency_clients WHERE owner_id=$1 AND stage<>'Archived'),
      team AS (SELECT user_id FROM agency_members m JOIN clients c ON c.id=m.client_id UNION SELECT $1::uuid),
      work AS (SELECT t.assignee,count(*)::int AS tasks,sum(greatest(0,t.estimate-coalesce(logged.minutes,0)))::int AS planned
        FROM agency_tasks t JOIN clients c ON c.id=t.client_id
        LEFT JOIN (SELECT task_id,sum(minutes) AS minutes FROM agency_time GROUP BY task_id) logged ON logged.task_id=t.id
        WHERE t.completed_at IS NULL AND t.due < current_date+7 GROUP BY t.assignee),
      spent AS (SELECT l.user_id,sum(l.minutes)::int AS minutes FROM agency_time l JOIN agency_tasks t ON t.id=l.task_id
        JOIN clients c ON c.id=t.client_id WHERE l.created_at>=current_date-6 GROUP BY l.user_id)
      SELECT u.id,u.name,cap.minutes AS capacity,coalesce(w.planned,0) AS planned,coalesce(w.tasks,0) AS tasks,coalesce(s.minutes,0) AS minutes
      FROM team JOIN users u ON team.user_id=u.id AND u.disabled_at IS NULL LEFT JOIN work w ON w.assignee=u.id
      LEFT JOIN spent s ON s.user_id=u.id LEFT JOIN agency_capacity cap ON cap.owner_id=$1 AND cap.user_id=u.id
      ORDER BY planned DESC,u.name`, [actor])).rows : [];
    return { clients, links, workload, admin };
  });
}

export function clientBoard(actor: string, id: string): Promise<ClientBoard> {
  return transaction(async sql => {
    z.uuid().parse(id);
    await current(sql, actor);
    const { access, grant_id } = await lock(sql, actor, id, false);
    const [client] = await summaries(sql, actor, id);
    const tasks = (await sql.query<ClientBoard['tasks'][number]>(`SELECT t.id,t.project,t.title,t.assignee,u.name AS person,t.due,t.kind,
        t.estimate,coalesce((SELECT sum(l.minutes)::int FROM agency_time l WHERE l.task_id=t.id),0) AS minutes,
        t.predecessor IS NOT NULL AND p.completed_at IS NULL AS blocked,t.completed_at IS NOT NULL AS done,
        t.due<current_date AND t.completed_at IS NULL AS overdue,CASE WHEN $2<>'contractor' THEN p.title END AS dependency
      FROM agency_tasks t JOIN users u ON u.id=t.assignee LEFT JOIN agency_tasks p ON p.id=t.predecessor
      WHERE t.client_id=$1 AND ($2<>'contractor' OR (t.assignee=$3 AND t.assignee_grant=$4)) ORDER BY done,t.due,t.project,t.title`, [id,access,actor,grant_id])).rows;
    const board: ClientBoard = { client, tasks, members: [], colleagues: [], invoices: [], costs: [], reviews: [], history: [] };
    if (access !== 'owner') return board;
    board.members = (await sql.query<ClientBoard['members'][number]>(`SELECT u.id,u.name,m.access,m.hourly::float8
      FROM agency_members m JOIN users u ON u.id=m.user_id WHERE m.client_id=$1 AND u.disabled_at IS NULL ORDER BY u.name`, [id])).rows;
    board.colleagues = (await sql.query<ClientBoard['colleagues'][number]>(`SELECT id,name FROM users WHERE disabled_at IS NULL AND role IN ('marketer','admin') AND id<>$1 ORDER BY name`, [actor])).rows;
    board.invoices = (await sql.query<ClientBoard['invoices'][number]>(`SELECT i.number,i.status,(i.amount_paid-i.amount_refunded)::float8 AS paid,
      CASE WHEN i.status='open' THEN greatest(i.total-i.amount_paid,0)::float8 ELSE 0 END AS outstanding,
      CASE WHEN o.status IN ('Ready to fulfil','Fulfilled','Active') THEN m.email END AS recipient
      FROM agency_invoices a JOIN rev_invoices i ON i.id=a.invoice_id LEFT JOIN rev_order_access o ON o.invoice_id=i.id
      LEFT JOIN rev_members m ON m.id=o.member_id WHERE a.client_id=$1 ORDER BY i.issued_at DESC`, [id])).rows;
    board.costs = (await sql.query<ClientBoard['costs'][number]>(`SELECT id,category,note,amount::float8 FROM agency_costs WHERE client_id=$1 ORDER BY created_at DESC`, [id])).rows;
    board.reviews = (await sql.query<ClientBoard['reviews'][number]>(`SELECT r.id,r.task_id AS task,r.body,r.version,r.feedback,r.decision,i.number
      FROM agency_reviews r JOIN rev_invoices i ON i.id=r.invoice_id WHERE r.client_id=$1 ORDER BY r.posted_at DESC`, [id])).rows;
    board.history = (await sql.query<ClientBoard['history'][number]>(`SELECT a.action,a.created_at AS date,u.name AS actor FROM audit_log a
      LEFT JOIN users u ON u.id=a.actor_id WHERE a.entity_type='agency_client' AND a.entity_id=$1 ORDER BY a.created_at DESC LIMIT 50`, [id])).rows;
    return board;
  });
}
