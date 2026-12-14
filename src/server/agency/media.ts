import { z } from 'zod';
import { AppError } from '../config';
import { transaction, type Sql } from '../db';
import { audit } from '../events';
import { readBody } from '../http';
import { schedulePlatformJob } from '../platform/jobs';
import { route } from '../routes/shared';
import { binding, graph, type Graph } from './meta';
import { current, lock } from './read';

const change = z.discriminatedUnion('action',[
  z.strictObject({ action: z.literal('draft'), message: z.string().trim().min(1).max(5000), when: z.iso.datetime(), requestId: z.uuid() }),
  z.strictObject({ action: z.literal('approve'), id: z.uuid() }),
  z.strictObject({ action: z.literal('cancel'), id: z.uuid() }),
]);
const digits = z.string().regex(/^\d{1,30}$/);
const account = z.object({ id: z.string(), currency: z.string(), spend_cap: digits.nullish() });
const metrics = z.object({
  account_id: digits, account_currency: z.string(), spend: z.string().regex(/^\d{1,20}(\.\d{1,6})?$/),
  clicks: digits, impressions: digits, date_start: z.iso.date(), date_stop: z.iso.date(),
});
type Report = z.infer<typeof metrics> & { spend_cap: string | null };
type Post = { id: string; body: string; status: string; publish_at: Date; receipt: string | null; page_id: string | null };
const missing = () => new AppError(404, 'Client or post not found.');
const job = 'agency.publish';

async function authorised(sql: Sql, actor: string, client: string) {
  if (await current(sql, actor) !== 'admin') throw missing();
  const info = await lock(sql, actor, client, false);
  if (info.access !== 'owner' || info.stage !== 'Active') throw missing();
  return info;
}

export function mediaBoard(actor: string, client: string) {
  return transaction(async sql => {
    await authorised(sql, actor, client);
    const access = binding(client);
    const posts = (await sql.query<Post>(
      `SELECT id,body,status,publish_at,receipt,page_id FROM agency_posts WHERE client_id=$1 AND owner_id=$2
       ORDER BY CASE WHEN status IN ('approved','draft','held') THEN 0 ELSE 1 END, publish_at,id LIMIT 500`, [client, actor])).rows;
    const ads = (await sql.query<{report: Report; checked_at: Date}>(
      "SELECT report,checked_at FROM agency_ad_reports WHERE client_id=$1 AND report->>'account_id'=$2",[client,access.account ?? null])).rows[0];
    return { posts, page: access.pageToken ? access.page : null, account: access.adsToken ? access.account : null,
      report: ads?.report ?? null, checked: ads?.checked_at ?? null };
  });
}

export function mediaChange(actor: string, client: string, data: unknown) {
  const item = change.parse(data);
  return transaction(async sql => {
    await authorised(sql,actor,client);
    if (item.action === 'draft') {
      const inserted = await sql.query<{id:string}>(
        `INSERT INTO agency_posts (client_id,owner_id,body,publish_at,request_id) VALUES ($1,$2,$3,$4,$5)
        ON CONFLICT (owner_id,request_id) DO NOTHING RETURNING id`, [client,actor,item.message,item.when,item.requestId]);
      if (inserted.rows.length) {
        await audit(actor,'draft','agency_post',inserted.rows[0].id,client,sql);
        return inserted.rows[0];
      }
      const prior = (await sql.query<{id:string}>(
        'SELECT id FROM agency_posts WHERE client_id=$1 AND owner_id=$2 AND body=$3 AND publish_at=$4 AND request_id=$5',
        [client,actor,item.message,item.when,item.requestId])).rows[0];
      if (!prior) throw new AppError(409,'This request was already used for another draft.');
      return prior;
    }
    const post = (await sql.query<Post>(
      'SELECT * FROM agency_posts WHERE id=$1 AND client_id=$2 AND owner_id=$3 FOR UPDATE',[item.id,client,actor])).rows[0];
    if (!post) throw missing();
    if (item.action === 'cancel') {
      if (!['draft','approved'].includes(post.status)) throw new AppError(409,'This post cannot be cancelled.');
      await sql.query("UPDATE agency_posts SET status='cancelled' WHERE id=$1",[item.id]);
    } else {
      if (post.status !== 'draft' || post.publish_at.getTime() <= Date.now()) throw new AppError(409,'Choose an unpublished draft with a future publication time.');
      const access = binding(client);
      if (!access.page || !access.pageToken) throw new AppError(409,'A Page and publishing token are required.');
      await sql.query("UPDATE agency_posts SET status='approved', page_id=$2, approved_at=now() WHERE id=$1",[item.id,access.page]);
      await schedulePlatformJob(job,item.id,{id:item.id},{client:sql,runAt:post.publish_at});
    }
    await audit(actor,item.action,'agency_post',item.id,client,sql);
    return {id:item.id};
  });
}

// Reserve before crossing the network. Held is deliberately terminal for the worker, even on crash.
export async function publishPost({id}: {id:string}, send: Graph = graph) {
  const ready = await transaction(async sql => {
    const post = (await sql.query<{client_id:string; owner_id:string; page_id:string; body:string}>(
      `SELECT p.client_id,p.owner_id,p.page_id,p.body FROM agency_posts p
       JOIN agency_clients c ON c.id=p.client_id AND c.stage='Active' AND c.owner_id=p.owner_id
       JOIN users u ON u.id=p.owner_id AND u.role='admin' AND u.disabled_at IS NULL
       WHERE p.id=$1 AND p.status='approved' AND p.authority_revoked_at IS NULL AND p.publish_at<=now() FOR SHARE OF u,c FOR UPDATE OF p`,[id])).rows[0];
    if (!post) return;
    const access = binding(post.client_id);
    if (!access.pageToken || post.page_id !== access.page) {
      await sql.query("UPDATE agency_posts SET status='cancelled' WHERE id=$1",[id]);
      await audit(post.owner_id,'cancel','agency_post',id,'Page binding changed',sql);
      return;
    }
    await sql.query("UPDATE agency_posts SET status='held',reserved_at=now() WHERE id=$1",[id]);
    await audit(post.owner_id,'reserve','agency_post',id,post.page_id,sql);
    return {...post,token:access.pageToken};
  });
  if (!ready) return;
  // The reservation above is durable even if this transaction rolls back.
  // Recheck the grant after that commit, then serialise revocation with the
  // bounded provider request. A subsequent invocation never claims held work.
  await transaction(async sql => {
    const active = await sql.query(
      `SELECT 1 FROM agency_posts p
       JOIN agency_clients c ON c.id=p.client_id AND c.stage='Active' AND c.owner_id=p.owner_id
       JOIN users u ON u.id=p.owner_id AND u.role='admin' AND u.disabled_at IS NULL
       WHERE p.id=$1 AND p.client_id=$2 AND p.owner_id=$3 AND p.page_id=$4 AND p.body=$5
         AND p.status='held' AND p.authority_revoked_at IS NULL AND p.publish_at<=now()
       FOR SHARE OF u,c FOR UPDATE OF p`,[id,ready.client_id,ready.owner_id,ready.page_id,ready.body]);
    const access = binding(ready.client_id);
    if (!active.rows.length || access.page !== ready.page_id || access.pageToken !== ready.token) {
      const stopped = await sql.query("UPDATE agency_posts SET status='cancelled' WHERE id=$1 AND status='held' RETURNING id",[id]);
      if (stopped.rows.length) await audit(ready.owner_id,'cancel','agency_post',id,'Authority changed before delivery',sql);
      return;
    }
    const result = await send(ready.page_id + '/feed',ready.token,ready.body).catch(() => null);
    const receipt = z.object({id:z.string().regex(/^\d+(_\d+)?$/).max(80)}).safeParse(result);
    if (!receipt.success || (receipt.data.id.includes('_') && !receipt.data.id.startsWith(ready.page_id+'_'))) return;
    await sql.query("UPDATE agency_posts SET status='published',receipt=$2 WHERE id=$1 AND status='held'",[id,receipt.data.id]);
    await audit(ready.owner_id,'published','agency_post',id,receipt.data.id,sql);
  });
}

export async function syncAds(actor: string, client: string, read: Graph = graph) {
  const info = await transaction(sql => authorised(sql,actor,client));
  const {account: id, adsToken} = binding(client);
  if (!id || !adsToken) throw new AppError(409,'Configure a read-only advertising connection for this client.');
  const path = 'act_' + id;
  const details = account.safeParse(await read(path + '?fields=id,currency,spend_cap', adsToken));
  if (!details.success || details.data.id !== path || details.data.currency !== info.currency) throw new AppError(409,'Check the connected account and client currency.');
  const report = z.object({data:z.array(metrics).length(1)}).safeParse(await read(
    path + '/insights?level=account&date_preset=last_30d&fields=account_id,account_currency,spend,clicks,impressions,date_start,date_stop',adsToken));
  if (!report.success || report.data.data[0].account_id !== id || report.data.data[0].account_currency !== info.currency) {
    throw new AppError(502,'No matching account summary returned. The last report was retained.');
  }
  return transaction(async sql => {
    await authorised(sql,actor,client);
    if (binding(client).account !== id) throw new AppError(409,'The account changed. Refresh before trying again.');
    await sql.query(`INSERT INTO agency_ad_reports (client_id,report) VALUES ($1,$2)
      ON CONFLICT (client_id) DO UPDATE SET report=excluded.report, checked_at=now()`,
      [client,JSON.stringify({...report.data.data[0],spend_cap:details.data.spend_cap ?? null})]);
    await audit(actor,'read-insights','agency_client',client,path,sql);
    return {ok:true};
  });
}

export const mediaEndpoints = [
  route('GET', /^agency\/([a-f0-9-]{36})\/media$/, ({user,params}) => mediaBoard(user.id,z.uuid().parse(params[0])), 'admin'),
  route('POST', /^agency\/([a-f0-9-]{36})\/media$/, async ({user,params,request}) =>
    mediaChange(user.id,z.uuid().parse(params[0]),await readBody(request,change)), 'admin'),
  route('POST', /^agency\/([a-f0-9-]{36})\/insights$/, ({user,params}) => syncAds(user.id,z.uuid().parse(params[0])), 'admin'),
];
