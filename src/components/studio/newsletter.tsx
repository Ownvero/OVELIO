'use client';

// Ownvero CRM 3.0 Newsletter Studio (workstream C): the newsletter draft page. One persistent draft per newsletter, saved as
// you go, with four steps: Design → Audience & sender → Review & test → Schedule & send. Leaving and returning resumes
// where you were; nothing is lost when the browser closes. Launch re-runs every check on the server.
import { AlertTriangle, ArrowLeft, Check, CircleX, ExternalLink, FilePlus2, LayoutTemplate, Link2, MailCheck, PenLine, RefreshCw, Rocket, Search, Send, Timer } from 'lucide-react';
import NextLink from '@/components/intent-link';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Banner } from '@astryxdesign/core/Banner';
import { Button } from '@astryxdesign/core/Button';
import { CheckboxInput } from '@astryxdesign/core/CheckboxInput';
import { Selector } from '@astryxdesign/core/Selector';
import { Spinner } from '@astryxdesign/core/Spinner';
import { Text } from '@astryxdesign/core/Text';
import { TextInput } from '@astryxdesign/core/TextInput';
import type { MailingList } from '@/contracts';
import type {
  AudienceEstimate, DesignSummary, EmailCatalogue, EmailTemplateSummary, LinkCheck, NewsletterDraft, NewsletterDraftPatch, NewsletterExperiment, NewsletterLaunchResult, NewsletterReview,
  NewsletterStep, RenderedPreview, SampleContact, TestSendResult,
} from '@/contracts/studio';
import { newsletterSteps } from '@/contracts/studio';
import { api, date, message, number, useAction, useResource } from '../client';
import { usePreview, useUser } from '../shell';
import { AsyncState, ConfirmDialog, Empty, Feedback, PageHeader, Panel, StatusBadge } from '../ui';
import { draftStatusLabel, draftStatusTone, stepLabels } from './newsletter-status';
import { ContactPicker, DeviceToggle, EmailFrame, SendStatus } from './common';
import { FavouriteFilter, TemplatePreview, Thumb, useFavourites, usePreviewQueue } from './template-browser';
import { allDraftTemplates, matchDraftTemplates, type DraftSearch } from './template-filters';
import { commonZones, deviceZone, utcToZoned, zonedToUtc } from './zoned-time';
import '@/styles/studio.css';

/** One key per visit to the send step: a retried or double-clicked launch reuses it, so the server returns the first result. */
function newLaunchKey() {
  return typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `launch-${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

type SaveState = 'saved' | 'saving' | 'dirty' | 'conflict' | 'error';
type Editable = Omit<NewsletterDraftPatch, 'version'>;

/** /marketing/emails/new: creates the draft (from a template or design when given) and opens it. */
export function NewNewsletter({ template, design }: { template?: string; design?: string }) {
  const router = useRouter();
  const [error, setError] = useState<string>();
  const [attempt, setAttempt] = useState(0);
  const started = useRef(-1);
  useEffect(() => {
    if (started.current === attempt) return;
    started.current = attempt;
    api<NewsletterDraft>('/studio/newsletters', 'POST', { ...(template ? { templateKey: template } : {}), ...(design ? { designId: design } : {}) })
      .then(created => router.replace(`/marketing/emails/drafts/${created.id}`), failure => setError(message(failure)));
  }, [attempt, template, design, router]);
  return <div className="ov-stack">
    <PageHeader title="Create newsletter" back={{ href: '/marketing/emails', label: 'Newsletters' }} />
    <Panel>
      {error ? <Banner status="error" title="The newsletter could not be created" description={error}
        endContent={<Button size="sm" label="Try again" onClick={() => { setError(undefined); setAttempt(value => value + 1); }} />} />
        : <div className="ov-actions" role="status" aria-live="polite"><Spinner size="sm" /><Text>Creating your newsletter draft…</Text></div>}
    </Panel>
  </div>;
}

export function NewsletterDraftPage({ id }: { id: string }) {
  const router = useRouter();
  const canEdit = useUser().role !== 'analyst';
  const [draft, setDraft] = useState<NewsletterDraft>();
  const [loadError, setLoadError] = useState<string>();
  const [state, setState] = useState<SaveState>('saved');
  const [saveError, setSaveError] = useState<string>();
  const pending = useRef<Editable>({});
  const version = useRef(0);
  const inflight = useRef<Promise<void> | null>(null);
  const timer = useRef<number | undefined>(undefined);

  const apply = useCallback((loaded: NewsletterDraft) => {
    version.current = loaded.version;
    pending.current = {};
    setDraft(loaded);
    setState('saved');
    setSaveError(undefined);
    setLoadError(undefined);
  }, []);
  const load = useCallback(() => api<NewsletterDraft>(`/studio/newsletters/${id}`).then(apply, error => setLoadError(message(error))), [id, apply]);
  useEffect(() => {
    let active = true;
    api<NewsletterDraft>(`/studio/newsletters/${id}`).then(loaded => { if (active) apply(loaded); }, error => { if (active) setLoadError(message(error)); });
    return () => { active = false; };
  }, [id, apply]);

  const persist = useCallback(async () => {
    const body = pending.current;
    if (!Object.keys(body).length) return;
    pending.current = {};
    setState('saving');
    try {
      const saved = await api<NewsletterDraft>(`/studio/newsletters/${id}`, 'PATCH', { ...body, version: version.current });
      version.current = saved.version;
      setDraft({ ...saved, ...pending.current } as NewsletterDraft);
      setSaveError(undefined);
      setState(Object.keys(pending.current).length ? 'dirty' : 'saved');
    } catch (error) {
      pending.current = { ...body, ...pending.current };
      const text = message(error);
      setSaveError(text);
      setState(/another tab|changed/.test(text) ? 'conflict' : 'error');
      throw error;
    }
  }, [id]);

  /** Saves now, after any save already running. Steps, previews, tests and launch call it first. */
  const flush = useCallback(async () => {
    window.clearTimeout(timer.current);
    if (inflight.current) await inflight.current.catch(() => undefined);
    if (!Object.keys(pending.current).length) return;
    inflight.current = persist().finally(() => { inflight.current = null; });
    await inflight.current;
  }, [persist]);

  const change = useCallback((patch: Editable, immediate = false) => {
    pending.current = { ...pending.current, ...patch };
    setDraft(current => current ? { ...current, ...patch } as NewsletterDraft : current);
    setState('dirty');
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => { void flush().catch(() => undefined); }, immediate ? 0 : 900);
  }, [flush]);

  // Unsaved-changes protection: closing or reloading the tab with edits not yet saved asks first.
  useEffect(() => {
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      if (Object.keys(pending.current).length || inflight.current) { event.preventDefault(); event.returnValue = ''; }
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => { window.removeEventListener('beforeunload', onBeforeUnload); window.clearTimeout(timer.current); };
  }, []);

  async function go(step: NewsletterStep) {
    try {
      await flush();
    } catch {
      return;
    }
    if (canEdit && draft && (draft.status === 'draft' || draft.status === 'failed')) change({ step }, true);
    else setDraft(current => current ? { ...current, step } : current);
    window.scrollTo?.({ top: 0 });
  }

  /** Leaves for another page after saving (e.g. into the design editor). */
  async function leave(href: string) {
    try {
      await flush();
      router.push(href);
    } catch {
      // The save error banner explains what to do.
    }
  }

  if (loadError) return <div className="ov-stack">
    <PageHeader title="Newsletter" back={{ href: '/marketing/emails', label: 'Newsletters' }} />
    <Banner status="error" title="This newsletter could not be opened" description={loadError} endContent={<Button size="sm" label="Try again" onClick={() => void load()} />} />
  </div>;
  if (!draft) return <div className="ov-stack"><PageHeader title="Newsletter" back={{ href: '/marketing/emails', label: 'Newsletters' }} /><AsyncState loading /></div>;

  const locked = !canEdit || !(draft.status === 'draft' || draft.status === 'failed');
  const index = newsletterSteps.indexOf(draft.step);
  const statusText = state === 'saving' ? 'Saving…' : state === 'dirty' ? 'Unsaved changes' : state === 'conflict' ? 'Changed elsewhere' : state === 'error' ? 'Not saved' : `Saved · ${date(draft.updatedAt)}`;

  return <div className="ov-stack ov-newsletter">
    <PageHeader title={draft.name || 'Untitled newsletter'} description={`Newsletter · ${draftStatusLabel[draft.status]}${draft.updatedBy ? ` · last edited by ${draft.updatedBy}` : ''}`}
      back={{ href: '/marketing/emails', label: 'Newsletters' }}
      actions={<span className="ov-actions">
        <StatusBadge label={draftStatusLabel[draft.status]} tone={draftStatusTone[draft.status]} />
        {!locked ? <span className={`ov-newsletter-save ov-newsletter-save--${state}`} role="status" aria-live="polite">{state === 'saving' ? <Spinner size="sm" /> : null}{statusText}</span> : null}
        {draft.engineCampaignId ? <Button icon={<ExternalLink size={15} />} label="Open in newsletter reports" href={`/marketing/emails/${draft.engineCampaignId}`} /> : null}
      </span>} />

    {state === 'conflict' ? <Banner status="warning" title="This newsletter was changed in another tab or by a teammate" description={saveError}
      endContent={<Button size="sm" icon={<RefreshCw size={14} />} label="Load latest" onClick={() => void load()} />} /> : null}
    {state === 'error' ? <Banner status="error" title="Your latest changes are not saved yet" description={saveError}
      endContent={<Button size="sm" label="Try again" onClick={() => void flush().catch(() => undefined)} />} /> : null}
    {draft.status === 'failed' ? <Banner status="error" title="The last launch did not go through" description={draft.lastError} /> : null}
    {draft.status === 'launching' ? <PendingLaunch draft={draft} load={load} /> : null}
    {locked && canEdit && draft.status !== 'archived' && draft.status !== 'launching' ? <Banner status="info" title={`This newsletter is ${draftStatusLabel[draft.status].toLowerCase()}, so its content is locked`}
      description={`It was approved${draft.approvedBy ? ` by ${draft.approvedBy}` : ''}${draft.approvedAt ? ` on ${date(draft.approvedAt)}` : ''}; the exact content approved is kept with it. Duplicate it to send an updated version.`} /> : null}

    <nav aria-label="Newsletter steps">
      <ol className="ov-newsletter-steps">
        {newsletterSteps.map((step, position) => <li key={step} data-done={position < index}>
          <button type="button" aria-current={step === draft.step ? 'step' : undefined} onClick={() => void go(step)}>
            <span className="ov-newsletter-step-number" aria-hidden="true">{position < index ? <Check size={13} /> : position + 1}</span>{stepLabels[step]}
          </button>
        </li>)}
      </ol>
    </nav>

    {draft.step === 'design' ? <DesignStep draft={draft} locked={locked} change={change} leave={leave} /> : null}
    {draft.step === 'audience' ? <AudienceStep draft={draft} locked={locked} change={change} /> : null}
    {draft.step === 'review' ? <ReviewStep draft={draft} locked={locked} flush={flush} go={step => void go(step)} /> : null}
    {draft.step === 'send' ? <SendStep draft={draft} locked={locked} change={change} flush={flush} go={step => void go(step)} currentVersion={() => version.current}
      onLaunched={launched => { version.current = launched.version; setDraft(launched); }} /> : null}

    <div className="ov-actions ov-actions--between ov-newsletter-nav">
      {index > 0 ? <Button icon={<ArrowLeft size={15} />} label={`Back: ${stepLabels[newsletterSteps[index - 1]]}`} onClick={() => void go(newsletterSteps[index - 1])} /> : <span />}
      {index < newsletterSteps.length - 1 ? <Button variant="primary" label={`Continue: ${stepLabels[newsletterSteps[index + 1]]}`}
        isDisabled={draft.step === 'design' && !draft.designId}
        onClick={() => void go(newsletterSteps[index + 1])} /> : null}
    </div>
    {draft.step === 'design' && !draft.designId ? <Text type="supporting" color="secondary">Choose a design to continue.</Text> : null}
  </div>;
}

// ── Step 1: design ──────────────────────────────────────────────────────────────────────────────────────────────

function DesignStep({ draft, locked, change, leave }: {
  draft: NewsletterDraft; locked: boolean; change: (patch: Editable, immediate?: boolean) => void; leave: (href: string) => Promise<void>;
}) {
  const [source, setSource] = useState<'template' | 'design'>('template');
  const [filters, setFilters] = useState(allDraftTemplates);
  const [shown, setShown] = useState(12);
  function filter(changes: Partial<DraftSearch>) {
    setFilters(previous => ({ ...previous, ...changes }));
    setShown(12);
  }
  const [choosing, setChoosing] = useState(!draft.designId);
  const favourites = useFavourites();
  const queue = usePreviewQueue();
  const [previewKey, setPreviewKey] = useState('');
  const [designQuery, setDesignQuery] = useState('');
  const selection = useRef<HTMLDivElement>(null);
  const templates = useResource<EmailCatalogue>(locked || !choosing || source !== 'template' ? null : '/studio/templates');
  const designs = useResource<{ items: DesignSummary[] }>(locked || !choosing || source !== 'design' ? null : `/studio/designs?kind=email&q=${encodeURIComponent(designQuery)}`);
  const action = useAction();
  const editHref = draft.designId ? `/studio/email/${draft.designId}?returnTo=${encodeURIComponent(`/marketing/emails/drafts/${draft.id}`)}` : '';

  const matches = useMemo(() => matchDraftTemplates(templates.data, filters, favourites.keys), [templates.data, filters, favourites.keys]);
  const filtered = matches.templates;
  const hasFilters = filters.industry !== 'all' || filters.useCase !== 'all' || filters.category !== 'all' || filters.favouritesOnly || !!filters.query;
  const preview = templates.data?.items.find(item => item.key === previewKey && item.marketing);

  function applyTemplate(item: EmailTemplateSummary) {
    void action.run(async () => {
      const created = await api<DesignSummary>('/studio/designs', 'POST', { templateKey: item.key, name: draft.name !== 'Untitled newsletter' ? draft.name : item.name });
      adopt(created.id, created.subject, created.preheader ?? '');
    }, `“${item.name}” added to this newsletter.`);
  }

  function adopt(designId: string, subject: string, preheader: string) {
    setPreviewKey('');
    setChoosing(false);
    requestAnimationFrame(() => selection.current?.focus());
    change({ designId, ...(draft.subject ? {} : { subject }), ...(draft.preheader ? {} : { preheader }) }, true);
  }

  return <div className="ov-stack">
    {draft.designId ? <Panel title="Design" description={draft.sharedWith ? `Also used by ${draft.sharedWith} other draft${draft.sharedWith === 1 ? '' : 's'}: editing the design changes them too until they are launched. Use a copy to keep this newsletter separate.` : 'Write your email here, then set the audience, subject and sender'}
      action={<span className="ov-actions">
        {!locked ? <Button variant="primary" icon={<PenLine size={15} />} label="Edit design" onClick={() => void leave(editHref)} /> : null}
        {!locked && draft.sharedWith ? <Button label="Use a copy" isLoading={action.busy} onClick={() => void action.run(async () => {
          const copy = await api<DesignSummary>(`/studio/designs/${draft.designId}/duplicate`, 'POST');
          change({ designId: copy.id }, true);
        }, 'This newsletter now has its own copy of the design.')} /> : null}
      </span>}>
      <div className="ov-newsletter-current" ref={selection} tabIndex={-1}>
        <Thumb key={draft.designId} path={`/studio/designs/${draft.designId}/html`} label={draft.designName ?? 'Design'} />
        <div className="ov-stack-sm">
          <strong>{draft.designName}</strong>
          {draft.subject ? <div className="ov-preview-inbox"><strong>{draft.subject}</strong><span>{draft.preheader}</span></div> : null}
          <Text type="supporting" color="secondary">The editor saves as you work. Choose “Back to newsletter” to return here.</Text>
          {!locked ? <span><Button label={choosing ? 'Keep current design' : 'Change design'} icon={<LayoutTemplate size={16} />} onClick={() => setChoosing(!choosing)} /></span> : null}
        </div>
      </div>
      <Feedback error={action.error} notice={action.notice} />
    </Panel> : null}

    {locked || !choosing ? null : <Panel title={draft.designId ? 'Change design' : 'Choose how to start'} description="Preview a template or reuse one of your designs. You can change it before launch.">
      <div className="ov-actions" role="group" aria-label="Start from">
        <Button variant={source === 'template' ? 'primary' : 'secondary'} icon={<LayoutTemplate size={15} />} label={source === 'template' ? 'Template (showing)' : 'Template'} onClick={() => setSource('template')} />
        <Button variant={source === 'design' ? 'primary' : 'secondary'} icon={<PenLine size={15} />} label={source === 'design' ? 'Existing design (showing)' : 'Existing design'} onClick={() => setSource('design')} />
        <Button icon={<FilePlus2 size={15} />} label="Blank email" isLoading={action.busy} onClick={() => void action.run(async () => {
          const created = await api<DesignSummary>('/studio/designs', 'POST', { kind: 'email', name: draft.name });
          adopt(created.id, '', '');
        }, 'Blank design created.')} />
      </div>
      {source === 'template' ? <>
        <div className="ov-draft-match" role="group" aria-label="Match a newsletter template">
          <div className="ov-draft-match-fields">
            <TextInput label="Search templates" isLabelHidden type="search" placeholder="Search by name, subject or tag" value={filters.query}
              onChange={query => filter({ query })} startIcon={<Search size={16} />} />
            <Selector label="Campaign goal" isLabelHidden value={filters.useCase} onChange={useCase => filter({ useCase })} options={matches.goals} />
            <Selector label="Industry" isLabelHidden value={filters.industry} onChange={industry => filter({ industry })} options={matches.industries} />
            <Selector label="Category" isLabelHidden value={filters.category} onChange={category => filter({ category })} options={matches.categories} />
          </div>
          <div className="ov-actions ov-actions--between">
            <FavouriteFilter active={filters.favouritesOnly} count={matches.favouriteCount}
              onToggle={() => filter({ favouritesOnly: !filters.favouritesOnly })} />
            {templates.data ? <div className="ov-actions">
              <span className="ov-studio-card-meta" aria-live="polite">{filtered.length} {filtered.length === 1 ? 'template' : 'templates'}</span>
              {hasFilters && filtered.length ? <Button variant="ghost" size="sm" label="Clear filters" onClick={() => filter(allDraftTemplates)} /> : null}
            </div> : null}
          </div>
        </div>
        {!templates.data ? <AsyncState loading={templates.loading} error={templates.error} retry={templates.refresh} />
          : filtered.length ? <>
            <div className="ov-studio-choice">
              {filtered.slice(0, shown).map(item => <div key={item.key} className="ov-studio-choice-item">
                <Thumb queue={queue} templateKey={item.key} label={item.name} onOpen={() => setPreviewKey(item.key)} />
                <strong>{item.name}</strong>
                <span className="ov-studio-card-meta">{[templates.data?.useCases.find(option => option.key === item.useCase)?.label ?? item.category,
                  templates.data?.industries.find(option => option.key === item.industry)?.label].filter(Boolean).join(' · ')}</span>
                <Button size="sm" label={`Use ${item.name}`} isDisabled={action.busy} onClick={() => applyTemplate(item)} />
              </div>)}
            </div>
            {filtered.length > shown ? <span><Button label={`Show more (${number(filtered.length - shown)} more)`} onClick={() => setShown(value => value + 12)} /></span> : null}
          </> : <Empty title="No templates match" description="Try another goal or industry, or clear your search"
            action={<Button label="Clear filters" onClick={() => filter(allDraftTemplates)} />} />}
        {preview ? <TemplatePreview queue={queue} template={preview} items={filtered} onBrowse={setPreviewKey} onClose={() => setPreviewKey('')}>
          <Feedback error={action.error} />
          <Button variant="primary" label={`Use ${preview.name}`} isLoading={action.busy} onClick={() => applyTemplate(preview)} />
        </TemplatePreview> : null}
      </> : null}
      {source === 'design' ? <TextInput label="Search designs" isLabelHidden type="search" value={designQuery} onChange={setDesignQuery}
        placeholder="Search saved designs" startIcon={<Search size={16} />} /> : null}
      {source === 'design' ? (!designs.data ? <AsyncState loading={designs.loading} error={designs.error} retry={designs.refresh} />
        : designs.data.items.length ? <div className="ov-studio-choice">
          {designs.data.items.map(item => <div key={item.id} className="ov-studio-choice-item" aria-current={item.id === draft.designId ? 'true' : undefined}>
            <Thumb path={`/studio/designs/${item.id}/html`} label={item.name} />
            <strong>{item.name}</strong>
            <span className="ov-studio-card-meta">{item.subject || 'No subject yet'} · edited {date(item.updatedAt)}</span>
            <span className="ov-actions">
              <Button size="sm" label="Use" isDisabled={action.busy || item.id === draft.designId} onClick={() => adopt(item.id, item.subject, item.preheader ?? '')} />
              <Button size="sm" variant="ghost" label="Use a copy" isDisabled={action.busy} onClick={() => void action.run(async () => {
                const copy = await api<DesignSummary>(`/studio/designs/${item.id}/duplicate`, 'POST');
                adopt(copy.id, item.subject, item.preheader ?? '');
              }, 'A copy of the design was added to this newsletter.')} />
            </span>
          </div>)}
        </div> : <Empty title={designQuery ? 'No designs match' : 'No designs yet'} description="Start from a template or a blank email instead." />) : null}
      <Feedback error={action.error} notice={draft.designId ? undefined : action.notice} />
    </Panel>}
  </div>;
}

// ── Step 2: audience and sender ─────────────────────────────────────────────────────────────────────────────────

function AudienceStep({ draft, locked, change }: { draft: NewsletterDraft; locked: boolean; change: (patch: Editable, immediate?: boolean) => void }) {
  const canEdit = useUser().role !== 'analyst';
  const lists = useResource<MailingList[]>(canEdit ? '/lists' : null);
  const versions = useResource<{ items: DesignSummary[] }>(draft.subjectB !== null ? '/studio/designs?kind=email' : null);
  const estimate = useResource<AudienceEstimate>(canEdit && draft.listIds.length
    ? `/studio/audience?listIds=${draft.listIds.join(',')}&excludedListIds=${draft.excludedListIds.join(',')}` : null);
  const preview = usePreview();
  const toggle = (listId: number, checked: boolean, exclude = false) => {
    const listIds = draft.listIds.filter(item => item !== listId);
    const excludedListIds = draft.excludedListIds.filter(item => item !== listId);
    if (checked) (exclude ? excludedListIds : listIds).push(listId);
    change({ listIds, excludedListIds }, true);
  };
  const missing = lists.data ? [...draft.listIds, ...draft.excludedListIds].filter(id => !lists.data!.some(item => item.id === id)) : [];
  return <div className="ov-stack">
    <Panel title="Sender and subject" description="These belong to this newsletter only; the design and other newsletters that use it are not changed.">
      <div className="ov-form-grid">
        <TextInput label="Newsletter name" description="Only your team sees this." value={draft.name} isDisabled={locked} onChange={value => change({ name: value })} isRequired />
        <TextInput label="Sender name" description={preview ? 'Shown as the From name. The address is the workspace sender.' : 'Shown as the From name; the address is the configured workspace sender.'}
          value={draft.fromName} placeholder="Defaults to your company name" isDisabled={locked} onChange={value => change({ fromName: value })} isOptional />
        <TextInput label="Subject" value={draft.subject} isDisabled={locked} onChange={value => change({ subject: value })} isRequired
          description="Personalise with a fallback, e.g. {{contact.first_name | there}}, so nobody sees a gap." />
        <TextInput label="Preview text" value={draft.preheader} isDisabled={locked} onChange={value => change({ preheader: value })} isOptional description="The line most inboxes show after the subject." />
        <TextInput label="Reply-to address" type="email" value={draft.replyTo} isDisabled={locked} onChange={value => change({ replyTo: value })} isOptional
          description="Where replies go. Leave empty to use the sender address." />
      </div>
    </Panel>
    <Panel title="Audience" description="Choose mailing lists and segments. People on several lists receive one copy; anyone without recorded consent, unsubscribed, bounced or suppressed is left out at send time.">
      {!canEdit ? <Text>{draft.listIds.length} selected lists · {draft.excludedListIds.length} excluded</Text> : !lists.data ? <AsyncState loading={lists.loading} error={lists.error} retry={lists.refresh} />
        : lists.data.length ? <div className="ov-form-grid">{lists.data.map(list => <CheckboxInput key={list.id} label={list.name} isDisabled={locked}
          description={`${list.subscriberCount == null ? 'Size unknown' : `${number(list.subscriberCount)} subscribers`}${list.optin === 'double' ? ' · double opt-in' : ''}`}
          value={draft.listIds.includes(list.id)} onChange={checked => toggle(list.id, checked)} />)}</div>
          : <Empty title="No mailing lists yet" description="Create a list or a segment first." action={<NextLink href="/marketing/lists">Open mailing lists</NextLink>} />}
      {lists.data?.length ? <div className="ov-stack-sm">
        <strong>Exclude people on these lists</strong>
        <Text type="supporting" color="secondary">Excluding a list removes it from your selections. With exclusions, membership is fixed when you launch or schedule. Consent and suppression are checked again at delivery.</Text>
        <div className="ov-form-grid">{lists.data.map(list => <CheckboxInput key={list.id} label={`Exclude ${list.name}`} isDisabled={locked}
          value={draft.excludedListIds.includes(list.id)} onChange={checked => toggle(list.id, checked, true)} />)}</div>
      </div> : null}
      {!locked ? missing.map(id => <Button key={id} label={`Remove unavailable list #${id}`} onClick={() => toggle(id, false)} />) : null}
      {!canEdit ? null : draft.listIds.length ? (estimate.data ? <Banner status={estimate.data.eligible ? 'info' : 'warning'}
        title={`${estimate.data.sampled ? 'Sample only · ' : ''}${number(estimate.data.eligible)} ${estimate.data.eligible === 1 ? 'person' : 'people'} will receive this newsletter`}
        description={[
          estimate.data.reasons ? `Left out: ${number(estimate.data.reasons.noConsent)} without recorded consent, ${number(estimate.data.reasons.suppressed)} unsubscribed, bounced or suppressed.` : `${number(estimate.data.excluded)} left out.`,
          estimate.data.reasons?.onExcludedList ? `${number(estimate.data.reasons.onExcludedList)} on excluded lists.` : '',
          estimate.data.duplicates ? `${number(estimate.data.duplicates)} on more than one list, counted once.` : '',
          estimate.data.note,
        ].filter(Boolean).join(' ')} />
        : <AsyncState loading={estimate.loading} error={estimate.error} retry={estimate.refresh} />) : <Text type="supporting" color="secondary">No lists chosen yet.</Text>}
    </Panel>
    <Panel title="A/B test" description="Compare both versions across your whole audience or try them on a smaller group first.">
      <CheckboxInput label="Run an A/B test" value={draft.subjectB !== null} isDisabled={locked}
        description="Compare clicks on static web links. A fragment identifies each version. Links with existing fragments are left unchanged."
        onChange={value => change({ subjectB: value ? draft.subject : null, designBId: null, samplePercent: 0 }, true)} />
      {draft.subjectB !== null ? <div className="ov-form-grid">
        <TextInput label="Subject B" value={draft.subjectB} isDisabled={locked} onChange={value => change({ subjectB: value })} isRequired
          description="Keep the same subject to test content alone." />
        {versions.data ? <Selector label="Design B" value={draft.designBId ?? 'same'} hasSearch isDisabled={locked}
          options={[{ value: 'same', label: 'Same as A' }, ...versions.data.items.filter(item => item.id !== draft.designId).map(item => ({ value: item.id, label: item.name }))]}
          onChange={value => { if (value) change({ designBId: value === 'same' ? null : value }, true); }} />
          : <AsyncState loading={versions.loading} error={versions.error} retry={versions.refresh} />}
        <Selector label="Test audience" value={String(draft.samplePercent)} isDisabled={locked}
          options={[{ value: '0', label: 'Whole audience · no automatic winner' },
            ...[10, 20, 30, 40, 50].map(n => ({ value: String(n), label: `${n}% sample · ${n / 2}% per version` }))]}
          onChange={value => { if (value) change({ samplePercent: Number(value) as NewsletterDraft['samplePercent'] }, true); }} />
        {draft.samplePercent ? <Selector label="Wait after sample finishes" isDisabled={locked} value={String(draft.windowHours)}
          options={[1, 4, 12, 24, 48].map(n => ({ value: String(n), label: n === 1 ? '1 hour' : `${n} hours` }))}
          onChange={value => { if (value) change({ windowHours: Number(value) as NewsletterDraft['windowHours'] }, true); }} /> : null}
      </div> : null}
      {draft.samplePercent ? <Banner status={preview ? 'warning' : 'info'} title="Automatic winner"
        description={preview ? 'Timed tests need a connected newsletter engine. You can configure the test here and compare the whole audience in preview.'
          : 'The version with more tagged clicks goes to the remaining eligible people. Repeat visits and automated scans count. A wins ties, including zero clicks. Only the winner can appear in the archive.'} /> : null}
    </Panel>
    <Panel title="Public web archive">
      <CheckboxInput label="Make this edition public after sending" value={draft.publicArchive} isDisabled={locked}
        description={preview ? 'Preview only. This option is saved without publishing a public page.' : 'Anyone can read this edition once the newsletter engine finishes and records at least one send.'}
        onChange={value => change({ publicArchive: value }, true)} />
    </Panel>
  </div>;
}

// ── Step 3: review and test ─────────────────────────────────────────────────────────────────────────────────────

const checkIcon = { pass: <Check size={15} aria-hidden="true" />, warn: <AlertTriangle size={15} aria-hidden="true" />, fail: <CircleX size={15} aria-hidden="true" /> };
const checkWord = { pass: 'Passed', warn: 'Warning', fail: 'Must fix' };

export function ReviewList({ review, go }: { review: NewsletterReview; go?: (step: NewsletterStep) => void }) {
  return <ul className="ov-newsletter-checks" aria-label="Review checks">
    {review.checks.map(check => <li key={check.id} data-status={check.status}>
      <span className="ov-newsletter-check-icon">{checkIcon[check.status]}<span className="ov-visually-hidden">{checkWord[check.status]}</span></span>
      <span className="ov-stack-sm" style={{ gap: 2 }}>
        <strong>{check.group} · {check.label}</strong>
        <Text type="supporting" color="secondary">{check.detail}</Text>
      </span>
      {check.status !== 'pass' && go ? <Button size="sm" variant="ghost" label={`Fix in ${stepLabels[check.step]}`} onClick={() => go(check.step)} /> : null}
    </li>)}
  </ul>;
}

function ReviewStep({ draft, locked, flush, go }: { draft: NewsletterDraft; locked: boolean; flush: () => Promise<void>; go: (step: NewsletterStep) => void }) {
  const [contact, setContact] = useState<SampleContact | null>(null);
  const [device, setDevice] = useState<'desktop' | 'mobile'>('desktop');
  const [revision, setRevision] = useState(0);
  const review = useResource<NewsletterReview>(locked ? null : `/studio/newsletters/${draft.id}/review?v=${draft.version}&r=${revision}`);
  const [variant, setVariant] = useState<'A' | 'B'>('A');
  const designId = variant === 'B' ? draft.designBId ?? draft.designId : draft.designId;
  const rendered = useResource<RenderedPreview>(designId ? `/studio/newsletters/${draft.id}/render?variant=${variant}&v=${draft.version}&r=${revision}${contact ? `&contactId=${contact.id}` : ''}` : null);
  const addresses = useResource<{ items: string[] }>(locked ? null : '/studio/newsletters/test-addresses');
  const [to, setTo] = useState<string[]>([]);
  const [results, setResults] = useState<TestSendResult[]>();
  const [links, setLinks] = useState<LinkCheck[]>();
  const tester = useAction();
  const linker = useAction();
  return <div className="ov-stack">
    {locked ? null : <Panel title="Checks" description="Every check runs again on the server when you launch. Anything marked “Must fix” blocks launching."
      action={<Button size="sm" icon={<RefreshCw size={14} />} label="Run checks again" onClick={() => void flush().catch(() => undefined).then(() => setRevision(value => value + 1))} />}>
      {review.data ? <>
        <Banner status={review.data.blocking ? 'error' : review.data.warnings ? 'warning' : 'success'}
          title={review.data.blocking ? `${review.data.blocking} check${review.data.blocking === 1 ? '' : 's'} must be fixed before launching` : review.data.warnings ? `Ready to launch, with ${review.data.warnings} warning${review.data.warnings === 1 ? '' : 's'}` : 'Ready to launch'} />
        <ReviewList review={review.data} go={go} />
      </> : <AsyncState loading={review.loading} error={review.error} retry={review.refresh} />}
    </Panel>}
    <Panel title="Preview" description="Personalised for a contact, at desktop or mobile width. Real inbox rendering (Gmail, Outlook, Apple Mail) is checked by sending a test.">
      {draft.subjectB !== null ? <div className="ov-actions">
        {(['A', 'B'] as const).map(arm => <Button key={arm} label={`Preview ${arm}`} isDisabled={variant === arm}
          onClick={() => { setVariant(arm); setResults(undefined); setLinks(undefined); }} />)}
        <Text type="supporting">Viewing and testing version {variant}</Text>
      </div> : null}
      <div className="ov-actions ov-actions--between"><ContactPicker value={contact} onChange={setContact} label="Preview as" /><DeviceToggle value={device} onChange={setDevice} /></div>
      {rendered.data ? <>
        <div className="ov-studio-inbox"><strong>{rendered.data.subject || 'No subject yet'}</strong><span>{rendered.data.preheader}</span></div>
        <EmailFrame html={rendered.data.html} title="Personalised newsletter preview" device={device} height={520} />
      </> : <AsyncState loading={rendered.loading} error={rendered.error} retry={rendered.refresh} />}
    </Panel>
    {locked ? null : <Panel title="Send a test" description="Tests go only to members of this workspace, with “[Test]” before the subject. The mail gateway still applies consent and suppression to each address.">
      {!addresses.data ? <AsyncState loading={addresses.loading} error={addresses.error} retry={addresses.refresh} />
        : <div className="ov-form-grid">{addresses.data.items.map(address => <CheckboxInput key={address} label={address} value={to.includes(address)}
          onChange={checked => setTo(current => checked ? [...current, address].slice(0, 5) : current.filter(item => item !== address))} />)}</div>}
      <div className="ov-actions">
        <Button icon={<MailCheck size={15} />} label={to.length ? `Send test to ${to.length}` : 'Choose who receives the test'} isDisabled={!to.length} isLoading={tester.busy}
          onClick={() => void tester.run(async () => {
            await flush();
            setResults((await api<{ results: TestSendResult[] }>(`/studio/newsletters/${draft.id}/test`, 'POST', { to, variant })).results);
          })} />
        {designId ? <Button icon={<Link2 size={15} />} label="Check links" isLoading={linker.busy} onClick={() => void linker.run(async () => {
          setLinks((await api<{ links: LinkCheck[] }>('/studio/deliverability/links', 'POST', { designId })).links);
        })} /> : null}
      </div>
      {results ? <ul className="ov-studio-results" aria-label="Test send results">
        {results.map(item => <li key={item.to}><span><strong>{item.to}</strong><Text type="supporting" color="secondary">{item.reason}</Text></span><SendStatus status={item.status} /></li>)}
      </ul> : null}
      {links ? (links.length ? <ul className="ov-studio-results" aria-label="Link check results">
        {links.map(item => <li key={item.url}><span><strong>{item.url}</strong><Text type="supporting" color="secondary">{item.detail}</Text></span>
          <StatusBadge label={item.status === 'ok' ? 'Loads' : item.status === 'redirect' ? 'Redirects' : item.status === 'skipped' ? 'Skipped' : 'Broken'} tone={item.status === 'ok' ? 'success' : item.status === 'redirect' || item.status === 'skipped' ? 'warning' : 'error'} /></li>)}
      </ul> : <Text type="supporting" color="secondary">The email has no web links to check.</Text>) : null}
      <Feedback error={tester.error ?? linker.error} />
    </Panel>}
  </div>;
}

// ── Step 4: schedule and send ───────────────────────────────────────────────────────────────────────────────────

function ExperimentResults({ draft, reload }: { draft: NewsletterDraft; reload: () => Promise<void> }) {
  const [confirm, setConfirm] = useState(false);
  const action = useAction();
  const { role } = useUser();
  const report = useResource<NewsletterExperiment>(`/studio/newsletters/${draft.id}/experiment`);
  const test = report.data?.holdback;
  const refresh = async () => { report.refresh(); await reload(); };
  return <Panel title={test ? 'Timed A/B test' : 'A/B link clicks'} action={<Button size="sm" icon={<RefreshCw size={14} />}
    label={test ? 'Refresh results' : 'Refresh clicks'} onClick={() => void action.run(refresh)} />}>
    {report.data ? <>
      {test ? <div className="ov-stack-sm" aria-live="polite">
        <Text>{number(test.sample / 2)} per version · {number(test.held)} held back · {number(test.released)} selected for the remainder</Text>
        {test.winner ? <Text weight="bold">Winner · {test.winner}</Text>
          : test.decideAt && test.canStop ? <Text>Decision due {date(test.decideAt)}</Text> : null}
        {test.remainderId ? <NextLink href={`/marketing/emails/${test.remainderId}`}>Open remainder report</NextLink> : null}
        {test.canStop && role !== 'analyst' ? <span><Button size="sm" label="Stop remainder" onClick={() => setConfirm(true)} /></span> : null}
        {confirm ? <ConfirmDialog title="Stop the automatic remainder?" actionLabel="Stop remainder"
          description="The sample campaign stays active. The winner will never be sent automatically to the remaining recipients."
          busy={action.busy} onClose={() => setConfirm(false)} onConfirm={() => {
            setConfirm(false);
            void action.run(async () => { await api(`/studio/newsletters/${draft.id}/stop-remainder`, 'POST', {}); await refresh(); });
          }} /> : null}
      </div> : null}
      {report.data.clicks ? <div className="ov-form-grid">
        <Text><strong>A · {number(report.data.clicks.A)}</strong> · {draft.subject}</Text>
        <Text><strong>B · {number(report.data.clicks.B)}</strong> · {draft.subjectB}</Text>
      </div> : null}
      <Text type="supporting">{report.data.reason}</Text>
    </> : <AsyncState loading={report.loading} error={report.error} retry={report.refresh} />}
    <Feedback error={action.error} />
  </Panel>;
}

function SendStep({ draft, locked, change, flush, go, onLaunched, currentVersion }: {
  draft: NewsletterDraft; locked: boolean; change: (patch: Editable, immediate?: boolean) => void; flush: () => Promise<void>; currentVersion: () => number;
  go: (step: NewsletterStep) => void; onLaunched: (draft: NewsletterDraft) => void;
}) {
  const preview = usePreview();
  const [revision, setRevision] = useState(0);
  const review = useResource<NewsletterReview>(locked ? null : `/studio/newsletters/${draft.id}/review?v=${draft.version}&r=${revision}`);
  const [wall, setWall] = useState(() => draft.sendAt ? utcToZoned(draft.sendAt, draft.timezone) : '');
  const [confirming, setConfirming] = useState(false);
  const [result, setResult] = useState<NewsletterLaunchResult>();
  const [launchKey] = useState(newLaunchKey);
  const action = useAction();
  const zones = useMemo(() => [...new Set([deviceZone(), draft.timezone, ...commonZones])], [draft.timezone]);
  // The first time this step opens, schedule in the sender's own time zone unless one was chosen.
  const zoneSet = useRef(false);
  useEffect(() => {
    if (zoneSet.current || locked || draft.timezone !== 'UTC' || draft.sendAt) return;
    zoneSet.current = true;
    if (deviceZone() !== 'UTC') change({ timezone: deviceZone() }, true);
  }, [change, draft.sendAt, draft.timezone, locked]);

  function setWhen(nextWall: string, zone = draft.timezone) {
    setWall(nextWall);
    change({ sendAt: nextWall ? zonedToUtc(nextWall, zone) : null, timezone: zone });
  }

  async function launch() {
    await flush();
    const path = `/studio/newsletters/${draft.id}`;
    try {
      const launched = await api<NewsletterLaunchResult>(path + '/launch', 'POST', { version: currentVersion(), idempotencyKey: launchKey });
      setResult(launched);
      onLaunched(launched.draft);
    } catch (error) {
      const latest = await api<NewsletterDraft>(path).catch(() => null);
      if (!latest || latest.status === 'draft') throw error;
      onLaunched(latest);
    }
  }

  if (locked) return <div className="ov-stack"><Panel title={draftStatusLabel[draft.status]}>
    <Text>{draft.status === 'scheduled' && draft.sendAt
      ? `Scheduled for ${new Intl.DateTimeFormat('en-GB', { dateStyle: 'full', timeStyle: 'short', timeZone: draft.timezone }).format(new Date(draft.sendAt))} (${draft.timezone}).`
      : draft.status === 'sending' ? (draft.samplePercent ? 'Check the timed test below for sample and remainder progress.' : 'The newsletter engine is sending this newsletter now.') : draft.status === 'sent' ? 'This newsletter has been sent.' : `Status: ${draftStatusLabel[draft.status]}.`}</Text>
    {result && ['sending', 'scheduled', 'sent'].includes(draft.status) ? <Banner status="success" title={result.duplicate ? 'This launch had already gone through' : draft.sendMode === 'now' ? 'Newsletter launched' : 'Newsletter scheduled'}
      description={preview ? 'Developer preview: the newsletter engine is simulated, so nothing is delivered.' : draft.excludedListIds.length || draft.samplePercent
        ? 'The filtered audience was saved at launch. Consent and suppression are checked again at delivery.'
        : 'Recipients are refreshed from your lists just before sending, and consent and suppression are checked again for each address.'} /> : null}
    {draft.nextEditionId ? <NextLink href={`/marketing/emails/drafts/${draft.nextEditionId}`}>Edit the next edition</NextLink> : null}
    {draft.publicArchive && !preview ? <span>Public sharing was requested. The archive requires a completed campaign with at least one recorded send. <NextLink prefetch={false} target="_blank" rel="noopener noreferrer" href="/archive">Open public archive</NextLink></span> : null}
    {draft.engineCampaignId ? <span><Button icon={<ExternalLink size={15} />} label={draft.samplePercent ? "Open sample report" : "Open delivery and reports"} href={`/marketing/emails/${draft.engineCampaignId}`} /></span> : null}
  </Panel>
    {draft.subjectB !== null && draft.engineCampaignId ? <ExperimentResults draft={draft} reload={async () => onLaunched({ ...await api<NewsletterDraft>(`/studio/newsletters/${draft.id}`), step: 'send' })} /> : null}
  </div>;

  const blocking = review.data?.blocking ?? 0;
  const scheduleLabel = draft.sendMode === 'now' ? 'Send now' : 'Schedule';
  return <div className="ov-stack">
    <Panel title="When to send" description="A launched newsletter cannot be edited; duplicate it to change and resend.">
      <div className="ov-studio-choice" role="radiogroup" aria-label="When to send">
        {([['schedule', 'Schedule', 'Pick a date and time in a time zone.', <Timer key="t" size={16} />], ['now', 'Send now', draft.samplePercent ? 'Start the sample campaign as soon as you launch.' : 'Start sending to everyone eligible as soon as you launch.', <Send key="s" size={16} />]] as const)
          .map(([value, label, help, icon]) => <button key={value} type="button" role="radio" aria-checked={draft.sendMode === value} className="ov-studio-choice-item"
            onClick={() => change({ sendMode: value }, true)}>
            <strong className="ov-actions">{icon}{label}</strong><span className="ov-studio-card-meta">{help}</span>
          </button>)}
      </div>
      {draft.sendMode === 'schedule' ? <div className="ov-form-grid">
        <label className="ov-newsletter-field">
          <span>Send date and time</span>
          <input type="datetime-local" value={wall} onChange={event => setWhen(event.target.value)} aria-describedby="ov-newsletter-when-help" />
          <span id="ov-newsletter-when-help" className="ov-newsletter-help">In the time zone you choose{draft.sendAt ? ` · ${new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(draft.sendAt))} on this device` : ''}.</span>
        </label>
        <Selector label="Time zone" value={draft.timezone} hasSearch options={zones.map(zone => ({ value: zone, label: zone.replace(/_/g, ' ') }))}
          onChange={zone => { if (zone) setWhen(wall, zone); }} />
      </div> : null}
      <Selector label="Prepare the next edition" value={String(draft.repeatWeeks)}
        options={[{ value: '0', label: 'One edition only' }, { value: '1', label: 'Weekly' }, { value: '2', label: 'Every two weeks' }, { value: '4', label: 'Every four weeks' }]}
        onChange={value => change({ repeatWeeks: Number(value) as NewsletterDraft['repeatWeeks'] }, true)} />
      {draft.repeatWeeks ? <Text type="supporting" color="secondary">Launching prepares a draft with the same design and audience, one interval ahead in your time zone. Review and approve each edition separately. Public sharing starts off.</Text> : null}
    </Panel>
    <Panel title="Ready to launch?" action={<Button size="sm" icon={<RefreshCw size={14} />} label="Run checks again" onClick={() => void flush().catch(() => undefined).then(() => setRevision(value => value + 1))} />}>
      {review.data ? <>
        <Banner status={blocking ? 'error' : 'info'}
          title={blocking ? `${blocking} check${blocking === 1 ? '' : 's'} must be fixed first` : `${draft.name}: ${draft.listIds.length} list${draft.listIds.length === 1 ? '' : 's'}, from ${review.data.sender.name}${review.data.sender.email ? ` <${review.data.sender.email}>` : ''}`}
          description={blocking ? 'Launch is disabled until every “Must fix” check passes.' : preview ? 'Developer preview: the newsletter engine is simulated, so nothing is delivered.' : 'The newsletter engine sends with tracking and an unsubscribe link; consent and suppression are checked again at delivery.'} />
        {blocking ? <ReviewList review={{ ...review.data, checks: review.data.checks.filter(check => check.status === 'fail') }} go={go} /> : null}
      </> : <AsyncState loading={review.loading} error={review.error} retry={review.refresh} />}
      {draft.samplePercent ? <Text type="supporting">The sample goes to {draft.samplePercent}% of eligible recipients, rounded down to two equal groups. After the sample finishes, the worker waits {draft.windowHours} h and sends the version with more tagged clicks to everyone still eligible from the original audience. A wins ties.</Text>
        : draft.subjectB !== null ? <Text type="supporting">Both versions share one campaign. Each recipient sees one version. {draft.publicArchive ? 'The archive shows A.' : ''}</Text> : null}
      {draft.publicArchive ? <Banner status="warning" title={preview ? 'Public sharing simulated in preview' : 'Public after sending finishes and at least one send is recorded'} /> : null}
      {draft.excludedListIds.length ? <Text type="supporting" color="secondary">{draft.excludedListIds.length} list(s) excluded. The audience is fixed when you launch.</Text> : null}
      <Feedback error={action.error} />
      <div className="ov-actions">
        <Button variant="primary" icon={<Rocket size={15} />} label={scheduleLabel} isLoading={action.busy} isDisabled={!review.data || blocking > 0}
          onClick={() => draft.sendMode === 'now' ? setConfirming(true) : void action.run(launch)} />
        {!review.data || blocking > 0 ? <Text type="supporting" color="secondary">{review.data ? 'Fix the checks above to enable launching.' : 'Checking…'}</Text> : null}
      </div>
    </Panel>
    {confirming ? <ConfirmDialog title="Send this newsletter now?" destructive={false} busy={action.busy} actionLabel="Send now"
      description={draft.samplePercent ? `“${draft.name}” starts sending to the sample now. The winner goes to the remaining eligible recipients automatically after ${draft.windowHours} h.`
        : `“${draft.name}” starts sending to everyone eligible on the chosen lists straight away. This cannot be undone.`}
      onClose={() => setConfirming(false)} onConfirm={() => void action.run(async () => { await launch(); setConfirming(false); })} /> : null}
  </div>;
}

function PendingLaunch({ draft, load }: { draft: NewsletterDraft; load: () => Promise<void> }) {
  const [confirm, setConfirm] = useState(false);
  const { role } = useUser();
  const action = useAction();
  return <Panel title="Waiting for launch confirmation"
    description="The engine may already be sending this issue. Check the campaign report before sending another copy.">
    <div className="ov-actions">
      <Button label="Check launch status" onClick={() => void action.run(load)} isLoading={action.busy} />
      {role === 'admin' ? <Button label="Review unsent launch" onClick={() => setConfirm(true)} /> : null}
    </div>
    <Feedback error={action.error} />
    {confirm ? <ConfirmDialog title="Confirm this newsletter was never sent?" actionLabel="Confirm unsent"
      description="Check the engine logs first. After ten minutes you can unlock a stalled draft with no recorded sends or schedule. This decision is audited."
      busy={action.busy} onClose={() => setConfirm(false)} onConfirm={() => {
        setConfirm(false);
        void action.run(async () => {
          await api('/studio/deliverability/launches/' + draft.id + '/review', 'POST', { version: draft.version, confirmedUnsent: true });
          await load();
        });
      }} /> : null}
  </Panel>;
}
