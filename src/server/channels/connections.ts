import { z } from 'zod';
import type { InboxKind } from '@/contracts/provider-inbox';
import { AppError } from '../config';
import { db, type Sql } from '../db';
import { decryptToken } from '../crm/mailboxes';
import { readBodyBytes } from '../http';
import { providerBlockers, providerFetch, publicOrigin } from './providers';

const digits = z.string().regex(/^\d{1,40}$/);
const secret = z.string().trim().min(12).max(4096).regex(/^\S+$/);
export const connectionSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('messenger'), page: digits, appSecret: secret, verifyToken: secret, accessToken: secret }).strict(),
  z.object({
    kind: z.literal('voice'), accountSid: z.string().regex(/^AC[0-9a-f]{32}$/i),
    numberSid: z.string().regex(/^PN[0-9a-f]{32}$/i), phone: z.string().regex(/^\+[1-9]\d{6,14}$/),
    authToken: secret, confirm: z.literal(true)
  }).strict(),
  z.object({ kind: z.literal('google'), account: digits, location: digits, clientId: secret, clientSecret: secret, refreshToken: secret }).strict(),
]);
export type Credentials = z.infer<typeof connectionSchema>;
export type For<K extends InboxKind> = Extract<Credentials, { kind: K }>;
export type Connection<K extends InboxKind> = { id: string; owner: string; revision: string; config: For<K> };
export function blockers() {
  const issues = providerBlockers().map(issue => issue.includes('preview') ? 'External channels are disabled in the developer preview.' : issue);
  if (publicOrigin() && !publicOrigin()?.startsWith('https://')) issues.push('Set an HTTPS APP_ORIGIN to use external channels.');
  return issues;
}

export function requireEnabled() {
  const reason = blockers()[0];
  if (reason) throw new AppError(409, reason);
}

// Only signed webhook handlers omit the owner. Workers also pass a revision so a
// pending job cannot use a rotated credential or a replacement account.
export async function connected<K extends InboxKind>(kind: K, owner?: string, sql: Sql = db, revision?: string): Promise<Connection<K>> {
  requireEnabled();
  const row = (await sql.query<{ id: string; owner_id: string; revision: string; credentials: string }>(
    `SELECT c.id, c.owner_id, c.revision, c.credentials FROM inbox_connections c JOIN users u ON u.id=c.owner_id
     WHERE c.kind=$1 AND c.credentials IS NOT NULL AND u.disabled_at IS NULL AND u.role='admin'
     AND ($2::uuid IS NULL OR u.id=$2) AND ($3::uuid IS NULL OR c.revision=$3)`,
    [kind, owner ?? null, revision ?? null])).rows[0];
  if (!row) throw new AppError(403, 'No connected account is available to this owner.');
  try {
    const config = connectionSchema.parse(JSON.parse(decryptToken(row.credentials)));
    if (config.kind !== kind) throw new Error();
    return { id: row.id, owner: row.owner_id, revision: row.revision, config: config as For<K> };
  } catch {
    throw new AppError(409, 'The connection key changed. Disconnect and configure this provider again.');
  }
}

// Only definite, authenticated refusals may release a reserved write.
// Transport failures, redirects, timeout/conflict and 5xx are ambiguous.
export class ProviderRefusal extends AppError { }

// Provider destinations are constants. Never forward tokens across redirects,
// include an upstream error body in the console, or accept unbounded responses.
export async function providerJson(url: string, init: RequestInit = {}): Promise<unknown> {
  requireEnabled();
  try {
    const result = await providerFetch(url, { ...init, cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(12_000) });
    if (!result.ok) {
      await result.body?.cancel();
      if ([400, 401, 403, 404, 413, 422, 429].includes(result.status)) {
        throw new ProviderRefusal(502, `Provider refused this request (HTTP ${result.status}). Check permissions and content before retrying.`);
      }
      throw new AppError(502, `Provider returned HTTP ${result.status}. Check credentials, permissions and account settings.`);
    }
    return JSON.parse((await readBodyBytes(result, 2_000_000)).toString('utf8'));
  } catch (error) {
    if (error instanceof AppError && error.status === 502) throw error;
    throw new AppError(502, 'Unable to confirm the provider response. Check the provider before retrying.');
  }
}
