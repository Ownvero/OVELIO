'use client';

// Marketing › Templates: the template gallery, My designs and Saved blocks. Templates filter by industry, use case,
// layout and search (name, description, tags), and can be starred as favourites on this device. "Create newsletter"
// opens a new campaign draft from the template; "Edit design" creates a design and opens the studio.
// Global Create → Email lands here with ?create=email.
import { Archive, Copy, Eye, FilePlus2, Mail, PenLine, Search, Send } from 'lucide-react';
import dynamic from 'next/dynamic';
import NextLink from '@/components/intent-link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useMemo, useState } from 'react';
import { Banner } from '@astryxdesign/core/Banner';
import { Button } from '@astryxdesign/core/Button';
import { IconButton } from '@astryxdesign/core/IconButton';
import { Selector } from '@astryxdesign/core/Selector';
import { TextInput } from '@astryxdesign/core/TextInput';
import type { DesignSummary, EmailCatalogue } from '@/contracts/studio';
import { useUser } from '../shell';
import { api, date, useAction, useResource } from '../client';
import { Favourite, FavouriteFilter, TemplatePreview, Thumb, useFavourites, usePreviewQueue } from './template-browser';
import { filterTemplates, type TemplateFilters } from './template-filters';
import { AsyncState, ConfirmDialog, Empty, Feedback, PageHeader, Tabs } from '../ui';
import '@/styles/studio.css';
import '@/styles/templates.css';

const StarterKits = dynamic(() => import('./starter-kits').then(module => module.StarterKits), {
  loading: () => <AsyncState loading />,
});

const tabs = ['Templates', 'Campaign kits', 'My designs', 'Saved blocks'] as const;
type Tab = typeof tabs[number];
const PAGE = 36;
/** "hero-split" → "Hero split" for the layout filter. */
const layoutLabel = (value: string) => (value.charAt(0).toUpperCase() + value.slice(1)).replace(/[-:]/g, ' ');

const tabIds = { Templates: '', 'Campaign kits': 'kits', 'My designs': 'designs', 'Saved blocks': 'blocks' };
const defaults: TemplateFilters = { industry: 'all', useCase: 'all', layout: 'all', query: '', favouritesOnly: false, marketingOnly: false };

// Preserve deep links and browser Back from the editor without reloading the route for each keystroke.
function updateLibraryURL(changes: Record<string, string>) {
  const url = new URL(window.location.href);
  for (const [key, value] of Object.entries(changes)) {
    if (value) url.searchParams.set(key, value);
    else url.searchParams.delete(key);
  }
  window.history.replaceState(null, '', url);
}

export function TemplateGallery() {
  const router = useRouter();
  const params = useSearchParams();
  const canEdit = useUser().role !== 'analyst';
  const tab = tabs.find(item => tabIds[item] === params.get('tab')) ?? 'Templates';
  const setTab = (next: Tab) => updateLibraryURL({ tab: tabIds[next], template: '' });
  const [filters, setFilters] = useState<TemplateFilters>(() => ({
    industry: params.get('industry') || 'all', useCase: params.get('use') || 'all', layout: params.get('layout') || 'all',
    favouritesOnly: params.get('favourites') === '1', marketingOnly: params.get('newsletter') === '1', query: params.get('q') ?? '',
  }));
  const { industry, useCase, layout, favouritesOnly, query, marketingOnly } = filters;
  const sort = params.get('sort') === 'name' ? 'name' : 'catalogue';
  const [limit, setLimit] = useState(PAGE);
  const favourites = useFavourites();
  const queue = usePreviewQueue();
  const [designQuery, setDesignQuery] = useState('');
  const previewKey = params.get('template');
  function setPreviewKey(key: string) {
    updateLibraryURL({ template: key });
  }
  function patch(changes: Partial<TemplateFilters>) {
    const values = { ...filters, ...changes };
    setFilters(values);
    setLimit(PAGE);
    updateLibraryURL({
      industry: values.industry === 'all' ? '' : values.industry,
      use: values.useCase === 'all' ? '' : values.useCase,
      layout: values.layout === 'all' ? '' : values.layout,
      favourites: values.favouritesOnly ? '1' : '', newsletter: values.marketingOnly ? '1' : '', q: values.query,
    });
  }
  const creating = params.get('create') === 'email';
  const templates = useResource<EmailCatalogue>(tab === 'Templates' || tab === 'Campaign kits' ? '/studio/templates' : null);
  const designs = useResource<{ items: DesignSummary[] }>(tab === 'My designs' ? `/studio/designs?kind=email&q=${encodeURIComponent(designQuery)}` : null);
  const blocks = useResource<{ items: DesignSummary[] }>(tab === 'Saved blocks' ? '/studio/designs?kind=email_block' : null);
  const action = useAction();
  const [archiving, setArchiving] = useState<DesignSummary>();

  const industryLabel = (key?: string) => templates.data?.industries.find(item => item.key === key)?.label ?? '';
  const labelForUseCase = (key?: string) => templates.data?.useCases?.find(item => item.key === key)?.label ?? '';
  const layouts = [...new Set((templates.data?.items ?? []).map(item => item.layout).filter((item): item is string => Boolean(item)))].sort();
  const matching = useMemo(() => {
    const result = filterTemplates(templates.data?.items ?? [], filters, favourites.keys);
    if (sort === 'name') {
      const collator = new Intl.Collator('en-GB', { numeric: true });
      result.sort((a, b) => collator.compare(a.name, b.name));
    }
    return result;
  }, [templates.data, filters, favourites.keys, sort]);
  const shown = matching.slice(0, limit);
  const previewing = templates.data?.items.find(item => item.key === previewKey);
  const filtered = industry !== 'all' || useCase !== 'all' || layout !== 'all' || favouritesOnly || marketingOnly || Boolean(query.trim());

  function createNewsletter(key: string) {
    router.push(`/marketing/emails/new?template=${encodeURIComponent(key)}`);
  }
  function clearFilters() {
    patch(defaults);
  }

  function startFrom(key: string | null) {
    void action.run(async () => {
      const created = await api<{ id: string }>('/studio/designs', 'POST', key ? { templateKey: key } : { kind: 'email', name: 'Untitled email' });
      router.push(`/studio/email/${created.id}`);
    });
  }

  return <div className="ov-stack ov-library">
    <PageHeader title="Templates" description="Preview with your brand, then start a newsletter or save a design"
      actions={canEdit ? <Button variant="primary" icon={<FilePlus2 size={16} />} label="Blank email" isLoading={action.busy && !previewKey} onClick={() => startFrom(null)} /> : null} />
    {creating ? <Banner status="info" title="Create an email" description="Pick a template to start from. Everything is editable in the studio, and your brand kit is applied automatically." /> : null}
    <Feedback error={action.error} notice={action.notice} />
    <Tabs label="Template library view" items={tabs} value={tab} onChange={setTab} />

    {tab === 'Templates' ? <div className="ov-library-tools" role="group" aria-label="Filter templates">
      <div className="ov-library-filters">
        <TextInput label="Search templates" isLabelHidden type="search" placeholder="Search by name, subject or tag" value={query} onChange={value => patch({ query: value })} startIcon={<Search size={16} />} />
        <Selector label="Industry" isLabelHidden value={industry} onChange={value => patch({ industry: value ?? 'all' })}
          options={[{ value: 'all', label: 'All industries' }, ...(templates.data?.industries ?? []).map(item => ({ value: item.key, label: item.label }))]} />
        <Selector label="Use case" isLabelHidden value={useCase} onChange={value => patch({ useCase: value ?? 'all' })}
          options={[{ value: 'all', label: 'All use cases' }, ...(templates.data?.useCases ?? []).map(item => ({ value: item.key, label: item.label }))]} />
        <Selector label="Layout" isLabelHidden value={layout} onChange={value => patch({ layout: value ?? 'all' })}
          options={[{ value: 'all', label: 'All layouts' }, ...layouts.map(item => ({ value: item, label: layoutLabel(item) }))]} />
        <Selector label="Sort templates" isLabelHidden value={sort} onChange={value => { setLimit(PAGE); updateLibraryURL({ sort: value === 'name' ? 'name' : '' }); }}
          options={[{ value: 'catalogue', label: 'Library order' }, { value: 'name', label: 'Name A–Z' }]} />
      </div>
      <div className="ov-actions ov-actions--between">
        <div className="ov-actions">
          <FavouriteFilter active={favouritesOnly} count={favourites.keys.length} onToggle={() => patch({ favouritesOnly: !favouritesOnly })} />
          <button type="button" className="ov-studio-chip" aria-pressed={marketingOnly} onClick={() => patch({ marketingOnly: !marketingOnly })}>
            <Mail size={16} aria-hidden="true" /> Newsletter only
          </button>
        </div>
        {templates.data ? <p className="ov-tpl-count" aria-live="polite">
          {matching.length === templates.data.items.length ? `${matching.length} templates` : `${matching.length} of ${templates.data.items.length} templates`}
          {filtered && matching.length > 0 ? <> · <button type="button" className="ov-tpl-link" onClick={clearFilters}>Clear filters</button></> : null}
        </p> : null}
      </div>
    </div> : tab === 'My designs' ? <div className="ov-studio-toolbar">
      <TextInput label="Search" isLabelHidden type="search" placeholder="Search my designs" value={designQuery} onChange={setDesignQuery} startIcon={<Search size={16} />} width={300} />
    </div> : null}

    {tab === 'Templates' ? (!templates.data ? <AsyncState loading={templates.loading} error={templates.error} retry={templates.refresh} />
      : shown.length ? <>
        <div className="ov-studio-gallery">
          {shown.map(item => <article key={item.key} className="ov-studio-card">
              <Thumb queue={queue} templateKey={item.key} label={item.name} onOpen={() => setPreviewKey(item.key)} />
              <div className="ov-studio-card-body">
                <span className="ov-tpl-title-row">
                  <span className="ov-studio-card-title">{item.name}</span>
                  <Favourite item={item} favourites={favourites} />
                </span>
                <span className="ov-studio-card-meta">{[industryLabel(item.industry) || null, labelForUseCase(item.useCase) || item.category].filter(Boolean).join(' · ')}</span>
                <span className="ov-studio-card-meta">{item.description}</span>
                <div className="ov-studio-card-actions">
                  {canEdit && item.marketing ? <Button size="sm" label="Create newsletter" onClick={() => createNewsletter(item.key)} /> : null}
                  {canEdit ? <IconButton size="sm" variant="ghost" tooltip="Edit design" icon={<PenLine size={16} />} label="Edit design" onClick={() => startFrom(item.key)} isDisabled={action.busy} /> : null}
                  <IconButton size="sm" variant="ghost" tooltip="Preview" icon={<Eye size={16} />} label="Preview" onClick={() => setPreviewKey(item.key)} />
                </div>
              </div>
            </article>)}
        </div>
        {matching.length > shown.length ? <div className="ov-tpl-more"><Button label={`Show more (${matching.length - shown.length} left)`} onClick={() => setLimit(value => value + PAGE)} /></div> : null}
      </> : <Empty title={favouritesOnly && !favourites.keys.length ? 'No favourites yet' : 'No templates match'}
        description={favouritesOnly && !favourites.keys.length ? 'Star a template to keep it here.' : 'Try another filter or search term.'}
        action={<Button label="Clear filters" onClick={clearFilters} />} />) : null}

    {tab === 'Campaign kits' ? <StarterKits industries={templates.data?.industries ?? []} /> : null}

    {tab === 'My designs' ? (!designs.data ? <AsyncState loading={designs.loading} error={designs.error} retry={designs.refresh} />
      : designs.data.items.length ? <div className="ov-studio-gallery">
        {designs.data.items.map(item => <article key={item.id} className="ov-studio-card">
          <Thumb path={`/studio/designs/${item.id}/html`} label={item.name} onOpen={canEdit ? () => router.push(`/studio/email/${item.id}`) : undefined} />
          <div className="ov-studio-card-body">
            <span className="ov-studio-card-title">{item.name}</span>
            <span className="ov-studio-card-meta">{item.subject || 'No subject yet'}</span>
            <span className="ov-studio-card-meta">Edited {date(item.updatedAt)}{item.updatedBy ? ` by ${item.updatedBy}` : ''}</span>
            {canEdit ? <div className="ov-studio-card-actions">
              <NextLink href={`/studio/email/${item.id}`} className="ov-studio-chip" aria-pressed="false">Edit</NextLink>
              <NextLink href={`/marketing/emails?create=1&design=${item.id}`} className="ov-studio-chip" aria-pressed="false"><Send size={12} /> Send</NextLink>
              <Button size="sm" variant="ghost" icon={<Copy size={14} />} label="Duplicate" isDisabled={action.busy} onClick={() => void action.run(async () => {
                await api(`/studio/designs/${item.id}/duplicate`, 'POST');
                designs.refresh();
              }, 'Design duplicated.')} />
              <Button size="sm" variant="ghost" icon={<Archive size={14} />} label="Archive" onClick={() => setArchiving(item)} />
            </div> : null}
          </div>
        </article>)}
      </div> : <Empty title={designQuery.trim() ? 'No designs match' : 'No designs yet'} description="Use a template to create your first email." action={<Button label="Browse templates" onClick={() => setTab('Templates')} />} />) : null}

    {tab === 'Saved blocks' ? (!blocks.data ? <AsyncState loading={blocks.loading} error={blocks.error} retry={blocks.refresh} />
      : blocks.data.items.length ? <div className="ov-studio-gallery">
        {blocks.data.items.map(item => <article key={item.id} className="ov-studio-card">
          <Thumb path={`/studio/designs/${item.id}/html`} label={item.name} />
          <div className="ov-studio-card-body">
            <span className="ov-studio-card-title">{item.name}</span>
            <span className="ov-studio-card-meta">Saved {date(item.updatedAt)} · appears under Saved blocks in the studio</span>
            {canEdit ? <div className="ov-studio-card-actions"><Button size="sm" variant="ghost" icon={<Archive size={14} />} label="Remove" onClick={() => setArchiving(item)} /></div> : null}
          </div>
        </article>)}
      </div> : <Empty title="No saved blocks yet" description="In the studio, select a section and choose Save as block to reuse it in every email." />) : null}

    {previewing ? <TemplatePreview queue={queue} template={previewing} items={matching} onBrowse={setPreviewKey} onClose={() => setPreviewKey('')}>
      <Feedback error={action.error} />
      {canEdit ? <Button icon={<PenLine size={16} />} label="Edit design" isLoading={action.busy} onClick={() => startFrom(previewing.key)} /> : null}
      {canEdit && previewing.marketing ? <Button variant="primary" icon={<Mail size={16} />} label="Create newsletter" onClick={() => createNewsletter(previewing.key)} /> : null}
    </TemplatePreview> : null}
    {archiving ? <ConfirmDialog title={`Archive “${archiving.name}”?`} description="It leaves this list. Newsletters already created from it keep their content."
      actionLabel="Archive" busy={action.busy} onClose={() => setArchiving(undefined)}
      onConfirm={() => void action.run(async () => {
        await api(`/studio/designs/${archiving.id}/archive`, 'POST');
        setArchiving(undefined);
        designs.refresh();
        blocks.refresh();
      }, 'Archived.')} /> : null}
  </div>;
}
