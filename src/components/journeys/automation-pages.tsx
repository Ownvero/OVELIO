'use client';

import { Plus, Workflow as WorkflowIcon } from 'lucide-react';
import NextLink from '@/components/intent-link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useMemo, useState } from 'react';
import { Banner } from '@astryxdesign/core/Banner';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { DropdownMenu } from '@astryxdesign/core/DropdownMenu';
import { Heading } from '@astryxdesign/core/Heading';
import { Selector } from '@astryxdesign/core/Selector';
import { Text } from '@astryxdesign/core/Text';
import { TextInput } from '@astryxdesign/core/TextInput';
import type { Workflow } from '@/contracts';
import { NumberInput } from '@astryxdesign/core/NumberInput';
import type { AutomationSettings, Enrolment, FlowDetail, FlowSummary, FlowTemplate } from '@/contracts/journeys';
import { describeTrigger, enrolmentStatuses, flowTemplates } from '@/contracts/journeys';
import { api, date, number, useAction, useResource } from '../client';
import { useUser } from '../shell';
import { AsyncState, Empty, FormActions, Metric, PageHeader, Panel, StatusBadge } from '../ui';
import type { Tone } from '../ui';
import { EnrolmentTable } from './flow-builder';
import { EnrolmentDrawer, FlowDiagram } from './shared';

type Row = {
  key: string; flowId?: string; engine: 'Ownvero CRM' | 'Mautic'; name: string; description: string; href: string; status: string; statusLabel: string; tone: Tone;
  trigger: string; counts: FlowSummary['counts'] | null; lastRunAt: string | null; campaignName: string | null; campaignId: string | null; issue?: string;
};

const nativeStatus: Record<FlowSummary['status'], [string, string, Tone]> = {
  draft: ['draft', 'Draft', 'neutral'], published: ['live', 'Published', 'success'], paused: ['paused', 'Paused', 'warning'], archived: ['archived', 'Archived', 'neutral'],
};

function useCreateBlank() {
  const router = useRouter();
  const action = useAction();
  return {
    ...action,
    create: (input: { templateKey?: string; campaignId?: string | null; name?: string } = {}) => void action.run(async () => {
      const flow = await api<FlowDetail>('/journeys/flows', 'POST', { ...input, campaignId: input.campaignId || undefined });
      router.push(`/automations/flows/${flow.id}`);
    }),
  };
}

function WorkflowRow({ row }: { row: Row }) {
  const counts = row.counts;
  const runs = '/automations/runs?flow=' + row.flowId;
  return <li>
    <div className="ov-journeys-summary">
      <div className="ov-actions">
        <NextLink href={row.href} className="ov-journeys-row-link">{row.name}</NextLink>
        <StatusBadge label={row.statusLabel} tone={row.tone} />
      </div>
      <Text type="supporting" color="secondary">{row.engine} · {row.trigger}</Text>
      {row.campaignId ? <NextLink className="ov-journeys-campaign" href={`/marketing/campaigns/${row.campaignId}`}>{row.campaignName}</NextLink> : null}
      {row.issue ? <Text type="supporting" color="secondary">{row.issue}</Text> : null}
    </div>
    {counts ? <>
      <dl className="ov-journeys-counts">
        <div><dt>Enrolled</dt><dd>{number(counts.enrolled)}</dd></div>
        <div><dt>In progress</dt><dd>{number(counts.active + counts.waiting)}</dd></div>
        <div><dt>Completed</dt><dd>{number(counts.completed)}</dd></div>
        <div><dt>Failed</dt><dd>{counts.failed ? <NextLink href={runs + '&status=failed'} aria-label={`${counts.failed} failed runs for ${row.name}`}>{number(counts.failed)}</NextLink> : '0'}</dd></div>
      </dl>
      <div className="ov-journeys-runs">
        <Text type="supporting" color="secondary">{row.lastRunAt ? 'Last run ' + date(row.lastRunAt) : 'No runs yet'}</Text>
        <NextLink href={runs} aria-label={`Run history for ${row.name}`}>Run history</NextLink>
      </div>
    </> : <Text type="supporting" color="secondary">See enrolment in the journey’s contact list.</Text>}
  </li>;
}

export function WorkflowsList() {
  const native = useResource<{ items: FlowSummary[] }>('/journeys/flows');
  const archived = useResource<{ items: FlowSummary[] }>('/journeys/flows?status=archived');
  const engine = useResource<Workflow[]>('/workflows');
  const blank = useCreateBlank();
  const params = useSearchParams();
  const q = params.get('q') ?? '';
  const engineFilter = params.get('engine') ?? 'all';
  const status = params.get('status') ?? 'active';
  const filtered = !!q || engineFilter !== 'all' || status !== 'active';
  function filter(changes: Record<string, string>) {
    const next = new URLSearchParams(window.location.search);
    for (const [key, value] of Object.entries(changes)) {
      if (!value || (key === 'engine' && value === 'all') || (key === 'status' && value === 'active')) next.delete(key);
      else next.set(key, value);
    }
    window.history.replaceState(null, '', window.location.pathname + (next.size ? '?' + next : ''));
  }

  const rows = useMemo<Row[]>(() => {
    const flows = [...(native.data?.items ?? []), ...(archived.data?.items ?? [])].map(flow => {
      const [key, label, tone] = nativeStatus[flow.status];
      return {
        key: 'flow:' + flow.id, flowId: flow.id, engine: 'Ownvero CRM' as const, name: flow.name, description: flow.description, href: `/automations/flows/${flow.id}`,
        status: key, statusLabel: label + (flow.hasUnpublishedChanges && flow.status !== 'archived' ? ' · draft changes' : ''), tone,
        trigger: flow.triggers.length ? flow.triggers.map(describeTrigger).join(' · ') : 'Manual enrolment',
        counts: flow.counts, lastRunAt: flow.lastRunAt, campaignName: flow.campaignName, campaignId: flow.campaignId,
      };
    });
    const journeys = (engine.data ?? []).map(item => ({
      key: 'journey:' + item.id, engine: 'Mautic' as const, name: item.name, description: item.description ?? '', href: `/automations/journeys/${item.id}`,
      status: item.enabled ? 'live' : 'inactive', statusLabel: item.enabled ? 'Active' : 'Inactive', tone: (item.enabled ? 'success' : 'neutral') as Tone,
      trigger: item.formId ? 'Segment or lead form' : 'Segment membership', counts: null, lastRunAt: null, campaignName: null, campaignId: null,
      issue: item.editable === false ? item.readOnlyReason : undefined,
    }));
    const term = q.trim().toLowerCase();
    return [...flows, ...journeys]
      .filter(row => engineFilter === 'all' || row.engine === engineFilter)
      .filter(row => status === 'failed' ? row.status !== 'archived' && !!row.counts?.failed : status === 'active' || status === 'all' ? row.status !== 'archived' : row.status === status)
      .filter(row => !term || `${row.name} ${row.description} ${row.trigger} ${row.campaignName ?? ''}`.toLowerCase().includes(term));
  }, [native.data, archived.data, engine.data, q, engineFilter, status]);

  const totals = (native.data?.items ?? []).reduce((sum, flow) => ({
    live: sum.live + (flow.status === 'published' ? 1 : 0), running: sum.running + flow.counts.active + flow.counts.waiting,
    completed: sum.completed + flow.counts.completed, failed: sum.failed + flow.counts.failed,
  }), { live: 0, running: 0, completed: 0, failed: 0 });

  return <div className="ov-wide ov-journeys-page">
    <PageHeader title="Workflows" description="Track Ownvero CRM runs and manage workflows and Mautic journeys."
      actions={<DropdownMenu button={{ label: 'Create workflow', variant: 'primary', icon: <Plus size={16} aria-hidden="true" /> }} items={[
        { label: 'From a template', description: 'Onboarding, nurture, follow-up and more', href: '/automations/templates' },
        { label: 'Blank workflow', description: 'Start with an empty canvas', onClick: () => blank.create({ name: 'Untitled workflow' }) },
        { label: 'Segment journey (Mautic)', description: 'Runs in the audience engine on segment membership', href: '/automations/journeys/new' },
      ]} />} />
    {blank.error ? <Banner status="error" title={blank.error} /> : null}
    {native.data ? <section className="ov-metrics ov-journeys-totals" aria-label="Ownvero CRM workflows, excluding archived">
      <Metric flat label="Published workflows" value={totals.live} />
      <Metric flat label="In progress" value={totals.running} />
      <Metric flat label="Completed" value={totals.completed} />
      <Metric flat label="Failed" value={totals.failed} />
    </section> : null}
    <Panel>
      <div className="ov-stack-sm">
        <div className="ov-journeys-toolbar ov-journeys-search">
          <div className="ov-journeys-filter--wide ov-journeys-filter"><TextInput label="Search" value={q} hasClear startIcon="search" onChange={value => filter({ q: value })} placeholder="Name, trigger or campaign" /></div>
          <div className="ov-journeys-filter"><Selector label="Engine" value={engineFilter} onChange={value => filter({ engine: value ?? 'all' })}
            options={[{ value: 'all', label: 'All engines' }, { value: 'Ownvero CRM', label: 'Ownvero CRM workflows' }, { value: 'Mautic', label: 'Mautic journeys' }]} /></div>
          <div className="ov-journeys-filter"><Selector label="Status" value={status} onChange={value => filter({ status: value ?? 'active' })}
            options={[{ value: 'active', label: 'All but archived' }, { value: 'live', label: 'Published / active' }, { value: 'failed', label: 'Has failed runs' }, { value: 'draft', label: 'Draft' }, { value: 'paused', label: 'Paused' }, { value: 'inactive', label: 'Inactive (Mautic)' }, { value: 'archived', label: 'Archived' }]} /></div>
          {filtered ? <Button label="Clear filters" variant="ghost" size="sm" onClick={() => filter({ engine: 'all', status: 'active', q: '' })} /> : null}
        </div>
        {engine.error && engineFilter !== 'Ownvero CRM' ? <div className="ov-actions">
          <Banner status="warning" title="Mautic journeys could not be loaded" description={engine.error} />
          <Button label="Retry Mautic" onClick={engine.refresh} />
        </div> : null}
        {!native.data && engineFilter !== 'Mautic' ? <AsyncState loading={native.loading} error={native.error} retry={native.refresh} />
          : status === 'archived' && !archived.data ? <AsyncState loading={archived.loading} error={archived.error} retry={archived.refresh} />
          : rows.length ? <ul className="ov-journeys-list" aria-label="Workflows and journeys">{rows.map(row => <WorkflowRow key={row.key} row={row} />)}</ul>
          : engineFilter !== 'Ownvero CRM' && !engine.data ? <AsyncState loading={engine.loading} error={undefined} />
          : filtered ? <Empty title="No workflows match these filters" description="Try a different name, engine or status." />
          : <Empty title="No workflows yet" description="Start from a template to welcome new contacts, nurture leads or follow up on deals."
            action={<NextLink href="/automations/templates">Browse templates</NextLink>} />}
      </div>
    </Panel>
  </div>;
}

export function WorkflowTemplates() {
  const params = useSearchParams();
  const campaignId = params.get('campaign');
  const create = useCreateBlank();
  const [busyKey, setBusyKey] = useState<string>();
  const use = (template?: FlowTemplate) => {
    setBusyKey(template?.key ?? 'blank');
    create.create(template ? { templateKey: template.key, campaignId } : { name: 'Untitled workflow', campaignId });
  };
  return <div className="ov-wide ov-journeys-page">
    <PageHeader title="Workflow templates" description="Proven automations to start from. Each opens as a draft: pick your emails, check the triggers, then publish."
      back={{ href: '/automations', label: 'Workflows' }} />
    {create.error ? <Banner status="error" title={create.error} /> : null}
    <div className="ov-journeys-cards">
      {flowTemplates.map(template => <Card key={template.key}><div className="ov-journeys-card">
        <div className="ov-stack-sm">
          <div className="ov-actions ov-actions--between"><StatusBadge label={template.category} tone="info" /><Text type="supporting" color="secondary">{template.graph.nodes.length - 1} steps</Text></div>
          <Heading level={2}>{template.name}</Heading>
          <FlowDiagram graph={template.graph} label={`Diagram of the ${template.name} template`} />
        </div>
        <div className="ov-stack-sm">
          <Text color="secondary">{template.description}</Text>
          <Text type="supporting"><strong>Starts when:</strong> {template.triggers.map(describeTrigger).join(' · ')}</Text>
          <Text type="supporting"><strong>Outcome:</strong> {template.outcome}</Text>
        </div>
        <div><Button variant="primary" label="Use template" isLoading={create.busy && busyKey === template.key} isDisabled={create.busy} onClick={() => use(template)} /></div>
      </div></Card>)}
      <Card><div className="ov-journeys-card">
        <div className="ov-stack-sm"><StatusBadge label="Blank" /><Heading level={2}>Start from scratch</Heading>
          <div className="ov-journeys-diagram" style={{ display: 'grid', placeItems: 'center' }}><WorkflowIcon size={40} aria-hidden="true" /></div></div>
        <Text color="secondary">An empty canvas with just the start. Add triggers and drag steps in.</Text>
        <div><Button label="Blank workflow" isLoading={create.busy && busyKey === 'blank'} isDisabled={create.busy} onClick={() => use()} /></div>
      </div></Card>
    </div>
  </div>;
}

/** Workspace limit on workflow emails per contact per day (JRN-21). Administrators change it; everyone can see it. */
function EmailLimitPanel() {
  const user = useUser();
  const settings = useResource<AutomationSettings>('/journeys/settings');
  const action = useAction();
  const [form, setForm] = useState<AutomationSettings | null>(null);
  const [synced, setSynced] = useState<AutomationSettings>();
  if (settings.data && settings.data !== synced) { setSynced(settings.data); setForm(settings.data); }
  const admin = user.role === 'admin';
  return <Panel title="Workflow email limit" description="Caps the marketing emails one contact receives from all workflows in a UTC day. Held or skipped emails are logged in each run.">
    {!form ? <AsyncState loading={settings.loading} error={settings.error} retry={settings.refresh} /> : <form className="ov-stack-sm" onSubmit={event => {
      event.preventDefault();
      void action.run(async () => { await api('/journeys/settings', 'PATCH', form); settings.refresh(); }, 'Email limit saved.');
    }}>
      <fieldset disabled={!admin} className="ov-form-grid" style={{ border: 0, padding: 0, margin: 0, minWidth: 0 }}>
        <NumberInput label="Emails per contact per day" isOptional min={1} max={50} isIntegerOnly value={form.maxFlowEmailsPerContactPerDay}
          description="Leave empty for no limit." onChange={value => setForm({ ...form, maxFlowEmailsPerContactPerDay: value || null })} />
        <Selector label="When a contact reaches it" value={form.emailCapAction} isDisabled={!admin || !form.maxFlowEmailsPerContactPerDay}
          options={[{ value: 'wait', label: 'Hold the email until the next day' }, { value: 'skip', label: 'Skip the email and continue' }]}
          onChange={value => setForm({ ...form, emailCapAction: value === 'skip' ? 'skip' : 'wait' })} />
      </fieldset>
      {action.error ? <Banner status="error" title={action.error} /> : null}
      {admin ? <FormActions><Button type="submit" variant="primary" label="Save email limit" isLoading={action.busy} /></FormActions>
        : <Text type="supporting" color="secondary">Only an administrator can change this limit.</Text>}
    </form>}
  </Panel>;
}

export function RunHistory() {
  const params = useSearchParams();
  const [status, setStatus] = useState(params.get('status') ?? 'all');
  const [flowId, setFlowId] = useState(params.get('flow') ?? 'all');
  const [contact, setContact] = useState('');
  const [open, setOpen] = useState<string>();
  const flows = useResource<{ items: FlowSummary[] }>('/journeys/flows');
  const query = new URLSearchParams({ limit: '300' });
  if (status !== 'all') query.set('status', status);
  if (flowId !== 'all') query.set('flowId', flowId);
  const list = useResource<{ items: Enrolment[] }>(`/journeys/enrolments?${query}`);
  const running = list.data?.items.some(item => item.status === 'active' || item.status === 'waiting');
  useEffect(() => {
    if (!running) return;
    const timer = setInterval(list.refresh, 5000);
    return () => clearInterval(timer);
  }, [running, list.refresh]);
  const term = contact.trim().toLowerCase();
  const items = (list.data?.items ?? []).filter(item => !term || `${item.contactName ?? ''} ${item.contactEmail ?? ''}`.toLowerCase().includes(term));
  const count = (state: string) => (list.data?.items ?? []).filter(item => item.status === state).length;
  return <div className="ov-wide ov-journeys-page">
    <PageHeader title="Run history" description="Every contact’s path through every workflow: what ran, what was skipped and why, and what failed." />
    <div className="ov-metrics">
      <Metric label="Running" value={count('active')} />
      <Metric label="Waiting" value={count('waiting')} />
      <Metric label="Completed" value={count('completed')} />
      <Metric label="Failed" value={count('failed')} hint={count('failed') ? 'Open a run to see the reason and retry' : undefined} />
    </div>
    <Panel>
      <div className="ov-stack-sm">
        <div className="ov-journeys-toolbar">
          <div className="ov-journeys-filter"><Selector label="Status" value={status} onChange={value => setStatus(value ?? 'all')}
            options={[{ value: 'all', label: 'All statuses' }, ...enrolmentStatuses.map(item => ({ value: item, label: item[0].toUpperCase() + item.slice(1) }))]} /></div>
          <div className="ov-journeys-filter--wide ov-journeys-filter"><Selector label="Workflow" value={flowId} onChange={value => setFlowId(value ?? 'all')} isLoading={flows.loading}
            options={[{ value: 'all', label: 'All workflows' }, ...(flows.data?.items ?? []).map(flow => ({ value: flow.id, label: flow.name }))]} /></div>
          <div className="ov-journeys-filter--wide ov-journeys-filter"><TextInput label="Contact" value={contact} onChange={setContact} placeholder="Name or email" /></div>
        </div>
        {!list.data ? <AsyncState loading={list.loading} error={list.error} retry={list.refresh} />
          : items.length ? <EnrolmentTable items={items} onOpen={setOpen} showFlow />
            : <Empty title="No runs match" description="Runs appear here as soon as a published workflow enrols someone." />}
      </div>
    </Panel>
    <EmailLimitPanel />
    {open ? <EnrolmentDrawer id={open} onClose={() => setOpen(undefined)} onChanged={list.refresh} /> : null}
  </div>;
}
