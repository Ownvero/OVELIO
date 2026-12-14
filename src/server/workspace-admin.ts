import { createHash, randomBytes } from 'node:crypto';
import { z } from 'zod';
import { AppError } from './config';
import { loadPipelines } from './crm/shared';
import { transaction, type Sql } from './db';
import { audit } from './events';
import { readBody } from './http';
import { hashPassword } from './password';
import { route } from './routes/shared';
import { snapshotEndpoints } from './workspace-snapshots';
import { isDevPreviewMode } from './dev-preview';

const hash = (s: string) => createHash('sha256').update(s).digest('hex');
const label = z.string().trim().min(1).max(80).regex(/^[^\p{Cc}\p{Cf}<>]+$/u);
const invite = z.strictObject({ email: z.email().max(254).toLowerCase(), role: z.enum(['marketer', 'analyst']) });
const link = z.strictObject({ label, origin: z.url({ protocol: /^https$/ }).max(255).refine(raw => {
  const url = new URL(raw);
  return raw === url.origin || raw === url.origin + '/';
}, 'Use only the HTTPS origin, without credentials, path or query.').transform(raw => new URL(raw).origin) });
export const joinInput = z.strictObject({
  code: z.string().trim().regex(/^[A-Za-z0-9_-]{43}$/), name: label, password: z.string().min(14).max(128),
});

function asAdmin<T>(actor: string, run: (sql: Sql) => Promise<T>) {
  return transaction(async sql => {
    const ok = await sql.query("SELECT 1 FROM users WHERE id = $1 AND role = 'admin' AND disabled_at IS NULL FOR SHARE", [actor]);
    if (!ok.rows.length) throw new AppError(403, 'You need current administrator access.');
    return run(sql);
  });
}

export async function issueInvite(actor: string, data: unknown) {
  const { email, role } = invite.parse(data);
  return asAdmin(actor, async sql => {
    await sql.query('SELECT pg_advisory_xact_lock(64337002)');
    if ((await sql.query('SELECT 1 FROM users WHERE email=$1', [email])).rows.length) throw new AppError(409, 'That account already exists.');
    await sql.query('UPDATE workspace_invitations SET revoked_at=now() WHERE email=$1 AND revoked_at IS NULL AND consumed_at IS NULL', [email]);
    const code = randomBytes(32).toString('base64url');
    const { rows: [row] } = await sql.query<{ id: string }>(
      'INSERT INTO workspace_invitations (email, role, issued_by, digest) VALUES ($1,$2,$3,$4) RETURNING id',
      [email, role, actor, hash(code)]);
    await audit(actor, 'invite', 'invitation', row.id, role, sql);
    return { id: row.id, code };
  });
}

export async function acceptInvite(input: z.infer<typeof joinInput>) {
  const { code, name, password } = joinInput.parse(input);
  const passwordHash = await hashPassword(password);
  return transaction(async sql => {
    const { rows: [row] } = await sql.query<{ id: string; email: string; role: string }>(
      `SELECT i.id,i.email,i.role FROM workspace_invitations i JOIN users u ON u.id=i.issued_by
       WHERE i.digest=$1 AND i.expires_at>now() AND i.revoked_at IS NULL AND i.consumed_at IS NULL
         AND u.role='admin' AND u.disabled_at IS NULL FOR UPDATE OF i FOR SHARE OF u`, [hash(code)]);
    if (!row) throw new AppError(400, 'This invitation is unavailable. Request a new code.');
    const inserted = await sql.query<{ id: string }>(
      'INSERT INTO users(email,name,role,password_hash) VALUES ($1,$2,$3,$4) ON CONFLICT DO NOTHING RETURNING id',
      [row.email, name, row.role, passwordHash]);
    if (!inserted.rows.length) throw new AppError(409, 'This account already exists. Sign in instead.');
    await sql.query('UPDATE workspace_invitations SET consumed_at=now() WHERE id=$1', [row.id]);
    await audit(inserted.rows[0].id, 'accept', 'invitation', row.id, row.role, sql);
    return { accepted: true };
  });
}

// Older installations can still import v1 snapshots. Keep free text local on export.
const genericNames = /^(?:Copy of )?(?:sales(?: pipeline)?|new business|renewals)$/i;
const genericStages = new Set(['Lead in','Qualified','Proposal','Negotiation','Won','Lost','Upcoming','In discussion','Contract sent','Renewed','Churned']);
const stage = z.strictObject({
  name: label.max(60), probability: z.number().int().min(0).max(100), outcome: z.enum(['open','won','lost']),
  rottingDays: z.number().int().min(1).max(365).nullable(),
  requiredFields: z.array(z.enum(['amount','contact','company','expected_close_date'])).max(4),
});
const blueprint = z.strictObject({
  version: z.literal(1), name: label, currency: z.string().regex(/^[A-Z]{3}$/),
  stages: z.array(stage).min(1).max(30).refine(rows =>
    rows.some(s => s.outcome === 'open') && ['won','lost'].every(kind => rows.filter(s => s.outcome === kind).length <= 1)
    && new Set(rows.map(s => s.name.toLowerCase())).size === rows.length, 'Check stage names and outcomes.'),
});
const transfer = z.strictObject({ snapshot: blueprint, apply: z.boolean(), fingerprint: z.string().optional() });
type Pipeline = Awaited<ReturnType<typeof loadPipelines>>[number];
function snapshot(pipeline: Pipeline) {
  return blueprint.parse({ version: 1, name: pipeline.name, currency: pipeline.currency,
    stages: pipeline.stages.map(({ name, probability, outcome, rottingDays, requiredFields }) =>
      ({ name, probability, outcome, rottingDays, requiredFields: requiredFields ?? [] })) });
}

export function exportPipeline(actor: string, id: string) {
  return asAdmin(actor, async sql => {
    const [row] = await loadPipelines({ ids: [z.uuid().parse(id)] }, sql);
    if (!row) throw new AppError(404, 'Active pipeline not found.');
    await audit(actor, 'export', 'pipeline', id, 'Configuration only', sql);
    const safe = snapshot(row);
    if (!genericNames.test(safe.name)) safe.name = 'Sales pipeline';
    for (const [index, item] of safe.stages.entries()) {
      if (!genericStages.has(item.name)) item.name = 'Stage ' + (index + 1);
    }
    return safe;
  });
}

export async function transferPipeline(actor: string, data: unknown) {
  const { snapshot: input, apply, fingerprint } = transfer.parse(data);
  return asAdmin(actor, async sql => {
    if (apply) await sql.query('LOCK TABLE pipelines, pipeline_stages IN SHARE ROW EXCLUSIVE MODE');
    const digest = hash(JSON.stringify(input));
    const matches = (await sql.query<{ id: string; archived: boolean }>(
      'SELECT id, archived_at IS NOT NULL AS archived FROM pipelines WHERE lower(trim(name))=lower($1)', [input.name])).rows;
    if (matches.length === 1 && !matches[0].archived) {
      const [found] = await loadPipelines({ ids: [matches[0].id] }, sql);
      if (found && JSON.stringify(snapshot(found)) === JSON.stringify(input)) return { status: 'unchanged', name: input.name };
    }
    if (matches.length) throw new AppError(409, 'A different pipeline uses this name. Rename the incoming copy and review it again.');
    if (!apply) return { status: 'ready', fingerprint: digest, name: input.name, stages: input.stages.length };
    if (fingerprint !== digest) throw new AppError(409, 'Review the current configuration before applying it.');
    const { rows: [row] } = await sql.query<{ id: string }>(
      'INSERT INTO pipelines(name,currency,position) SELECT $1,$2,coalesce(max(position),-1)+1 FROM pipelines RETURNING id',
      [input.name, input.currency]);
    for (const [index, s] of input.stages.entries()) {
      await sql.query(`INSERT INTO pipeline_stages(pipeline_id,position,name,probability,outcome,rotting_days,required_fields)
        VALUES ($1,$2,$3,$4,$5,$6,$7)`, [row.id,index,s.name,s.probability,s.outcome,s.rottingDays,s.requiredFields]);
    }
    await audit(actor, 'apply', 'pipeline', row.id, 'Pipeline configuration v1 · ' + digest, sql);
    return { status: 'created', name: input.name };
  });
}

export const workspaceAdminEndpoints = [
  ...snapshotEndpoints(asAdmin),
  route('GET', /^settings\/workspaces$/, ({ user }) => asAdmin(user.id, async sql => ({
    preview: isDevPreviewMode(),
    links: (await sql.query('SELECT id,label,origin FROM workspace_links WHERE owner_id=$1 ORDER BY label', [user.id])).rows,
    invitations: (await sql.query(`SELECT id,email,role,expires_at AS "expiresAt" FROM workspace_invitations
      WHERE revoked_at IS NULL AND consumed_at IS NULL AND expires_at>now() ORDER BY expires_at`)).rows,
    pipelines: (await sql.query('SELECT id,name FROM pipelines WHERE archived_at IS NULL ORDER BY position')).rows,
  })), 'admin'),
  route('POST', /^settings\/workspaces\/links$/, async ({ user, request }) => {
    const item = await readBody(request, link);
    return asAdmin(user.id, async sql => {
      const { rows: [row] } = await sql.query('INSERT INTO workspace_links(owner_id,label,origin) VALUES ($1,$2,$3) ON CONFLICT DO NOTHING RETURNING id',
        [user.id, item.label, item.origin]);
      if (!row) throw new AppError(409, 'This workspace is already listed.');
      await audit(user.id, 'add', 'workspace_link', row.id, item.origin, sql);
      return row;
    });
  }, 'admin'),
  route('DELETE', /^settings\/workspaces\/links\/([a-f0-9-]+)$/, ({ user, params }) => asAdmin(user.id, async sql => {
    const id = z.uuid().parse(params[0]);
    const deleted = await sql.query('DELETE FROM workspace_links WHERE id=$1 AND owner_id=$2 RETURNING id', [id,user.id]);
    if (!deleted.rows.length) throw new AppError(404, 'Workspace link not found.');
    await audit(user.id, 'remove', 'workspace_link', id, 'Removed local link', sql);
    return { removed: true };
  }), 'admin'),
  route('POST', /^settings\/workspaces\/invitations$/, async ({ user, request }) => {
    if (isDevPreviewMode()) throw new AppError(409, 'Invitations require an installed workspace.');
    return issueInvite(user.id, await readBody(request, invite));
  }, 'admin'),
  route('DELETE', /^settings\/workspaces\/invitations\/([a-f0-9-]+)$/, ({ user, params }) => asAdmin(user.id, async sql => {
    const id = z.uuid().parse(params[0]);
    const removed = await sql.query('UPDATE workspace_invitations SET revoked_at=now() WHERE id=$1 AND consumed_at IS NULL AND revoked_at IS NULL RETURNING id', [id]);
    if (!removed.rows.length) throw new AppError(409, 'Invitation is no longer pending.');
    await audit(user.id, 'revoke', 'invitation', id, 'Revoked invitation', sql);
    return { revoked: true };
  }), 'admin'),
  route('GET', /^settings\/workspaces\/pipelines\/([a-f0-9-]+)$/, ({ user, params }) => exportPipeline(user.id, params[0]), 'admin'),
  route('POST', /^settings\/workspaces\/pipelines$/, async ({ user, request }) => transferPipeline(user.id, await readBody(request, transfer)), 'admin'),
];
