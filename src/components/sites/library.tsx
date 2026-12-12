'use client';

import { Button } from '@astryxdesign/core/Button';
import { IconButton } from '@astryxdesign/core/IconButton';
import { Pagination } from '@astryxdesign/core/Pagination';
import { Selector } from '@astryxdesign/core/Selector';
import { TextInput } from '@astryxdesign/core/TextInput';
import { LayoutGrid, List, Search } from 'lucide-react';
import { useSearchParams } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import type { Page } from '@/contracts';
import { number, useResource } from '../client';
import { Empty, Panel } from '../ui';

const limits = [12, 24, 48];
const draft = { value: 'draft', label: 'Drafts' };
const published = { value: 'published', label: 'Published' };
const archived = { value: 'archived', label: 'Archived' };
const statuses = {
  pages: [{ value: 'all', label: 'All pages' }, draft, published, { value: 'changes', label: 'Unpublished edits' }, archived],
  forms: [{ value: 'all', label: 'All forms' }, draft, published, archived],
  funnels: [{ value: 'all', label: 'All funnels' }, draft, { value: 'active', label: 'Active' }],
};
const common = [{ value: 'updated', label: 'Last updated' }, { value: 'name', label: 'Name A–Z' }];
const orders = {
  pages: [...common, { value: 'views', label: 'Most views' }, { value: 'conversions', label: 'Most conversions' }, { value: 'rate', label: 'Conversion rate' }],
  forms: [...common, { value: 'latest', label: 'Last submission' }, { value: 'submissions', label: 'Most submissions' }],
  funnels: [...common, { value: 'visitors', label: 'Most visitors' }, { value: 'completions', label: 'Most completions' }, { value: 'rate', label: 'Completion rate' }],
};

/** Keep bookmarkable views without a route request or a history entry per keystroke. */
export function replaceQuery(values: Record<string, string>) {
  const url = new URL(window.location.href);
  for (const [key, value] of Object.entries(values)) {
    if (value) url.searchParams.set(key, value);
    else url.searchParams.delete(key);
  }
  window.history.replaceState(null, '', url);
}

export function useLibrary(kind: keyof typeof statuses) {
  const params = useSearchParams();
  const tools = useRef<HTMLDivElement>(null);
  const [query, setQuery] = useState(params.get('q') ?? '');
  const [settled, setSettled] = useState(query.trim());
  const pending = kind !== 'funnels' && query.trim() !== settled;
  useEffect(() => {
    if (!pending) return;
    const timer = window.setTimeout(() => setSettled(query.trim()), 200);
    return () => window.clearTimeout(timer);
  }, [query, pending]);
  const requested = Number(params.get('page'));
  const page = Number.isInteger(requested) && requested > 0 && requested <= 2147483647 ? requested : 1;
  const defaultLimit = kind === 'pages' ? 12 : 24;
  const limit = limits.find(size => size === Number(params.get('limit'))) ?? defaultLimit;
  const status = statuses[kind].find(item => item.value === params.get('status'))?.value ?? 'all';
  const sort = orders[kind].find(item => item.value === params.get('sort'))?.value ?? 'updated';
  const compact = kind === 'pages' && params.get('view') === 'list';
  const search = query.trim().toLowerCase();
  const filtered = Boolean(search) || status !== 'all';
  function clear() {
    setQuery('');
    replaceQuery({ q: '', status: '', page: '' });
  }
  // Funnels are returned as a complete collection. Page and form libraries use database ordering.
  function select<T extends { name: string; updatedAt: string; status: string }>(
    items: T[] | undefined, details: (item: T) => string, score: (item: T) => number,
  ) {
    return (items ?? []).filter(item => (status === 'all' || item.status === status)
      && (!search || (item.name + ' ' + details(item)).toLowerCase().includes(search)))
      .sort((a, b) => {
        if (sort === 'name') return a.name.localeCompare(b.name, 'en-GB', { numeric: true, sensitivity: 'base' });
        const difference = sort === 'updated' ? 0 : score(b) - score(a);
        return difference || b.updatedAt.localeCompare(a.updatedAt);
      });
  }
  const apiQuery = new URLSearchParams({ page: String(page), limit: String(limit), sort, status });
  if (settled) apiQuery.set('q', settled);
  return { kind, query, setQuery, status, sort, compact, filtered, clear, select, page, limit, defaultLimit, tools, pending, apiQuery };
}
type Library = ReturnType<typeof useLibrary>;

export function useLibraryResults<T>(library: Library) {
  const { pending, kind, apiQuery, page } = library;
  const result = useResource<Page<T>>(pending ? null : '/sites/' + kind + '?' + apiQuery);
  const resolved = result.data?.page;
  useEffect(() => {
    // A stale bookmark, archive or deletion may leave the user beyond the last available page.
    if (resolved !== undefined && resolved !== page) replaceQuery({ page: resolved === 1 ? '' : String(resolved) });
  }, [resolved, page]);
  return { ...result, loading: pending || result.loading };
}

export function LibraryPager({ library, total }: { library: Library; total?: number }) {
  const { kind, page, limit, defaultLimit, tools } = library;
  if (!total || (total <= limits[0] && limit === defaultLimit)) return null;
  const navigate = (patch: Record<string, string>) => {
    replaceQuery(patch);
    tools.current?.focus({ preventScroll: true });
    tools.current?.scrollIntoView({ block: 'start' });
  };
  return <div className="ov-sites-pager">
    <Selector label="Results per page" isLabelHidden value={String(limit)} width={148}
      options={limits.map(size => ({ value: String(size), label: size + ' per page' }))}
      onChange={value => navigate({ limit: Number(value) === defaultLimit ? '' : value ?? '', page: '' })} />
    {total > limit ? <Pagination label={kind === 'pages' ? 'Landing page results' : 'Form results'} page={Math.min(page, Math.ceil(total / limit))} totalItems={total} pageSize={limit}
      variant="input" size="sm" onChange={next => navigate({ page: next === 1 ? '' : String(next) })} /> : null}
  </div>;
}

export function LibraryTools({ library, count }: { library: Library; count?: number }) {
  const { kind, query, setQuery, status, sort, compact, filtered, clear, page, limit, tools } = library;
  const first = (Math.min(page, Math.ceil((count || 1) / limit)) - 1) * limit + 1;
  const last = Math.min(first + limit - 1, count ?? 0);
  const range = first === last ? number(first) : number(first) + '–' + number(last);
  return <div className="ov-sites-tools" ref={tools} tabIndex={-1} role="search" aria-label={'Filter ' + kind}>
    <div className="ov-sites-filters">
      <TextInput label={'Search ' + kind} isLabelHidden placeholder={kind === 'pages' ? 'Search by name or address' : 'Search ' + kind}
        startIcon={<Search size={16} aria-hidden="true" />} value={query} width="100%" hasClear
        onChange={value => { setQuery(value); replaceQuery({ q: value, page: '' }); }} />
      <Selector label="Status" isLabelHidden width="100%" value={status} options={statuses[kind]}
        onChange={value => replaceQuery({ status: value && value !== 'all' ? value : '', page: '' })} />
      <Selector label="Sort by" isLabelHidden width="100%" value={sort} options={orders[kind]}
        onChange={value => replaceQuery({ sort: value && value !== 'updated' ? value : '', page: '' })} />
    </div>
    <div className="ov-sites-meta">
      {filtered && count ? <Button variant="ghost" size="sm" label="Clear filters" onClick={clear} /> : null}
      <span role="status">{count === undefined ? null : <>
        {kind !== 'funnels' && count > limit ? range + ' of ' : ''}
        {number(count)} {count === 1 ? kind.slice(0, -1) : kind}{kind !== 'forms' ? ' · Last 30 days' : ''}</>}</span>
      {kind === 'pages' ? <IconButton variant="secondary" label={compact ? 'Grid view' : 'List view'}
        icon={compact ? <LayoutGrid size={16} /> : <List size={16} />} onClick={() => replaceQuery({ view: compact ? '' : 'list' })} /> : null}
    </div>
  </div>;
}

export function NoMatches({ library }: { library: Library }) {
  return <Panel><Empty title={'No ' + library.kind + ' match your filters'} description="Try another search or clear the filters."
    action={<Button label="Clear filters" onClick={library.clear} />} /></Panel>;
}

export function LibraryStatus({ status, changed }: { status: string; changed?: boolean }) {
  return <span className="ov-sites-status" data-state={changed ? 'changes' : status}>
    {changed ? 'Unpublished changes' : status[0].toUpperCase() + status.slice(1)}
  </span>;
}
