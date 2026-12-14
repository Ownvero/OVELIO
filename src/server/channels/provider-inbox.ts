import { z } from 'zod';
import { inboxKinds, type ProviderInbox } from '@/contracts/provider-inbox';
import { AppError } from '../config';
import { encryptToken } from '../crm/mailboxes';
import { db, transaction, type Sql } from '../db';
import { audit } from '../events';
import { readBody } from '../http';
import { route } from '../routes/shared';
import { blockers, connectionSchema, type Credentials, requireEnabled } from './connections';
import { identify, identitySchema, reply, replySchema, verifyPage } from './messenger';
import { publicOrigin } from './providers';
import { moderate, moderationSchema, publish, reviewVersion, scheduleMonitor, syncReviews, verifyLocation } from './reputation';
import { provisionVoice } from './voice';

const disconnectSchema = z.object({ kind: z.enum(inboxKinds) });
async function assertAdmin(sql: Sql, owner: string) {
  if (!(await sql.query("SELECT 1 FROM users WHERE id=$1 AND disabled_at IS NULL AND role='admin' FOR SHARE", [owner])).rowCount) {
    throw new AppError(403, 'An active administrator is required.');
  }
}

async function connect(owner: string, config: Credentials) {
  requireEnabled();
  return transaction(async sql => {
    // Serialise installers, including the remote routing change on an existing
    // number. A second administrator cannot reroute a connected channel.
    await assertAdmin(sql, owner);
    await sql.query('SELECT pg_advisory_xact_lock(548321,hashtext($1))', [config.kind]);
    const active = await sql.query('SELECT 1 FROM inbox_connections WHERE kind=$1 AND credentials IS NOT NULL', [config.kind]);
    if (active.rowCount) throw new AppError(409, 'The existing owner must disconnect this channel first.');
    const identity = config.kind === 'messenger' ? config.page : config.kind === 'voice' ?
      config.accountSid + '/' + config.numberSid + '/' + config.phone : config.account + '/' + config.location;
    const connection = (await sql.query<{ id: string; revision: string }>(
      `INSERT INTO inbox_connections(owner_id,kind,identity,credentials) VALUES ($1,$2,$3,$4)
       ON CONFLICT (kind,owner_id,identity) DO UPDATE SET credentials=EXCLUDED.credentials,revision=gen_random_uuid()
       RETURNING id,revision`, [owner, config.kind, identity, encryptToken(JSON.stringify(config))])).rows[0];
    if (config.kind === 'messenger') await verifyPage(config);
    if (config.kind === 'voice') await provisionVoice(config);
    if (config.kind === 'google') {
      await verifyLocation(config);
      await scheduleMonitor({ owner, revision: connection.revision }, sql);
    }
    await audit(owner, 'provider.connected', 'inbox_connection', connection.id, config.kind, sql);
    return { saved: true };
  });
}

async function disconnect(owner: string, { kind }: z.infer<typeof disconnectSchema>) {
  return transaction(async sql => {
    await assertAdmin(sql, owner);
    const previous = (await sql.query<{ id: string }>(
      `UPDATE inbox_connections SET credentials=NULL,revision=gen_random_uuid()
       WHERE owner_id=$1 AND kind=$2 AND credentials IS NOT NULL RETURNING id`, [owner, kind])).rows[0];
    if (!previous) throw new AppError(404, 'No provider was configured by this owner.');
    await audit(owner, 'provider.disconnected', 'inbox_connection', previous.id, kind, sql);
    return { removed: true };
  });
}

async function inbox(owner: string, query: URLSearchParams): Promise<ProviderInbox> {
  const page = z.coerce.number().int().min(1).max(100_000).parse(query.get('page') ?? 1);
  return transaction(async sql => {
    await assertAdmin(sql, owner);
    const active = (await sql.query<ProviderInbox['links'][number] & { id: string }>(
      `SELECT id,kind,identity,synced_at AS synced,sync_failed_at AS failed FROM inbox_connections
       WHERE owner_id=$1 AND credentials IS NOT NULL ORDER BY kind FOR SHARE`, [owner])).rows;
    const result: ProviderInbox = {
      blockers: blockers(), callback: publicOrigin() ? publicOrigin() + '/api/public/channels/messenger' : null,
      links: active.map(({ kind, identity, synced, failed }) => ({ kind, identity, synced, failed })),
      threads: [], calls: [], reviews: [],
    };
    for (const link of active) {
      const values = [link.id, (page - 1) * 20];
      if (link.kind === 'google') result.reviews = (await sql.query<ProviderInbox['reviews'][number]>(
        `SELECT id,data,draft,dismissed,held,version FROM inbox_reviews WHERE connection_id=$1
         ORDER BY updated_at DESC,id LIMIT 20 OFFSET $2`, values)).rows;
      if (link.kind === 'voice') result.calls = (await sql.query<ProviderInbox['calls'][number]>(
        `SELECT call_id AS "callId",caller,consent,started_at AS started,recording_id AS recording,
           recording_seconds AS recorded,final_status AS status,duration_seconds AS duration
         FROM inbox_calls WHERE connection_id=$1 ORDER BY started_at DESC,call_id LIMIT 20 OFFSET $2`, values)).rows;
      if (link.kind === 'messenger') result.threads = (await sql.query<ProviderInbox['threads'][number]>(
        `SELECT t.id,t.person,t.label,t.contact_id::integer AS contact,t.last_inbound AS "lastInbound",
          (SELECT jsonb_agg(history ORDER BY history.at,history.id) FROM (
            SELECT m.id,m.body,m.status,m.occurred_at AS at FROM messenger_messages m
            WHERE m.thread_id=t.id AND m.connection_id=$1 ORDER BY m.occurred_at DESC,m.id DESC LIMIT 30
          ) history) AS messages
         FROM messenger_threads t WHERE t.connection_id=$1 ORDER BY t.updated_at DESC,t.id LIMIT 20 OFFSET $2`, values)).rows;
    }
    return result;
  });
}

export const providerEndpoints = [
  route('GET', /^channels\/providers$/, ({ user, query }) => inbox(user.id, query), 'admin'),
  route('POST', /^channels\/providers\/connect$/, async ({ user, request }) => connect(user.id, await readBody(request, connectionSchema, 16384)), 'admin'),
  route('POST', /^channels\/providers\/disconnect$/, async ({ user, request }) => disconnect(user.id, await readBody(request, disconnectSchema, 256)), 'admin'),
  route('POST', /^channels\/providers\/identify$/, async ({ user, request }) => identify(user, await readBody(request, identitySchema, 2048)), 'admin'),
  route('POST', /^channels\/providers\/reply$/, async ({ user, request }) => reply(user.id, await readBody(request, replySchema, 16384)), 'admin'),
  route('POST', /^channels\/providers\/sync$/, async ({ user }) => syncReviews(user.id), 'admin'),
  route('POST', /^channels\/providers\/moderate$/, async ({ user, request }) => moderate(user.id, await readBody(request, moderationSchema, 32_768)), 'admin'),
  route('POST', /^channels\/providers\/publish$/, async ({ user, request }) => publish(user.id, await readBody(request, reviewVersion, 1024)), 'admin'),
];
