// C13. Listmonk 6.2.0 cmd/archive.go:118–166 and internal/core/campaigns.go:72–85 authorise
// a direct URL from the archive flag alone. queries/campaigns.sql:99–108 also lists running and
// paused sends. cmd/public.go:148–192 supports a second web view for a subscriber UUID.
// Check the current engine state on every request, including issues scheduled before this release.
import { listmonk } from '../listmonk';
import { UpstreamError } from '../upstream';

type Engine = Pick<typeof listmonk, 'completedCampaigns' | 'archiveSubjects' | 'archiveCampaign' | 'publicArchiveEnabled' | 'newsletterWebView'>;
type Campaign = Awaited<ReturnType<Engine['archiveCampaign']>>;
type Issue = { uuid: string; slug: string; date: string };
type Lookup = { ids: Map<string, number>; latest: string[] };
type Refresh = { expires: number; pending: Promise<Lookup> };
const history = new WeakMap<Engine, Refresh>();
const recentPages = 4;
const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
const slug = /^[A-Za-z0-9_-]+$/;
const pageSize = 20;

function response(body: string | ReadableStream<Uint8Array>, status = 200) {
  return new Response(body, { status, headers: {
    'Content-Type': 'text/html; charset=utf-8',
    'Cache-Control': 'private, no-store',
    'Referrer-Policy': 'no-referrer',
    'X-Content-Type-Options': 'nosniff',
    'Content-Security-Policy': "sandbox allow-popups allow-popups-to-escape-sandbox allow-top-navigation-by-user-activation; script-src 'none'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'",
  } });
}

const missing = () => response('Not found', 404);
const escape = (text: string) => text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');

// internal/manager/manager.go:545–567 counts successful messenger pushes; pipe.go:189–235
// can finish with zero sends. Neither a scheduled time nor a finished status is a receipt.
function eligible(item: Campaign, personal: boolean): Issue | null {
  if (item.status !== 'finished' || !Number.isSafeInteger(item.sent) || !item.sent || item.sent < 1) return null;
  if (!item.uuid || !uuid.test(item.uuid)) return null;
  if (!personal && (item.archive !== true || item.type !== 'regular')) return null;
  const custom = item.archive_slug;
  return { uuid: item.uuid.toLowerCase(), slug: custom && slug.test(custom) && custom !== 'latest' && !uuid.test(custom) ? custom : item.uuid,
    date: item.send_at ?? item.created_at ?? '' };
}

// Listmonk 6.2.0 cmd/handlers.go:161–163,423–425 accepts a numeric id only. Its search
// covers names and subjects, not UUIDs or slugs (queries/campaigns.sql:73–76). For large
// installations, build a service-local lookup at most once a minute. Never cache access,
// subjects or content. Readers waiting too long get a retryable response, not a stale page.
async function oldIds(engine: Engine, pages: number) {
  let state = history.get(engine);
  if (!state || state.expires <= Date.now()) {
    const build = async () => {
      const ids = new Map<string, number>();
      const latest: string[] = [];
      for (let page = recentPages + 1; page <= pages; page++) {
        const data = await engine.completedCampaigns(page);
        if (!data.results?.length) break;
        for (const item of data.results) {
          if (item.uuid) ids.set(item.uuid.toLowerCase(), item.id);
          if (item.archive_slug && !uuid.test(item.archive_slug)) ids.set(item.archive_slug, item.id);
          if (latest.length < pageSize) {
            const candidate = eligible(item, false);
            if (candidate) latest.push(candidate.uuid);
          }
        }
      }
      return { ids, latest };
    };
    const entry: Refresh = { expires: Infinity, pending: build().finally(() => { entry.expires = Date.now() + 60_000; }) };
    history.set(engine, entry);
    state = entry;
  }
  let timeout: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([state.pending, new Promise<never>((_, reject) => {
      timeout = setTimeout(() => reject(new Error('Loading archive history')), 3000);
    })]);
  } finally { clearTimeout(timeout); }
}

async function resolveIssues(engine: Engine, ids: string[] | 'latest', personal = false) {
  const found = new Map<string, Issue>();
  const latest = ids === 'latest';
  const wanted = new Set(latest ? [] : ids);
  const searching = () => latest ? !found.size : wanted.size > 0;
  const take = (item: Campaign) => {
    const issue = eligible(item, personal);
    if (!issue) return;
    if ((latest && !found.size) || wanted.delete(issue.uuid)) found.set(issue.uuid, issue);
    if (!personal && wanted.delete(issue.slug)) found.set(issue.slug, issue);
  };
  let pages = 1;
  for (let page = 1; searching() && page <= Math.min(pages, recentPages); page++) {
    const data = await engine.completedCampaigns(page);
    for (const item of data.results ?? []) take(item);
    if (!data.results?.length) return found;
    pages = Math.ceil((data.total ?? 0) / (data.per_page || 50));
  }
  if (searching() && pages > recentPages) {
    const hints = await oldIds(engine, pages);
    // At most one public page (20 rows) or a single detail. Re-read the campaign by ID,
    // then re-check the live slug or UUID, archive flag, type, status and actual send count.
    for (const key of latest ? hints.latest : wanted) {
      const id = hints.ids.get(key);
      if (id === undefined) continue;
      const item = await engine.archiveCampaign(id);
      if (item.id === id && (!latest || item.uuid?.toLowerCase() === key)) take(item);
      if (!searching()) break;
    }
  }
  return found;
}

async function index(engine: Engine, page: number) {
  const data = await engine.archiveSubjects(page);
  const subjects = (data.results ?? []).slice(0, pageSize);
  if (page > 1 && !subjects.length) return missing();
  const current = await resolveIssues(engine, subjects.map(item => item.uuid.toLowerCase()));
  const selected = subjects.flatMap(item => {
    const issue = current.get(item.uuid.toLowerCase());
    return issue ? [{ ...issue, subject: item.subject }] : [];
  });
  const more = page * (data.per_page || pageSize) < (data.total ?? 0);
  const rows = selected.map(item => {
    const date = Number.isFinite(Date.parse(item.date)) ? new Date(item.date).toLocaleDateString('en-GB', { dateStyle: 'medium', timeZone: 'UTC' }) : '';
    return `<li><a href="/archive/${item.slug}">${escape(item.subject || 'Newsletter')}</a><time>${date}</time></li>`;
  });
  return response(`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
    <title>Newsletter archive</title><style>body{max-width:44rem;margin:4rem auto;padding:0 20px;color:#20382f;font:1rem/1.5 system-ui,sans-serif}
    h1{font-size:1.5rem;font-weight:600}ul{list-style:none;padding:0}li,nav{display:flex;flex-wrap:wrap;justify-content:space-between;gap:8px;padding:16px 0}
    li{border-bottom:1px solid #dde5df}a{color:#125744;text-underline-offset:3px;overflow-wrap:anywhere}time{color:#56665e;font-size:.875rem}</style>
    <link rel="stylesheet" href="/public/custom.css"></head><body><main><h1>Newsletter archive</h1>
    ${rows.length ? `<ul>${rows.join('')}</ul>` : '<p>No published newsletters on this page.</p>'}
    <nav>${page > 1 ? `<a href="/archive?page=${page - 1}">Newer newsletters</a>` : ''}
    ${more ? `<a href="/archive?page=${page + 1}">Older newsletters</a>` : ''}</nav></main></body></html>`);
}

async function article(engine: Engine, issue: Issue, subscriber?: string) {
  // Never forward the caller's path, headers, cookies or query, or follow redirects.
  const result = await engine.newsletterWebView(issue.uuid, subscriber);
  if (result.status !== 200 || !result.headers.get('content-type')?.toLowerCase().startsWith('text/html') || !result.body) return missing();
  return response(result.body);
}

export async function newsletterView(request: Request, engine: Engine = listmonk) {
  if (engine === listmonk && !process.env.LISTMONK_URL) return missing();
  const { pathname, searchParams } = new URL(request.url);
  const archive = /^\/archive(?:\/([A-Za-z0-9_-]+))?$/.exec(pathname);
  const personal = /^\/campaign\/([^/]+)\/([^/]+)$/.exec(pathname);
  if (!archive && (!personal || !uuid.test(personal[1]) || !uuid.test(personal[2]))) return missing();
  try {
    if (archive && !(await engine.publicArchiveEnabled())) return missing();
    if (pathname === '/archive/latest') {
      const issue = (await resolveIssues(engine, 'latest')).values().next().value;
      return issue ? await article(engine, issue) : missing();
    }
    if (pathname === '/archive') {
      const page = Number(searchParams.get('page') ?? '1');
      if (!Number.isSafeInteger(page) || page < 1 || page > 1_000_000) return missing();
      return await index(engine, page);
    }
    const id = archive?.[1] ?? personal![1];
    const key = uuid.test(id) ? id.toLowerCase() : id;
    const issue = (await resolveIssues(engine, [key], !!personal)).get(key);
    return issue ? await article(engine, issue, personal?.[2]) : missing();
  } catch (error) {
    if (error instanceof UpstreamError && error.status === 404) return missing();
    return response('Newsletter unavailable', 503);
  }
}
