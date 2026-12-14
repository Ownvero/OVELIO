import { z } from 'zod';
import { healthOptions, stages, taskKinds } from '@/contracts/agency';
import { AppError } from '../config';
import { transaction, type Sql } from '../db';
import { audit } from '../events';
import { readBody } from '../http';
import { currency } from '../revenue/shared';
import { route } from '../routes/shared';
import { clientBoard, current, lock, portfolio } from './read';

export { portfolio, clientBoard };
const label = z.string().trim().min(1).max(120).regex(/^[^\p{Cc}\p{Cf}<>]+$/u);
const money = z.number().min(0).max(999999999).refine(n => Math.abs(n - Math.round(n*100)/100) < 1e-9, 'Use at most two decimal places.');
const day = z.iso.date().refine(v => v >= '1900-01-01' && v <= '9999-12-31');
const create = z.strictObject({ name: label, currency, link: z.uuid().optional(), stage: z.enum(['Lead','Onboarding','Active']).default('Onboarding') });
const operation = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('profile'), stage: z.enum(stages), health: z.enum(healthOptions), renewal: day.nullable(),
    objective: z.string().trim().max(1000), hourly: money }),
  z.strictObject({ kind: z.literal('member'), user: z.uuid(), access: z.enum(['employee','contractor']), hourly: money }),
  z.strictObject({ kind: z.literal('revoke'), user: z.uuid() }),
  z.strictObject({ kind: z.literal('task'), project: label, title: label, type: z.enum(taskKinds).default('Task'), due: day,
    estimate: z.number().int().min(0).max(60000), assignee: z.uuid(), after: z.uuid().optional() }),
  z.strictObject({ kind: z.literal('time'), task: z.uuid(), minutes: z.number().int().min(1).max(1440) }),
  z.strictObject({ kind: z.literal('done'), task: z.uuid() }),
  z.strictObject({ kind: z.literal('reschedule'), task: z.uuid(), assignee: z.uuid(), due: day }),
  z.strictObject({ kind: z.literal('invoice'), number: label }),
  z.strictObject({ kind: z.literal('cost'), category: z.enum(['expense','advertising']), note: label, amount: money.refine(n => n >= .01) }),
  z.strictObject({ kind: z.literal('review'), task: z.uuid(), number: label, recipient: z.email().max(254), body: z.string().trim().min(1).max(4000) }),
  z.strictObject({ kind: z.literal('withdraw'), review: z.uuid() }),
]);
const update = z.strictObject({ revision: z.number().int().positive(), op: operation });
const capacity = z.strictObject({ user: z.uuid(), minutes: z.number().int().min(0).max(10080) });

async function administrator(sql: Sql, actor: string) {
  if (await current(sql, actor) !== 'admin') throw new AppError(403, 'Current administrator access required.');
}

export function createClient(actor: string, data: unknown) {
  return transaction(async sql => {
    await administrator(sql, actor);
    const input = create.parse(data);
    if (input.link && !(await sql.query('SELECT 1 FROM workspace_links WHERE id=$1 AND owner_id=$2 FOR SHARE', [input.link,actor])).rows.length) {
      throw new AppError(404, 'Workspace link not found.');
    }
    const { rows: [client] } = await sql.query<{ id: string }>(`INSERT INTO agency_clients(name,currency,owner_id,link_id,stage)
      VALUES ($1,$2,$3,$4,$5) ON CONFLICT DO NOTHING RETURNING id`, [input.name,input.currency,actor,input.link,input.stage]);
    if (!client) throw new AppError(409, 'You already use this name or link for a client.');
    await audit(actor, 'agency.created', 'agency_client', client.id, '', sql);
    return client;
  });
}

export function setCapacity(actor: string, data: unknown) {
  return transaction(async sql => {
    await administrator(sql, actor);
    const { user, minutes } = capacity.parse(data);
    if (user !== actor && !(await sql.query(`SELECT 1 FROM agency_clients c JOIN agency_members m ON m.client_id=c.id
      WHERE c.owner_id=$1 AND m.user_id=$2 AND c.stage<>'Archived' FOR SHARE OF c,m`, [actor,user])).rows.length) {
      throw new AppError(404, 'Team member not found.');
    }
    await sql.query(`INSERT INTO agency_capacity(owner_id,user_id,minutes) VALUES ($1,$2,$3)
      ON CONFLICT (owner_id,user_id) DO UPDATE SET minutes=excluded.minutes`, [actor,user,minutes]);
    await audit(actor,'agency.capacity','user',user,'',sql);
    return { ok: true };
  });
}

async function checkAssignee(sql: Sql, client: string, owner: string, user: string) {
  if (user !== owner && !(await sql.query('SELECT 1 FROM agency_members WHERE client_id=$1 AND user_id=$2 FOR SHARE', [client,user])).rows.length) {
    throw new AppError(409, 'Choose a team member assigned to this client.');
  }
}

type Operation = z.infer<typeof operation>;
type ClientLock = Awaited<ReturnType<typeof lock>>;

async function apply(sql: Sql, id: string, actor: string, client: ClientLock, op: Operation): Promise<string | undefined> {
  const owner = client.access === 'owner';
  if (!owner && op.kind !== 'done' && op.kind !== 'time') throw new AppError(403, 'Only this client’s owner can make that change.');
  if (client.stage === 'Archived' || (client.stage === 'Paused' && !['profile','revoke','withdraw'].includes(op.kind))) {
    throw new AppError(409, 'This client is paused or archived.');
  }
  switch (op.kind) {
    case 'profile': {
      if (op.stage === 'Archived') {
        if ((await sql.query('SELECT 1 FROM agency_tasks WHERE client_id=$1 AND completed_at IS NULL LIMIT 1', [id])).rows.length) {
          throw new AppError(409, 'Finish open work before archiving this client.');
        }
        await sql.query('DELETE FROM agency_members WHERE client_id=$1', [id]);
      }
      await sql.query(`UPDATE agency_clients SET stage=$2,health=$3,renewal=$4,objective=$5,hourly=$6 WHERE id=$1`,
        [id,op.stage,op.health,op.renewal,op.objective,op.hourly]);
      return;
    }
    case 'member': {
      if (op.user === actor || !(await sql.query("SELECT 1 FROM users WHERE id=$1 AND disabled_at IS NULL AND role IN ('marketer','admin') FOR SHARE", [op.user])).rows.length) {
        throw new AppError(409, 'Choose an active marketer or administrator as a team member.');
      }
      await sql.query(`INSERT INTO agency_members(client_id,user_id,access,hourly) VALUES ($1,$2,$3,$4)
        ON CONFLICT (client_id,user_id) DO UPDATE SET access=excluded.access,hourly=excluded.hourly`, [id,op.user,op.access,op.hourly]);
      return op.user;
    }
    case 'revoke': {
      if (!(await sql.query('DELETE FROM agency_members WHERE client_id=$1 AND user_id=$2 RETURNING user_id', [id,op.user])).rows.length) {
        throw new AppError(404, 'Team member not found.');
      }
      await sql.query('UPDATE agency_tasks SET assignee=$3 WHERE client_id=$1 AND assignee=$2 AND completed_at IS NULL', [id,op.user,actor]);
      return op.user;
    }
    case 'task': {
      await checkAssignee(sql,id,actor,op.assignee);
      if (op.after && !(await sql.query('SELECT 1 FROM agency_tasks WHERE client_id=$1 AND id=$2', [id,op.after])).rows.length) {
        throw new AppError(409, 'Select a dependency from this client.');
      }
      return (await sql.query<{ id: string }>(`INSERT INTO agency_tasks(client_id,project,title,assignee,kind,due,estimate,predecessor)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id`, [id,op.project,op.title,op.assignee,op.type,op.due,op.estimate,op.after])).rows[0].id;
    }
    case 'time':
    case 'done':
    case 'reschedule':
    case 'review': {
      const task = (await sql.query<{ kind: string; blocked: boolean; assignee: string }>(`SELECT t.kind,t.assignee,
        EXISTS(SELECT 1 FROM agency_tasks p WHERE p.id=t.predecessor AND p.completed_at IS NULL) AS blocked
        FROM agency_tasks t WHERE t.client_id=$1 AND t.id=$2 AND t.completed_at IS NULL AND ($3 OR (t.assignee=$4 AND t.assignee_grant=$5))`,
      [id,op.task,owner,actor,client.grant_id])).rows[0];
      if (!task) throw new AppError(404, 'Open task not found.');
      if (op.kind === 'reschedule') {
        await checkAssignee(sql,id,actor,op.assignee);
        await sql.query('UPDATE agency_tasks SET assignee=$2,due=$3 WHERE id=$1', [op.task,op.assignee,op.due]);
        return op.task;
      }
      if (task.blocked) throw new AppError(409, 'Finish the dependency before starting this work.');
      if (op.kind === 'time') {
        if (task.assignee !== actor) throw new AppError(403, 'Only the assignee can record time.');
        await sql.query(`INSERT INTO agency_time(task_id,user_id,minutes,hourly)
          SELECT $1,$2,$3,CASE WHEN c.owner_id=$2 THEN c.hourly ELSE m.hourly END
          FROM agency_clients c LEFT JOIN agency_members m ON m.client_id=c.id AND m.user_id=$2 WHERE c.id=$4`, [op.task,actor,op.minutes,id]);
        return op.task;
      }
      if (op.kind === 'done') {
        if (task.kind === 'Deliverable') throw new AppError(409, 'A client must approve the deliverable in their portal.');
        await sql.query('UPDATE agency_tasks SET completed_at=now() WHERE id=$1', [op.task]);
        return op.task;
      }
      if (task.kind !== 'Deliverable' || client.stage !== 'Active') throw new AppError(409, 'Choose an active client and a deliverable.');
      const { rows: [saved] } = await sql.query<{ id: string }>(`INSERT INTO agency_reviews(client_id,invoice_id,task_id,version,body)
        SELECT $1,a.invoice_id,$2,(SELECT coalesce(max(version),0)+1 FROM agency_reviews WHERE task_id=$2),$3
        FROM agency_invoices a JOIN rev_order_access o ON o.invoice_id=a.invoice_id JOIN rev_members m ON m.id=o.member_id
        WHERE a.client_id=$1 AND o.invoice_number=$4 AND m.email=$5 AND o.status IN ('Ready to fulfil','Fulfilled','Active')
        ON CONFLICT DO NOTHING RETURNING id`, [id,op.task,op.body,op.number,op.recipient]);
      if (!saved) throw new AppError(409, 'Check the paid portal order, recipient and pending versions.');
      return saved.id;
    }
    case 'withdraw': {
      const result = await sql.query(`UPDATE agency_reviews SET decision='Withdrawn',decided_at=now()
        WHERE client_id=$1 AND id=$2 AND decision IS NULL RETURNING id`, [id,op.review]);
      if (!result.rows.length) throw new AppError(409,'This version is no longer pending.');
      return op.review;
    }
    case 'invoice': {
      const result = await sql.query<{ invoice_id: string }>(`INSERT INTO agency_invoices(client_id,invoice_id)
        SELECT $1,id FROM rev_invoices WHERE number=$2 AND created_by=$3 AND currency=$4 AND status IN ('open','paid')
        ON CONFLICT DO NOTHING RETURNING invoice_id`, [id,op.number,actor,client.currency]);
      if (!result.rows.length) throw new AppError(409,'Choose your own unlinked open or paid invoice in the client currency.');
      return result.rows[0].invoice_id;
    }
    case 'cost':
      return (await sql.query<{ id: string }>(`INSERT INTO agency_costs(client_id,category,note,amount) VALUES ($1,$2,$3,$4) RETURNING id`,
        [id,op.category,op.note,op.amount])).rows[0].id;
  }
}

export function changeClient(actor: string, id: string, data: unknown) {
  const { revision, op } = update.parse(data);
  return transaction(async sql => {
    const role = await current(sql, actor);
    const client = await lock(sql, actor, z.uuid().parse(id), true);
    if (role === 'analyst') throw new AppError(403,'Your role cannot change client work.');
    if (client.revision !== revision) throw new AppError(409, 'This client changed. Refresh the client and review before saving.');
    const item = await apply(sql,id,actor,client,op);
    await sql.query('UPDATE agency_clients SET revision=revision+1 WHERE id=$1', [id]);
    await audit(actor, 'agency.' + op.kind, 'agency_client', id, item ?? '', sql);
    return { item, revision: revision+1 };
  });
}

export const agencyEndpoints = [
  route('GET', /^agency$/, ({ user }) => portfolio(user.id)),
  route('POST', /^agency$/, async ({ user,request }) => createClient(user.id,await readBody(request,create,4096)), 'admin'),
  route('POST', /^agency\/capacity$/, async ({ user,request }) => setCapacity(user.id,await readBody(request,capacity,1024)), 'admin'),
  route('GET', /^agency\/([a-f0-9-]+)$/, ({ user,params }) => clientBoard(user.id,params[0])),
  route('POST', /^agency\/([a-f0-9-]+)$/, async ({ user,request,params }) => changeClient(user.id,params[0],await readBody(request,update,32768)), 'marketer'),
];
