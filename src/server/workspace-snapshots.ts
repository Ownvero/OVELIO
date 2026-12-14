// F07 v2 carries structure and bundled catalogue references only. Do not expand
// this schema with arbitrary strings, source IDs or fields from saved documents.
import { createHash } from 'node:crypto';
import { z } from 'zod';
import { contactFieldTargets } from '@/contracts/sites';
import { flowTemplates } from '@/contracts/journeys';
import { assetTypes, type AssetType, type SnapshotCatalogue, type SnapshotPlan } from '@/contracts/workspace-snapshots';
import { findTemplate } from '@/templates/email';
import { AppError } from './config';
import type { Sql } from './db';
import { audit } from './events';
import { readBody } from './http';
import { route } from './routes/shared';
import { createForm } from './sites/forms';
import { createPage } from './sites/pages';
import { catalogTemplate } from './sites/templates';
import { createDesign } from './studio/designs';
import { applyBrand, getBrand } from './studio/brand';

type Admin = <T>(actor: string, run: (sql: Sql) => Promise<T>) => Promise<T>;
const digest = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const unavailable = () => new AppError(409, 'Use an active asset with a supported bundled template. Custom content cannot travel.');
const change = () => new AppError(409, 'A deployed asset changed or has dependencies. Review the local copies before continuing.');
const unique = (items: string[]) => new Set(items).size === items.length;
const controls = ['text', 'email', 'phone', 'number', 'textarea', 'select', 'radio', 'checkbox', 'checkboxes', 'date', 'url'] as const;
const target = z.enum([...contactFieldTargets, 'none']);
const field = z.strictObject({
  type: z.enum(controls), mapsTo: target, width: z.enum(['full', 'half']), step: z.number().int().min(0).max(9),
  required: z.boolean(), choices: z.number().int().min(0).max(100),
}).refine(f => ['select', 'radio', 'checkboxes'].includes(f.type) === (f.choices > 0));
const fields = z.array(field).min(1).max(60).refine(items =>
  items.some(f => f.type === 'email' && f.mapsTo === 'email') && unique(items.map(f => f.mapsTo).filter(k => k !== 'none')) &&
  items.every((f, i) => !i || items[i - 1].step <= f.step), 'Check field order and unique mappings, including one email address.');
const stage = z.strictObject({
  probability: z.number().int().min(0).max(100), outcome: z.enum(['open', 'won', 'lost']),
  days: z.number().int().min(1).max(365).nullable(),
  required: z.array(z.enum(['amount', 'contact', 'company', 'expected_close_date'])).max(4).refine(unique),
});
const currencies = new Set(Intl.supportedValuesOf('currency'));
const pipeline = z.strictObject({
  currency: z.string().refine(value => currencies.has(value)),
  stages: z.array(stage).min(1).max(30).refine(rows => rows.some(r => r.outcome === 'open') &&
    ['won', 'lost'].every(type => rows.filter(r => r.outcome === type).length <= 1)),
});
const widgets = ['kpis', 'tasks', 'pipeline', 'starred', 'leads', 'campaigns', 'email', 'website'] as const;
const keys = z.array(z.enum(widgets)).max(widgets.length).refine(unique);
const overview = z.strictObject({ order: keys, hidden: keys });
const pageKey = z.string().max(128).refine(k => k !== 'blank' && Boolean(catalogTemplate(k)), 'Select a bundled page template.');
const source = z.strictObject({
  pipeline: z.uuid().optional(), form: z.uuid().optional(), page: z.uuid().optional(), funnel: z.uuid().optional(),
  flow: z.uuid().optional(), email: z.uuid().optional(), overview: z.literal(true).optional(),
}).refine(v => Object.keys(v).length > 0, 'Select at least one asset.');
const format = z.strictObject({
  version: z.literal(2),
  assets: z.strictObject({
    pipeline: pipeline.optional(), form: fields.optional(), page: pageKey.optional(),
    funnel: z.array(pageKey).min(2).max(20).optional(),
    flow: z.string().max(128).refine(key => flowTemplates.some(t => t.key === key), 'Unknown workflow template.').optional(),
    email: z.string().max(128).refine(key => Boolean(findTemplate(key)), 'Unknown email template.').optional(),
    overview: overview.optional(),
  }),
});
type Assets = z.infer<typeof format>['assets'];
const deployment = z.strictObject({
  snapshot: format, select: z.array(z.enum(assetTypes)).min(1).max(assetTypes.length).refine(unique), apply: z.boolean(),
  fingerprint: z.string().max(128).optional(),
});
const rollbackInput = z.strictObject({ id: z.uuid() });

async function catalogue(sql: Sql, owner: string): Promise<SnapshotCatalogue> {
  const options: SnapshotCatalogue['options'] = { pipeline: [], form: [], page: [], funnel: [], email: [], flow: [], overview: [] };
  const local = await sql.query<{ kind: AssetType; id: string; name: string }>(`
    SELECT 'pipeline' kind,id,name FROM pipelines WHERE archived_at IS NULL
    UNION ALL SELECT 'form',id,name FROM forms WHERE status<>'archived'
    UNION ALL SELECT 'page',id,name FROM landing_pages WHERE status<>'archived' AND template_key IS NOT NULL AND template_key<>'blank'
    UNION ALL SELECT 'funnel',id,name FROM funnels WHERE status<>'archived'
    UNION ALL SELECT 'flow',id,name FROM journey_flows WHERE status<>'archived' AND template_key IS NOT NULL
    UNION ALL SELECT 'email',id,name FROM designs WHERE kind='email' AND status<>'archived' AND template_key IS NOT NULL
    ORDER BY name,id`);
  for (const { kind, id, name } of local.rows) options[kind].push({ id, name });
  const history = (await sql.query<SnapshotCatalogue['history'][number]>(
    `SELECT id,selection,applied_at AS applied,rolled_back_at AS "rolledBack"
     FROM workspace_snapshot_runs WHERE owner_id=$1 ORDER BY applied_at DESC LIMIT 50`, [owner])).rows;
  return { options, history };
}

async function currentLayout(sql: Sql, owner: string) {
  return (await sql.query<{ value: unknown }>("SELECT value FROM user_preferences WHERE user_id=$1 AND key='overview' FOR UPDATE", [owner])).rows[0] ?? null;
}

async function project(sql: Sql, owner: string, ids: z.infer<typeof source>) {
  const assets: Record<string, unknown> = {};
  if (ids.pipeline) {
    const base = (await sql.query("SELECT currency FROM pipelines WHERE id=$1 AND archived_at IS NULL", [ids.pipeline])).rows[0];
    if (!base) throw unavailable();
    const stages = (await sql.query(`SELECT probability,outcome,rotting_days AS days,required_fields AS required
      FROM pipeline_stages WHERE pipeline_id=$1 ORDER BY position`, [ids.pipeline])).rows;
    assets.pipeline = { currency: base.currency, stages };
  }
  if (ids.form) {
    const original = (await sql.query<{ fields: Record<string, unknown>[] }>("SELECT fields FROM forms WHERE id=$1 AND status<>'archived'", [ids.form])).rows[0];
    if (!original) throw unavailable();
    assets.form = original.fields.filter(f => f.type !== 'hidden').map(f => ({
      type: f.type, required: f.required === true, width: f.width ?? 'full', step: f.step ?? 0,
      mapsTo: target.safeParse(f.mapsTo).success ? f.mapsTo : 'none',
      choices: ['select', 'radio', 'checkboxes'].includes(String(f.type)) && Array.isArray(f.options) ? f.options.length : 0,
    }));
  }
  for (const kind of ['page', 'email', 'flow'] as const) {
    if (!ids[kind]) continue;
    const table = { page: 'landing_pages', email: 'designs', flow: 'journey_flows' }[kind];
    const asset = (await sql.query<{ template_key: string }>(
      `SELECT template_key FROM ${table} WHERE id=$1 AND status<>'archived' ${kind === 'email' ? "AND kind='email'" : ''}`, [ids[kind]])).rows[0];
    if (!asset?.template_key) throw unavailable();
    assets[kind] = asset.template_key;
  }
  if (ids.funnel) {
    const steps = (await sql.query<{ template_key: string; blocked: boolean }>(`
      SELECT p.template_key,p.status='archived' OR jsonb_array_length(s.routes)>0 AS blocked
      FROM funnel_steps s JOIN landing_pages p ON p.id=s.page_id JOIN funnels f ON f.id=s.funnel_id
      WHERE f.id=$1 AND f.status<>'archived' ORDER BY s.position`, [ids.funnel])).rows;
    if (!steps.length || steps.some(s => s.blocked)) throw new AppError(409, 'Choose a linear funnel without archived pages or conditional branches.');
    assets.funnel = steps.map(s => s.template_key);
  }
  if (ids.overview) assets.overview = (await currentLayout(sql, owner))?.value ?? { order: [...widgets], hidden: [] };
  const result = format.parse({ version: 2, assets });
  await audit(owner, 'snapshot.export', 'snapshot', digest(result), Object.keys(result.assets).join(', '), sql);
  return result;
}

// Each receipt pins the exact local rows and their dependency sets. Only hashes,
// public configuration categories and destination IDs are stored in the manifest.
const tables = { pipeline: 'pipelines', form: 'forms', page: 'landing_pages', funnel: 'funnels', email: 'designs', flow: 'journey_flows', design: 'designs' } as const;
type LocalKind = keyof typeof tables;
type Item = { kind: LocalKind | 'overview'; id: string; hash: string };
type Run = { id: string; manifest: Item[]; previous_layout: { value: unknown } | null };
async function signature(sql: Sql, kind: Item['kind'], id: string) {
  if (kind === 'overview') return digest(await currentLayout(sql, id));
  const row = (await sql.query(`SELECT * FROM ${tables[kind]} WHERE id=$1 FOR UPDATE`, [id])).rows[0];
  if (!row) throw change();
  const related: Record<LocalKind, string> = {
    pipeline: `SELECT * FROM pipeline_stages WHERE pipeline_id=$1 ORDER BY position FOR UPDATE`,
    form: "SELECT id FROM form_submissions WHERE form_id=$1 LIMIT 1",
    page: "SELECT id FROM page_variants WHERE page_id=$1 ORDER BY id",
    funnel: "SELECT * FROM funnel_steps WHERE funnel_id=$1 ORDER BY position FOR UPDATE",
    flow: "SELECT version FROM journey_flow_versions WHERE flow_id=$1 ORDER BY version",
    email: "SELECT version FROM design_versions WHERE design_id=$1 ORDER BY version",
    design: "SELECT version FROM design_versions WHERE design_id=$1 ORDER BY version",
  };
  const dependencies = (await sql.query(related[kind], [id])).rows;
  return digest([row, dependencies]);
}

async function verify(sql: Sql, run: Run, owner: string) {
  const ids = run.manifest.filter(m => m.kind !== 'overview').map(m => m.id);
  for (const item of run.manifest) {
    if (item.kind === 'overview' && item.id !== owner) throw change();
    if (await signature(sql, item.kind, item.id) !== item.hash) throw change();
  }
  // Relationships can be created without modifying the referenced object.
  const used = await sql.query(`
    SELECT 1 FROM deals WHERE pipeline_id=ANY($1::uuid[])
    UNION ALL SELECT 1 FROM funnel_steps WHERE page_id=ANY($1::uuid[]) AND NOT (funnel_id=ANY($1::uuid[]))
    UNION ALL SELECT 1 FROM site_domains WHERE home_page_id=ANY($1::uuid[])
    UNION ALL SELECT 1 FROM page_redirects WHERE page_id=ANY($1::uuid[])
    UNION ALL SELECT 1 FROM page_publications WHERE page_id=ANY($1::uuid[])
    UNION ALL SELECT 1 FROM form_submissions WHERE page_id=ANY($1::uuid[]) OR funnel_id=ANY($1::uuid[])
    UNION ALL SELECT 1 FROM newsletter_drafts WHERE design_id=ANY($1::uuid[]) OR design_b_id=ANY($1::uuid[])
    UNION ALL SELECT 1 FROM messages WHERE design_id=ANY($1::uuid[])
    UNION ALL SELECT 1 FROM forms WHERE settings->>'thankYouPageId'=ANY($1::uuid[]::text[])
      OR settings->>'confirmationDesignId'=ANY($1::uuid[]::text[])
    UNION ALL SELECT 1 FROM designs d WHERE NOT (d.id=ANY($1::uuid[]))
      AND EXISTS (SELECT 1 FROM unnest($2::uuid[]) AS linked(value) WHERE position(linked.value::text in d.html)>0)
    UNION ALL SELECT 1 FROM journey_flows j WHERE NOT (j.id=ANY($1::uuid[]))
      AND EXISTS (SELECT 1 FROM unnest($1::uuid[]) AS linked(value) WHERE position(linked.value::text in j.graph::text)>0 OR position(linked.value::text in j.triggers::text)>0)
    UNION ALL SELECT 1 FROM studio_design_links WHERE design_id=ANY($1::uuid[])
    UNION ALL SELECT 1 FROM campaign_assets WHERE asset_id::text=ANY($1::uuid[]::text[])
    LIMIT 1`, [ids, run.manifest.filter(m => m.kind === 'form').map(m => m.id)]);
  if (used.rowCount) throw change();
}

async function setLayout(sql: Sql, owner: string, value: unknown) {
  await sql.query(`INSERT INTO user_preferences(user_id,key,value) VALUES ($1,'overview',$2)
    ON CONFLICT (user_id,key) DO UPDATE SET value=EXCLUDED.value,updated_at=now()`, [owner, JSON.stringify(value)]);
}

async function install(sql: Sql, owner: string, id: string, assets: Assets) {
  const name = 'Snapshot ' + id.slice(0, 8);
  const created: Omit<Item, 'hash'>[] = [];
  const actor = { id: owner };
  if (assets.pipeline) {
    const pipe = (await sql.query<{ id: string }>(`INSERT INTO pipelines(name,currency,position)
      SELECT $1,$2,coalesce(max(position),-1)+1 FROM pipelines RETURNING id`, [name + ' sales', assets.pipeline.currency])).rows[0];
    for (const [index, entry] of assets.pipeline.stages.entries()) {
      await sql.query(`INSERT INTO pipeline_stages(pipeline_id,name,position,probability,outcome,rotting_days,required_fields)
        VALUES($1,$2,$3,$4,$5,$6,$7)`, [pipe.id, 'Stage ' + (index + 1), index, entry.probability, entry.outcome, entry.days, entry.required]);
    }
    created.push({ kind: 'pipeline', id: pipe.id });
  }
  let formId: string | null = null;
  if (assets.form) {
    const steps = Array.from({ length: 1 + Math.max(...assets.form.map(f => f.step)) }, (_, i) => ({ title: 'Step ' + (i + 1) }));
    const draft = await createForm({
      name: name + ' form', status: 'draft', settings: { steps },
      fields: assets.form.map((f, i) => ({
        key: 'field_' + (i + 1), label: f.mapsTo === 'none' ? 'Field ' + (i + 1) : f.mapsTo,
        type: f.type, required: f.required, width: f.width, step: f.step, mapsTo: f.mapsTo,
        options: f.choices ? Array.from({ length: f.choices }, (_, j) => 'Option ' + (j + 1)) : undefined,
      }))
    }, actor, sql);
    formId = draft.id;
    created.push({ kind: 'form', id: formId });
  }
  async function page(templateKey: string, suffix: string) {
    const draft = await createPage({ name: name + suffix, templateKey, createForm: false, formId }, actor, sql);
    const design = (await sql.query<{ design_id: string }>('SELECT design_id FROM landing_pages WHERE id=$1', [draft.id])).rows[0];
    created.push({ kind: 'page', id: draft.id }, { kind: 'design', id: design.design_id });
    return draft.id;
  }
  if (assets.page) await page(assets.page, ' page');
  if (assets.funnel) {
    const funnel = (await sql.query<{ id: string }>('INSERT INTO funnels(name,created_by) VALUES ($1,$2) RETURNING id', [name + ' funnel', owner])).rows[0];
    for (const [position, key] of assets.funnel.entries()) {
      const pageId = await page(key, ' step ' + (position + 1));
      await sql.query('INSERT INTO funnel_steps(funnel_id,position,name,page_id) VALUES ($1,$2,$3,$4)',
        [funnel.id, position, 'Step ' + (position + 1), pageId]);
    }
    created.push({ kind: 'funnel', id: funnel.id });
  }
  if (assets.email) {
    const template = findTemplate(assets.email)!;
    const brand = await getBrand(sql);
    const email = await createDesign({
      kind: 'email', name: name + ' email', subject: applyBrand(template.subject, brand), preheader: applyBrand(template.preheader, brand),
      source: applyBrand(template.mjml, brand), templateKey: template.key, category: template.category, userId: owner,
    }, sql);
    if (email.errors.length) throw new AppError(409, 'The selected email could not be compiled. Check the destination brand.');
    created.push({ kind: 'email', id: email.id });
  }
  if (assets.flow) {
    const template = flowTemplates.find(t => t.key === assets.flow)!;
    const draft = (await sql.query<{ id: string }>(`INSERT INTO journey_flows (name,description,triggers,reentry,graph,owner_id,template_key,created_by)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$6) RETURNING id`,
      [name + ' workflow', template.description, JSON.stringify(template.triggers), template.reentry ?? 'once', JSON.stringify(template.graph), owner, template.key])).rows[0];
    created.push({ kind: 'flow', id: draft.id });
  }
  if (assets.overview) {
    await setLayout(sql, owner, assets.overview);
    created.push({ kind: 'overview', id: owner });
  }
  const manifest: Item[] = [];
  for (const item of created) manifest.push({ ...item, hash: await signature(sql, item.kind, item.id) });
  await sql.query('UPDATE workspace_snapshot_runs SET manifest=$2 WHERE id=$1', [id, JSON.stringify(manifest)]);
  await audit(owner, 'snapshot.apply', 'snapshot', id, `Installed ${manifest.length} configuration records`, sql);
}

function describe(assets: Assets) {
  const summary: string[] = [];
  if (assets.pipeline) summary.push(`New ${assets.pipeline.currency} pipeline with ${assets.pipeline.stages.length} numbered stages`);
  if (assets.form) summary.push(`Draft form with ${assets.form.length} ${assets.form.length === 1 ? 'field' : 'fields'}. Review generated labels and choices before publishing.`);
  if (assets.page) summary.push('Draft page from ' + assets.page);
  if (assets.funnel) summary.push('Draft funnel in step order · ' + assets.funnel.join(' → '));
  const pages = [...(assets.funnel ?? []), ...(assets.page ? [assets.page] : [])];
  if (pages.some(key => catalogTemplate(key)?.hasForm)) summary.push(assets.form ? 'Form slots use the new local form.' : 'Form slots stay empty. Bind a form in the editor.');
  if (assets.email) summary.push('Draft email using the local brand · ' + assets.email);
  if (assets.flow) summary.push('Draft workflow · ' + assets.flow);
  if (assets.overview) summary.push('Replace your personal Overview layout. Reload Overview to see it.');
  return summary;
}

async function deploy(sql: Sql, owner: string, input: z.infer<typeof deployment>): Promise<SnapshotPlan> {
  const selection = assetTypes.filter(k => input.select.includes(k));
  if (selection.some(k => !input.snapshot.assets[k])) throw new AppError(400, 'Select only assets included in the snapshot.');
  const assets: Assets = Object.fromEntries(selection.map(k => [k, input.snapshot.assets[k]]));
  const summary = describe(assets);
  const key = digest({ version: 2, assets });
  await sql.query('SELECT pg_advisory_xact_lock(64337007)');
  const prior = (await sql.query<Run>(`SELECT id,manifest,previous_layout FROM workspace_snapshot_runs
    WHERE owner_id=$1 AND digest=$2 AND rolled_back_at IS NULL FOR UPDATE`, [owner, key])).rows[0];
  if (prior) {
    await verify(sql, prior, owner);
    return { status: 'unchanged', selection, summary, id: prior.id };
  }
  if (assets.overview && input.apply) await sql.query('LOCK TABLE user_preferences IN SHARE ROW EXCLUSIVE MODE');
  const previous = assets.overview ? await currentLayout(sql, owner) : null;
  const last = (await sql.query<{ id: string }>(`SELECT id FROM workspace_snapshot_runs WHERE owner_id=$1 AND digest=$2
    ORDER BY applied_at DESC LIMIT 1`, [owner, key])).rows[0]?.id;
  const fingerprint = digest({ owner, key, previous, last });
  if (!input.apply) return { status: 'ready', selection, summary, fingerprint };
  if (input.fingerprint !== fingerprint) throw new AppError(409, 'Review the selected snapshot and current layout again.');
  const id = (await sql.query<{ id: string }>(`INSERT INTO workspace_snapshot_runs(owner_id,digest,selection,previous_layout)
    VALUES($1,$2,$3,$4) RETURNING id`, [owner, key, selection, previous ? JSON.stringify(previous) : null])).rows[0].id;
  await install(sql, owner, id, assets);
  return { status: 'created', selection, summary, id };
}

async function rollback(sql: Sql, owner: string, id: string) {
  await sql.query('SELECT pg_advisory_xact_lock(64337007)');
  const run = (await sql.query<Run>(
    'SELECT id,manifest,previous_layout FROM workspace_snapshot_runs WHERE id=$1 AND owner_id=$2 AND rolled_back_at IS NULL FOR UPDATE',
    [id, owner])).rows[0];
  if (!run) throw new AppError(404, 'Active deployment not found.');
  await verify(sql, run, owner);
  for (const item of run.manifest) {
    if (item.kind === 'overview') {
      if (run.previous_layout) await setLayout(sql, owner, run.previous_layout.value);
      else await sql.query("DELETE FROM user_preferences WHERE user_id=$1 AND key='overview'", [owner]);
    } else {
      const archive = item.kind === 'pipeline' ? 'archived_at=now()' : item.kind === 'flow' ? "status='archived',archived_at=now()" : "status='archived'";
      await sql.query(`UPDATE ${tables[item.kind]} SET ${archive},updated_at=now() WHERE id=$1`, [item.id]);
    }
  }
  await sql.query('UPDATE workspace_snapshot_runs SET rolled_back_at=now() WHERE id=$1', [id]);
  await audit(owner, 'snapshot.rollback', 'snapshot', id, 'Archived unchanged copies and restored any replaced layout', sql);
  return { rolledBack: true };
}

export const snapshotEndpoints = (asAdmin: Admin) => [
  route('GET', /^settings\/workspaces\/snapshots$/, ({ user }) => asAdmin(user.id, sql => catalogue(sql, user.id)), 'admin'),
  route('POST', /^settings\/workspaces\/snapshots\/export$/, async ({ user, request }) => {
    const input = await readBody(request, source, 2048);
    return asAdmin(user.id, sql => project(sql, user.id, input));
  }, 'admin'),
  route('POST', /^settings\/workspaces\/snapshots\/deploy$/, async ({ user, request }) => {
    const input = await readBody(request, deployment, 64 * 1024);
    return asAdmin(user.id, sql => deploy(sql, user.id, input));
  }, 'admin'),
  route('POST', /^settings\/workspaces\/snapshots\/rollback$/, async ({ user, request }) => {
    const { id } = await readBody(request, rollbackInput, 256);
    return asAdmin(user.id, sql => rollback(sql, user.id, id));
  }, 'admin'),
];
