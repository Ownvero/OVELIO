// Domain links are page references, never URLs supplied by the editor. Resolve them
// against the current publication state on each view, including every A/B variant.
import { z } from 'zod';
import type { User } from '@/contracts';
import type { NavigationEditor, SiteLink, SiteNavigation } from '@/contracts/sites';
import { AppError } from '../config';
import { db, transaction } from '../db';
import { audit } from '../events';
import { domainsById, pageUrl, type DomainRow, type PageRow } from './data';
import { escapeHtml } from './render';

const configSchema = z.strictObject({
  enabled: z.boolean(),
  title: z.string().trim().max(80),
  footer: z.string().trim().max(240),
  accent: z.string().regex(/^#[0-9a-f]{6}$/i, 'Choose a six-digit colour.'),
  font: z.enum(['inherit', 'sans', 'serif']),
  links: z.array(z.strictObject({
    pageId: z.uuid(), label: z.string().trim().min(1).max(80), parentId: z.uuid().nullable(),
  })).max(60),
});
export const navigationInput = configSchema.extend({ domainId: z.uuid().nullable(), version: z.number().int().min(0) });
const empty: SiteNavigation = { enabled: false, title: '', footer: '', font: 'inherit', accent: '#176347', links: [] };

type LinkPage = Pick<PageRow, 'id' | 'domain_id' | 'slug' | 'name' | 'status'>;
type Stored = Pick<NavigationEditor, 'version' | 'config' | 'previous'>;

export async function navigationEditor(domainId: string | null): Promise<NavigationEditor> {
  const domain = domainId ? (await domainsById([domainId])).get(domainId) : null;
  if (domainId && !domain) throw new AppError(404, 'That publishing domain was removed.');
  const [stored, pages] = await Promise.all([
    db.query<Stored>('SELECT version, config, previous FROM site_navigation WHERE scope=$1', [domainId ?? 'workspace']),
    db.query<LinkPage>(`SELECT id, domain_id, slug, name, status FROM landing_pages
      WHERE domain_id IS NOT DISTINCT FROM $1::uuid AND status <> 'archived' ORDER BY lower(name), id`, [domainId]),
  ]);
  return {
    domainId, ...(stored.rows[0] ?? { version: 0, config: empty, previous: null }),
    pages: pages.rows.map(p => ({ id: p.id, name: p.name, status: p.status, url: pageUrl(p, domain) })),
  };
}

export async function saveNavigation(input: z.infer<typeof navigationInput>, user: User) {
  if (user.role === 'analyst' || user.disabled) throw new AppError(403, 'You need publishing access to change website navigation.');
  const { domainId, version, ...config } = navigationInput.parse(input);
  const ids = config.links.map(link => link.pageId);
  if (!ids.length && config.enabled) throw new AppError(400, 'Add a page before enabling navigation.');
  if (new Set(ids).size !== ids.length) throw new AppError(400, 'Choose each page only once.');
  const roots = new Set(config.links.filter(link => !link.parentId).map(link => link.pageId));
  if (config.links.some(link => link.parentId && !roots.has(link.parentId))) {
    throw new AppError(400, 'A parent must be a top-level page in this menu.');
  }
  const scope = domainId ?? 'workspace';
  return transaction(async client => {
    const authorised = await client.query(`SELECT 1 FROM users WHERE id=$1 AND disabled_at IS NULL
      AND role IN ('admin','marketer') FOR SHARE`, [user.id]);
    if (!authorised.rows.length) throw new AppError(403, 'Your publishing access has changed.');
    if (domainId && !(await client.query('SELECT 1 FROM site_domains WHERE id=$1 FOR SHARE', [domainId])).rows.length) {
      throw new AppError(404, 'That publishing domain was removed.');
    }
    if (ids.length) {
      const valid = await client.query(`SELECT id FROM landing_pages WHERE id=ANY($1::uuid[])
        AND domain_id IS NOT DISTINCT FROM $2::uuid AND status <> 'archived' FOR SHARE`, [ids, domainId]);
      if (valid.rows.length !== ids.length) throw new AppError(409, 'Remove missing pages and choose pages on this domain only.');
    }
    const written = version === 0
      ? await client.query<{ version: number }>(`INSERT INTO site_navigation (scope, domain_id, config, updated_by)
        VALUES ($1,$2,$3,$4) ON CONFLICT (scope) DO NOTHING RETURNING version`, [scope, domainId, config, user.id])
      : await client.query<{ version: number }>(`UPDATE site_navigation SET previous=config, config=$3, version=version+1, updated_by=$4, updated_at=now()
        WHERE scope=$1 AND version=$2 RETURNING version`, [scope, version, config, user.id]);
    if (!written.rows.length) throw new AppError(409, 'Navigation changed elsewhere. Reload before publishing your changes.');
    await audit(user.id, 'publish', 'site_navigation', scope, `Version ${version + 1} · ${ids.length} links · ${config.enabled ? 'on' : 'off'}`, client);
    return { version: written.rows[0].version };
  });
}

const fonts = { inherit: '', sans: 'system-ui, sans-serif', serif: 'Georgia, serif' };
function styles(config: SiteNavigation) {
  const font = fonts[config.font];
  return `
:root{--ov-site-accent:${config.accent}}
${font ? `body{font-family:${font}}` : ''}
.ov-site-menu,.ov-site-footer{box-sizing:border-box;color:#172333;background:white;padding:18px clamp(16px,5vw,72px);font:500 16px/1.5 ${font || fonts.sans};overflow-wrap:anywhere}
.ov-site-menu{display:flex;align-items:flex-start;flex-wrap:wrap;gap:16px 36px;border-top:4px solid var(--ov-site-accent);border-bottom:1px solid #dbe1e9}
.ov-site-menu strong{font-size:20px;margin-right:auto}
.ov-site-menu ul{display:flex;flex-wrap:wrap;gap:12px 24px;list-style:none;padding:0;margin:0}
.ov-site-menu ul ul{display:grid;margin:6px 0 0;padding-left:12px;border-left:2px solid var(--ov-site-accent);gap:2px;font-size:14px}
.ov-site-menu a{display:inline-block;padding-block:4px;color:inherit;text-decoration:none}
.ov-site-menu a:is([aria-current],:hover,:focus-visible){text-decoration:underline 3px var(--ov-site-accent);text-underline-offset:5px}
.ov-site-menu a:focus-visible{outline:2px solid currentColor;outline-offset:4px}
.ov-site-footer{border-top:1px solid #dbe1e9;font-size:14px}
@media(max-width:640px){.ov-site-menu nav,.ov-site-menu strong{width:100%}.ov-site-menu ul{gap:12px 18px}}`;
}

/** Only explicitly included pages share a header, so unrelated funnels on the
 * same domain retain their original design. Ignore moved or unpublished links. */
export async function siteFrame(page: Pick<PageRow, 'id' | 'domain_id'>, domain: DomainRow | null, preview = false) {
  const blank = { before: '', after: '', css: '' };
  if (page.domain_id !== (domain?.id ?? null)) return blank;
  const stored = await db.query<{ config: SiteNavigation }>('SELECT config FROM site_navigation WHERE scope=$1', [page.domain_id ?? 'workspace']);
  const config = stored.rows[0]?.config;
  if (!config?.enabled || !config.links.some(item => item.pageId === page.id)) return blank;
  const linked = await db.query<LinkPage>(`SELECT id, slug, domain_id FROM landing_pages WHERE id=ANY($1::uuid[])
    AND domain_id IS NOT DISTINCT FROM $2::uuid AND (status='published' OR id=$3::uuid)`,
    [config.links.map(item => item.pageId), page.domain_id, preview ? page.id : null]);
  const targets = new Map(linked.rows.map(row => [row.id, pageUrl(row, domain)]));
  if (!targets.has(page.id)) return blank;
  const links = config.links.filter(link => targets.has(link.pageId));
  const anchor = (link: SiteLink) => `<a href="${escapeHtml(targets.get(link.pageId)!)}"${link.pageId === page.id ? ' aria-current="page"' : ''}>${escapeHtml(link.label)}</a>`;
  const items = links.filter(link => !link.parentId).map(link => {
    const children = links.filter(child => child.parentId === link.pageId);
    const sub = children.length ? '<ul>' + children.map(child => '<li>' + anchor(child) + '</li>').join('') + '</ul>' : '';
    return '<li>' + anchor(link) + sub + '</li>';
  }).join('');
  if (!items) return blank;
  const brand = config.title ? '<strong>' + escapeHtml(config.title) + '</strong>' : '';
  return {
    before: `<header class="ov-site-menu">${brand}<nav aria-label="Site"><ul>${items}</ul></nav></header>`,
    after: config.footer ? `<footer class="ov-site-footer">${escapeHtml(config.footer)}</footer>` : '',
    css: styles(config),
  };
}
