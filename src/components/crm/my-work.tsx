'use client';

import '@/styles/crm.css';
import '@/styles/insights.css';
import '@/styles/workday.css';
import { ArrowUpRight, Building2, CalendarPlus, Handshake, Inbox, ListTodo, Phone, Plus, UserPlus, UsersRound } from 'lucide-react';
import NextLink from '@/components/intent-link';
import { useEffect, useState, useSyncExternalStore } from 'react';
import { Avatar } from '@astryxdesign/core/Avatar';
import { Button } from '@astryxdesign/core/Button';
import { SegmentedControl, SegmentedControlItem } from '@astryxdesign/core/SegmentedControl';
import { Text } from '@astryxdesign/core/Text';
import { useToast } from '@astryxdesign/core/Toast';
import type { CrmTask, Deal, DealPage, MyWork, MyWorkStage, Pipeline } from '@/contracts/crm';
import { leadStatusLabels, taskTypeLabels } from '@/contracts/crm';
import { useSearchParams } from 'next/navigation';
import { FollowUps } from './follow-ups';
import dynamic from 'next/dynamic';
import { useResource } from '../client';
import { BarList } from '../insights/charts';
import { useUser } from '../shell';
import { AsyncState, Empty, PageHeader, Pager, Panel, SkeletonRows, SlideDrawer, StatusBadge } from '../ui';
import { ActivityLogger, ContactPicker, DealDrawer, RescheduleMenu, TaskDrawer, TaskLine, dateTime, followUpDefaults, money, relative, shortDate } from './common';
import type { RecordOption, TaskDefaults } from './common';

const CompanyForm = dynamic(() => import('../audience').then(module => module.CompanyForm));
const ContactForm = dynamic(() => import('../audience').then(module => module.ContactForm));

const todayLabel = () => new Intl.DateTimeFormat('en-GB', { weekday: 'long', day: 'numeric', month: 'long' }).format(new Date());
const watchDate = (change: () => void) => {
  const timer = setInterval(change, 60_000);
  return () => clearInterval(timer);
};
const dealCount = (count: number) => count.toLocaleString('en-GB') + (count === 1 ? ' deal' : ' deals');
type Plan = (defaults: TaskDefaults) => void;
const followDeal = (deal: Deal) => followUpDefaults({
  title: `Follow up on ${deal.name}`, dealId: deal.id, dealName: deal.name, contactId: deal.contactId, contactName: deal.contactName,
});

function Summary({ data, canEdit, onPipeline }: { data: MyWork; canEdit: boolean; onPipeline: () => void }) {
  const { kpis, currency } = data;
  const linked = kpis.unreadThreads !== null;
  const metrics = [
    { title: 'Tasks due', value: kpis.tasksToday + kpis.tasksOverdue, hint: kpis.tasksOverdue ? `${kpis.tasksOverdue} overdue` : 'By the end of today', urgent: !!kpis.tasksOverdue, href: '/sales/tasks?view=due', icon: ListTodo },
    { title: 'New leads', value: kpis.newLeads, hint: 'Assigned to you', href: '/crm/leads?owner=me&status=new', icon: UserPlus },
    { title: 'Open pipeline', value: money(kpis.openPipeline, currency), hint: `${dealCount(kpis.currencyDeals)} in ${currency}`, onClick: onPipeline, icon: Handshake },
    { title: 'Unread threads', value: kpis.unreadThreads ?? '—', hint: linked ? 'Across your inboxes' : canEdit ? 'Connect a mailbox' : 'No mailbox linked', href: linked ? '/sales/inbox?unread=true' : '/settings/mailboxes', icon: Inbox },
  ];
  return <section aria-label="My numbers" className="ov-day-metrics">
    {metrics.map(({ title, icon: Icon, value, hint, urgent, href, onClick }) => {
      const content = <>
        <span><Icon size={16} aria-hidden="true" />{title}{canEdit ? <ArrowUpRight size={14} aria-hidden="true" /> : null}</span>
        <strong>{value.toLocaleString('en-GB')}</strong>
        <small className={urgent ? 'ov-crm-overdue' : undefined}>{hint}</small>
      </>;
      if (!canEdit) return <div key={title}>{content}</div>;
      return href ? <NextLink key={title} href={href}>{content}</NextLink> : <button key={title} type="button" onClick={onClick}>{content}</button>;
    })}
  </section>;
}

function Agenda({ data, refresh, onEdit, onNew }: { data: MyWork; refresh: () => void; onEdit?: (task: CrmTask) => void; onNew: () => void }) {
  const [range, setRange] = useState('due');
  const due = range === 'due';
  const rows = due ? data.priorities : data.upcoming;
  const overdue = rows.filter(task => task.overdue).map(task => task.id);
  const hasMore = due && rows.length < data.kpis.tasksOverdue + data.kpis.tasksToday;
  return <Panel title="My tasks" action={onEdit ? <NextLink href="/sales/tasks">All tasks</NextLink> : undefined}>
    <div className="ov-actions ov-actions--between">
      <SegmentedControl label="Task dates" size="sm" value={range} onChange={setRange}>
        <SegmentedControlItem value="due" label="Today" />
        <SegmentedControlItem value="later" label="Next 7 days" />
      </SegmentedControl>
      {onEdit && overdue.length > 1 ? <RescheduleMenu taskIds={overdue} label={`Move ${overdue.length} overdue`} onDone={refresh} /> : null}
    </div>
    {hasMore || (!due && rows.length === 8) ? <Text type="supporting" color="secondary">Showing the first {rows.length} tasks by due date.</Text> : null}
    {rows.length ? <ul className="ov-day-agenda">{rows.map(task => <li key={task.id}>
      {onEdit ? <>
        <TaskLine task={task} onChanged={refresh} onEdit={onEdit} />
        <div className="ov-day-links">
          <span>
            {task.dealId ? <NextLink href={`/sales/deals/${task.dealId}`}>{task.dealName || 'Deal'}</NextLink> : null}
            {task.contactId ? <NextLink href={`/crm/contacts/${task.contactId}`}>{task.contactName || 'Contact'}</NextLink> : null}
            {task.companyId ? <NextLink href={`/crm/companies/${task.companyId}`}>{task.companyName || 'Company'}</NextLink> : null}
          </span>
          <RescheduleMenu taskIds={[task.id]} label="Reschedule" onDone={refresh} />
        </div>
      </> : <><Text weight="medium">{task.title}</Text><Text type="supporting" color="secondary">{taskTypeLabels[task.type]} · {dateTime(task.dueAt)}</Text></>}
    </li>)}</ul> : <Empty title={due ? "You're clear for today" : 'Nothing scheduled in the next seven days'}
      action={onEdit ? <Button size="sm" label="Plan a follow-up" onClick={onNew} /> : undefined} />}
  </Panel>;
}

function WaitingLeads({ data, plan }: { data: MyWork; plan?: Plan }) {
  return <Panel title="Leads waiting on you" action={plan ? <NextLink href="/crm/leads?owner=me">All my leads</NextLink> : undefined}>
    {data.leads.length ? <ul className="ov-day-list">{data.leads.map(lead => <li key={lead.contactId}>
      <span aria-hidden="true"><Avatar tooltip={false} name={lead.name} size={32} /></span>
      <div>
        <span className="ov-actions">
          {plan ? <NextLink href={`/crm/contacts/${lead.contactId}`}>{lead.name}</NextLink> : <strong>{lead.name}</strong>}
          <StatusBadge label={leadStatusLabels[lead.status]} tone={lead.status === 'new' ? 'info' : 'neutral'} />
        </span>
        <small>{[lead.company, lead.sourceLabel, lead.sourceDetail].filter(Boolean).join(' · ')}</small>
        {lead.nextAction || lead.nextActionAt ? <small className={lead.nextActionOverdue ? 'ov-crm-overdue' : undefined}>
          {lead.nextActionOverdue ? 'Overdue · ' : ''}{lead.nextAction || 'Next action'}{lead.nextActionAt ? ` · ${dateTime(lead.nextActionAt)}` : ''}
        </small> : <small>No next action set</small>}
      </div>
      {plan ? <Button label={`Plan a task for ${lead.name}`} isIconOnly variant="ghost" icon={<CalendarPlus size={17} />}
        onClick={() => plan(followUpDefaults({ contactId: lead.contactId, contactName: lead.name, title: `Follow up with ${lead.name}` }))} /> : null}
    </li>)}</ul> : <Empty title="No leads waiting" description="New and working leads assigned to you appear here." />}
  </Panel>;
}

function PipelineSummary({ data, show, create }: { data: MyWork; show?: (stage: MyWorkStage) => void; create: () => void }) {
  const { pipeline, currency, kpis } = data;
  return <Panel title="My pipeline" description={pipeline ? `${pipeline.name} · ${currency}` : undefined} action={show ? <NextLink href="/sales">Board</NextLink> : undefined}>
    {pipeline?.stages.some(stage => stage.count) ? <div className="ov-day-chart">
      <BarList legend={{ outer: 'Open value', inner: 'Weighted estimate' }} rows={pipeline.stages.map(stage => ({
        key: stage.stageId, label: stage.name, detail: dealCount(stage.count), value: stage.total, inner: stage.weighted,
        display: <>{money(stage.total, currency)}<small>{money(stage.weighted, currency)} weighted</small></>,
        onSelect: show && stage.count ? () => show(stage) : undefined,
      }))} />
    </div> : <Empty title="No open deals in this pipeline" action={show ? <Button size="sm" label="Create a deal" onClick={create} /> : undefined} />}
    {kpis.openDeals ? <div className="ov-day-estimate">
      <span>All pipelines · {currency}<small>Weighted by win probability</small></span>
      <strong>≈ {money(kpis.weightedPipeline, currency)}</strong>
      {kpis.openDeals > kpis.currencyDeals ? <small>Excludes {dealCount(kpis.openDeals - kpis.currencyDeals)} in other currencies.</small> : null}
    </div> : null}
  </Panel>;
}

function DealList({ deals, plan, risk }: { deals: Deal[]; plan?: Plan; risk?: boolean }) {
  return <ul className="ov-day-list">{deals.map(deal => <li key={deal.id}>
    <div>
      {plan ? <NextLink href={`/sales/deals/${deal.id}`}>{deal.name}</NextLink> : <strong>{deal.name}</strong>}
      <small>{[deal.stageName, risk ? (deal.lastActivityAt ? relative(deal.lastActivityAt) : '') : deal.contactName, !risk && deal.expectedCloseDate ? `Closes ${shortDate(deal.expectedCloseDate)}` : ''].filter(Boolean).join(' · ')}</small>
      {risk ? <small className="ov-crm-overdue">{deal.healthReasons.join(' · ')}</small> : <small>{deal.openTasks} open {deal.openTasks === 1 ? 'task' : 'tasks'}</small>}
    </div>
    <strong>{money(deal.amount, deal.currency)}</strong>
    {plan ? <Button variant="ghost" label={`Plan a task for ${deal.name}`} isIconOnly icon={<CalendarPlus size={17} />} onClick={() => plan(followDeal(deal))} /> : null}
  </li>)}</ul>;
}

function PipelineDeals({ currency, stage, plan, close }: { currency: string; stage?: MyWorkStage; plan: Plan; close: () => void }) {
  const [page, setPage] = useState(1);
  const query = new URLSearchParams({ status: 'open', ownerId: 'me', currency, sort: 'amount', dir: 'desc', page: String(page), limit: '20' });
  if (stage) query.set('stageId', stage.stageId);
  const { data, loading, error, refresh } = useResource<DealPage>(`/sales/deals?${query}`);
  return <SlideDrawer title={stage?.name ?? 'My open pipeline'} subtitle={`Open deals you own · ${currency}${data ? ' · ' + dealCount(data.total) : ''}`} onClose={close}>
    {!data ? <AsyncState loading={loading} error={error} retry={refresh} /> : data.items.length ? <>
      <DealList deals={data.items} plan={plan} />
      <Pager page={data.page} limit={data.limit} total={data.total} onPage={setPage} />
    </> : <Empty title="No matching open deals" description="The pipeline may have changed since you opened this page." />}
  </SlideDrawer>;
}

type Drawer = 'choose' | 'contact' | 'company' | 'deal' | 'call' | { task?: CrmTask; defaults?: TaskDefaults } | { pipeline: true; stage?: MyWorkStage };

export function MyWorkPage() {
  const canEdit = useUser().role !== 'analyst';
  const { data, error, loading, refresh } = useResource<MyWork>('/crm/my-work');
  const reviewing = useSearchParams().get('review') === 'follow-ups';
  function review(enabled: boolean) {
    const url = new URL(window.location.href);
    if (enabled) url.searchParams.set('review', 'follow-ups');
    else url.searchParams.delete('review');
    window.history.replaceState(null, '', url);
  }
  const [drawer, setDrawer] = useState<Drawer | null>(null);
  const pipelines = useResource<{ items: Pipeline[] }>(drawer === 'deal' && canEdit ? '/sales/pipelines' : null);
  const toast = useToast();
  const close = () => setDrawer(null);
  const saved = () => { close(); refresh(); };
  const today = useSyncExternalStore(watchDate, todayLabel, () => '');
  const plan = canEdit ? (defaults: TaskDefaults) => setDrawer({ defaults }) : undefined;
  const newTask = () => setDrawer({});
  useEffect(() => {
    // Return from a meeting or leave this view open overnight without keeping a background poll running.
    const update = () => { if (!document.hidden) refresh(); };
    document.addEventListener('visibilitychange', update);
    const timer = window.setInterval(update, 300_000);
    return () => { document.removeEventListener('visibilitychange', update); clearInterval(timer); };
  }, [refresh]);

  const actions = canEdit ? <>
    <Button label="New task" icon={<ListTodo size={16} />} onClick={newTask} />
    <Button label="Quick add" variant="primary" icon={<Plus size={16} />} onClick={() => setDrawer('choose')} />
  </> : undefined;

  return <div className="ov-stack ov-day">
    <PageHeader title="My work" description={today} actions={actions} />
    {!data ? <Panel>{loading ? <SkeletonRows rows={5} columns={3} label="Loading my work" /> :
      <Empty title="My work could not load" description={error} action={<Button label="Try again" onClick={refresh} />} />}</Panel> : <>
      <Summary data={data} canEdit={canEdit} onPipeline={() => setDrawer({ pipeline: true })} />
      {canEdit && data.kpis.withoutTask > 0 ? <div className="ov-follow-up-banner">
        <CalendarPlus size={21} aria-hidden="true" />
        <div><strong>{dealCount(data.kpis.withoutTask)} {data.kpis.withoutTask === 1 ? 'has' : 'have'} no open task</strong>
          <span>Plan the next step for each deal, starting with the most urgent.</span></div>
        <Button label="Review deals" variant="primary" icon={<ArrowUpRight size={16} />} onClick={() => review(true)} />
      </div> : null}
      {canEdit && !data.hasData ? <Panel title="Get started" description="Add the people you work with and your first deal.">
        <div className="ov-actions">
          <Button label="Import contacts" icon={<UsersRound size={16} />} href="/crm" />
          <Button label="Create a deal" icon={<Handshake size={16} />} onClick={() => setDrawer('deal')} />
          <Button label="Connect a mailbox" icon={<Inbox size={16} />} href="/settings/mailboxes" />
        </div>
      </Panel> : null}
      <div className="ov-day-grid">
        <Agenda data={data} refresh={refresh} onEdit={canEdit ? task => setDrawer({ task }) : undefined} onNew={newTask} />
        <PipelineSummary data={data} show={canEdit ? stage => setDrawer({ pipeline: true, stage }) : undefined} create={() => setDrawer('deal')} />
        <WaitingLeads data={data} plan={plan} />
        <Panel title="Deals at risk" description="Up to six stalled, overdue or inactive deals.">
          {data.atRiskDeals.length ? <DealList deals={data.atRiskDeals} risk plan={plan} /> : <Empty title="No risks in this selection" />}
        </Panel>
      </div>
    </>}
    {canEdit && reviewing ? <FollowUps close={() => review(false)} changed={refresh} /> : null}
    {canEdit && drawer === 'choose' ? <SlideDrawer title="Quick add" onClose={close}>
      <div className="ov-crm-mywork-quick">
        <Button label="Add contact" icon={<UserPlus size={16} />} onClick={() => setDrawer('contact')} />
        <Button label="Add company" icon={<Building2 size={16} />} onClick={() => setDrawer('company')} />
        <Button label="New deal" icon={<Handshake size={16} />} onClick={() => setDrawer('deal')} />
        <Button label="New task" icon={<ListTodo size={16} />} onClick={newTask} />
        <Button label="Log a call" icon={<Phone size={16} />} onClick={() => setDrawer('call')} />
        <Button label="Book a meeting" icon={<CalendarPlus size={16} />} href="/sales/calendar" />
      </div>
    </SlideDrawer> : null}
    {canEdit && drawer === 'contact' ? <ContactForm drawer onClose={close} onDone={() => { toast({ body: 'Contact saved.', type: 'info' }); saved(); }} /> : null}
    {canEdit && drawer === 'company' ? <CompanyForm drawer onClose={close} onDone={() => { toast({ body: 'Company saved.', type: 'info' }); saved(); }} /> : null}
    {canEdit && drawer === 'deal' ? pipelines.data?.items.length
      ? <DealDrawer pipelines={pipelines.data.items} onClose={close} onCreated={saved} />
      : <SlideDrawer title="New deal" onClose={close}>
          {pipelines.data ? <Empty title="No pipelines available" description="Ask your administrator to set up a pipeline first." />
            : <AsyncState loading={pipelines.loading} error={pipelines.error} retry={pipelines.refresh} />}
        </SlideDrawer> : null}
    {canEdit && drawer && typeof drawer === 'object' && ('pipeline' in drawer
      ? data && plan ? <PipelineDeals currency={data.currency} stage={drawer.stage} plan={plan} close={saved} /> : null
      : <TaskDrawer task={drawer.task} defaults={drawer.defaults} onClose={close} onSaved={saved} />)}
    {canEdit && drawer === 'call' ? <LogCallDrawer onClose={close} onLogged={saved} /> : null}
  </div>;
}

/** Log a call: pick the contact, then record the outcome on their timeline. */
function LogCallDrawer({ onClose, onLogged }: { onClose: () => void; onLogged: () => void }) {
  const [contact, setContact] = useState<RecordOption | null>(null);
  return <SlideDrawer title="Log a call" subtitle="Choose who you spoke to, then record the outcome." onClose={onClose}>
    <div className="ov-stack-sm">
      <ContactPicker value={contact} onChange={setContact} isOptional={false} />
      {contact?.auxiliaryData?.id ? <ActivityLogger key={contact.auxiliaryData.id} contactId={contact.auxiliaryData.id} onLogged={onLogged} initialType="call" />
        : <Text type="supporting" color="secondary">Pick a contact to log the call against their timeline.</Text>}
    </div>
  </SlideDrawer>;
}
