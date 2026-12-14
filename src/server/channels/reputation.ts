// Google Business Profile v4. Replies are drafts until an owner approves the
// exact version. Publication receipts and Google's moderation state are distinct.
import { z } from 'zod';
import { AppError } from '../config';
import { db, transaction, type Sql } from '../db';
import { audit } from '../events';
import { schedulePlatformJob } from '../platform/jobs';
import { connected, type Connection, type For, providerJson, ProviderRefusal } from './connections';

const response = z.object({
  comment: z.string().max(4096), reviewReplyState: z.string().max(64).optional(),
  updateTime: z.iso.datetime({ offset: true }).optional(),
});
const remote = z.object({
  reviewId: z.string().regex(/^[\w-]{1,256}$/),
  reviewer: z.object({ displayName: z.string().max(512).optional(), isAnonymous: z.boolean().optional() }).optional(),
  starRating: z.enum(['ONE', 'TWO', 'THREE', 'FOUR', 'FIVE', 'STAR_RATING_UNSPECIFIED']),
  comment: z.string().max(32768).optional(), updateTime: z.iso.datetime({ offset: true }), reviewReply: response.optional(),
});
const listing = z.object({ reviews: z.array(remote).max(50).optional(), nextPageToken: z.string().max(4096).optional() });
const base = (cfg: For<'google'>) => `https://mybusiness.googleapis.com/v4/accounts/${cfg.account}/locations/${cfg.location}/reviews`;
const parseRemote = <T>(schema: z.ZodType<T>, value: unknown) => {
  const parsed = schema.safeParse(value);
  if (!parsed.success) throw new AppError(502, 'Google returned an unexpected response. Check the verified location and API permissions.');
  return parsed.data;
};
function content(item: z.infer<typeof remote>) {
  return {
    author: item.reviewer?.isAnonymous ? 'Anonymous' : item.reviewer?.displayName || 'Anonymous',
    rating: item.starRating, comment: item.comment ?? '', updateTime: item.updateTime,
    reply: item.reviewReply?.comment ?? '', state: item.reviewReply?.reviewReplyState ?? '',
    replyTime: item.reviewReply?.updateTime ?? '',
  };
}

async function authorize(config: For<'google'>) {
  const raw = await providerJson('https://oauth2.googleapis.com/token', {
    method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: config.clientId, client_secret: config.clientSecret, refresh_token: config.refreshToken,
      grant_type: 'refresh_token'
    }).toString(),
  });
  const token = parseRemote(z.object({ access_token: z.string().min(1).max(8192).regex(/^\S+$/) }), raw);
  return { authorization: 'Bearer ' + token.access_token };
}
export async function verifyLocation(config: For<'google'>) {
  parseRemote(listing, await providerJson(base(config) + '?pageSize=1', { headers: await authorize(config) }));
}

const jobName = 'channels.google_reviews';
type Monitor = { owner: string; revision: string };
export async function scheduleMonitor(data: Monitor, client: Sql = db, delay = 0) {
  const runAt = new Date(Date.now() + delay);
  await schedulePlatformJob(jobName, data.revision + ':' + Math.floor(runAt.getTime() / 60_000), data, { client, runAt });
}

export async function syncReviews(owner: string, revision?: string) {
  const link = await connected('google', owner, db, revision);
  const headers = await authorize(link.config);
  const seen = new Set<string>();
  let token = '';
  const started = Date.now();
  const incoming = new Map<string, ReturnType<typeof content>>();
  do {
    if (seen.has(token) || seen.size >= 20 || Date.now() - started > 30_000) {
      throw new AppError(409, 'Incomplete review list. Sync supports 20 pages per location. Prior records are unchanged.');
    }
    seen.add(token);
    await connected('google', owner, db, link.revision);
    const params = new URLSearchParams({ pageSize: '50', orderBy: 'updateTime desc' });
    if (token) params.set('pageToken', token);
    const batch = parseRemote(listing, await providerJson(base(link.config) + '?' + params, { headers }));
    for (const item of batch.reviews ?? []) incoming.set(item.reviewId, content(item));
    token = batch.nextPageToken ?? '';
  } while (token);

  return transaction(async sql => {
    await connected('google', owner, sql, link.revision);
    // Do not let an older or overlapping poll erase a more recent response.
    const current = await sql.query(
      `UPDATE inbox_connections SET synced_at=now(),sync_failed_at=NULL WHERE id=$1 AND revision=$2
       AND (synced_at IS NULL OR synced_at < $3)`, [link.id, link.revision, new Date(started)]);
    if (!current.rowCount) throw new AppError(409, 'A newer sync or reply completed. Refresh the list.');
    const batch = Array.from(incoming, ([remote_id, data]) => ({ remote_id, data }));
    await sql.query(
      `INSERT INTO inbox_reviews AS r(connection_id,remote_id,data,updated_at)
       SELECT $1, remote_id, data, (data->>'updateTime')::timestamptz
       FROM jsonb_to_recordset($2::jsonb) AS imported(remote_id text,data jsonb)
       ON CONFLICT (connection_id,remote_id) DO UPDATE
       SET data=EXCLUDED.data,updated_at=EXCLUDED.updated_at,version=r.version+1,dismissed=false,
           held=r.held AND r.draft IS DISTINCT FROM EXCLUDED.data->>'reply',
           draft=CASE WHEN r.held AND r.draft IS DISTINCT FROM EXCLUDED.data->>'reply' THEN r.draft ELSE NULL END
       WHERE r.data<>EXCLUDED.data AND r.updated_at <= EXCLUDED.updated_at`, [link.id, JSON.stringify(batch)]);
    // Remove disappeared reviews after a complete poll only. A pending handoff
    // still needs reconciliation, even if the underlying review disappears.
    await sql.query(`DELETE FROM inbox_reviews WHERE connection_id=$1 AND NOT held AND NOT (remote_id = ANY($2::text[]))`,
      [link.id, Array.from(incoming.keys())]);
    await audit(owner, 'reviews.sync', 'inbox_connection', link.id, `Read ${incoming.size} reviews`, sql);
    return { count: incoming.size };
  });
}

export const reviewHandlers = {
  [jobName]: async (data: Monitor) => {
    // A revoked job is terminal even if this owner reconnects at a later date.
    const active = await db.query(
      `SELECT 1 FROM inbox_connections c JOIN users u ON u.id=c.owner_id WHERE u.id=$1 AND u.role='admin'
        AND u.disabled_at IS NULL AND c.kind='google' AND c.revision=$2 AND c.credentials IS NOT NULL`, [data.owner, data.revision]);
    if (!active.rowCount) return;
    try {
      await syncReviews(data.owner, data.revision);
    } catch {
      await db.query('UPDATE inbox_connections SET sync_failed_at=now() WHERE revision=$1', [data.revision]);
      await scheduleMonitor(data, db, 60 * 60_000);
      return;
    }
    await scheduleMonitor(data, db, 30 * 60_000);
  },
};

export const reviewVersion = z.object({ id: z.uuid(), version: z.number().int().positive() });
export const moderationSchema = reviewVersion.extend({
  body: z.string().trim().min(1).refine(v => Buffer.byteLength(v) <= 4096, 'Use up to 4096 UTF-8 bytes.').nullable(),
});
const stale = () => new AppError(409, 'The review changed or is held. Sync reviews and check the current reply.');
export async function moderate(owner: string, { id, version, body }: z.infer<typeof moderationSchema>) {
  return transaction(async sql => {
    const link = await connected('google', owner, sql);
    const result = await sql.query(
      `UPDATE inbox_reviews SET draft=$4,dismissed=$5,version=version+1
       WHERE connection_id=$1 AND id=$2 AND version=$3 AND NOT held`,
      [link.id, id, version, body, body === null]);
    if (!result.rowCount) throw stale();
    await audit(owner, body === null ? 'reviews.dismissed' : 'reviews.drafted', 'inbox_review', id, 'Local moderation', sql);
    return { saved: true };
  });
}

async function reserve(link: Connection<'google'>, id: string, version: number, observed: ReturnType<typeof content>) {
  return transaction(async sql => {
    await connected('google', link.owner, sql, link.revision);
    const row = (await sql.query<{ draft: string }>(
      `UPDATE inbox_reviews SET held=true,version=version+1
       WHERE connection_id=$1 AND id=$2 AND version=$3 AND draft IS NOT NULL AND NOT held AND data=$4::jsonb RETURNING draft`,
      [link.id, id, version, JSON.stringify(observed)])).rows[0];
    if (!row) throw stale();
    await audit(link.owner, 'reviews.approved', 'inbox_review', id, `Approved version ${version} for Google`, sql);
    return row.draft;
  });
}
export async function publish(owner: string, { id, version }: z.infer<typeof reviewVersion>) {
  const link = await connected('google', owner);
  const target = (await db.query<{ remote_id: string }>(
    `SELECT remote_id FROM inbox_reviews WHERE connection_id=$1 AND id=$2 AND version=$3 AND draft IS NOT NULL AND NOT held`,
    [link.id, id, version])).rows[0];
  if (!target) throw stale();
  const headers = await authorize(link.config);
  const url = base(link.config) + '/' + encodeURIComponent(target.remote_id);
  const current = parseRemote(remote, await providerJson(url, { headers }));
  if (current.reviewId !== target.remote_id) throw stale();
  const draft = await reserve(link, id, version, content(current));
  const answer = await transaction(async sql => {
    await connected('google', owner, sql, link.revision);
    const fresh = await sql.query(`SELECT 1 FROM inbox_reviews WHERE id=$1 AND connection_id=$2
      AND version=$3 AND held AND draft=$4 FOR UPDATE`,[id,link.id,version+1,draft]);
    if (!fresh.rowCount) throw stale();
    return providerJson(url + '/reply', {
      method: 'PUT', headers: { ...headers, 'content-type': 'application/json' }, body: JSON.stringify({ comment: draft }),
    });
  }).catch(async error => {
    if (error instanceof ProviderRefusal) {
      await transaction(async sql => {
        const released = await sql.query(
          'UPDATE inbox_reviews SET held=false,version=version+1 WHERE id=$1 AND version=$2 AND held', [id, version + 1]);
        if (released.rowCount) await audit(owner, 'reviews.refused', 'inbox_review', id, 'Google refused the response', sql);
      });
      throw error;
    }
    return null;
  });
  const parsed = response.safeParse(answer);
  if (!parsed.success || parsed.data.comment !== draft) throw new AppError(502, 'Reply held. Sync reviews to reconcile with Google before taking action.');
  await transaction(async sql => {
    await sql.query('UPDATE inbox_connections SET synced_at=now() WHERE id=$1 AND revision=$2', [link.id, link.revision]);
    const updated = await sql.query(
      `UPDATE inbox_reviews SET draft=NULL,held=false,data=$4::jsonb,version=version+1
       WHERE id=$1 AND connection_id=$2 AND version=$3 AND held`,
      [id, link.id, version + 1, JSON.stringify(content({ ...current, reviewReply: parsed.data }))]);
    if (!updated.rowCount) throw stale();
    await audit(owner, 'reviews.replied', 'inbox_review', id, 'Google acknowledged the response', sql);
  });
  return { accepted: true };
}
