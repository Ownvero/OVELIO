'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Button } from '@astryxdesign/core/Button';
import { Selector } from '@astryxdesign/core/Selector';
import { NumberInput } from '@astryxdesign/core/NumberInput';
import { TextInput } from '@astryxdesign/core/TextInput';
import { Text } from '@astryxdesign/core/Text';
import { stages, type Client, type Portfolio } from '@/contracts/agency';
import { BriefcaseBusiness, CalendarClock, FolderKanban, Megaphone } from 'lucide-react';
import { api, date, useAction, useResource } from '../client';
import IntentLink from '../intent-link';
import { cash } from '../revenue/common';
import { AsyncState, Empty, Feedback, FilterRow, FormActions, KpiTile, Modal, PageHeader, Pager, Panel, Rows, StatusBadge, Tabs } from '../ui';

const options = (items: readonly string[]) => items.map(value => ({ label: value, value }));
const tabs = ['Clients','Capacity','Financials'] as const;
const url = (client: Client) => '/agency?client=' + client.id;

export function PortfolioView() {
  const resource = useResource<Portfolio>('/agency');
  const [adding, setAdding] = useState(false);
  const [view, setView] = useState<typeof tabs[number]>('Clients');
  const data = resource.data;
  const current = (data?.clients ?? []).filter(c => c.stage !== 'Archived');
  const sum = (key: 'projects' | 'campaigns' | 'overdue') => current.reduce((n,c) => n + c[key], 0);
  return <div className="ov-stack">
    <PageHeader title="Agency" description="Plan client work, review capacity and track service margins."
      actions={data?.admin && <><IntentLink href="/agency/media">Social &amp; ads</IntentLink>
        <IntentLink href="/settings/workspaces">Workspace links</IntentLink>
        <Button label="Add client" variant="primary" onClick={() => setAdding(true)} /></>} />
    {!data ? <AsyncState loading={resource.loading} error={resource.error} retry={resource.refresh} /> : <>
      <div className="ov-metrics">
        <KpiTile label="Clients" value={current.length} hint="Excludes archived" icon={<BriefcaseBusiness size={17} aria-hidden />} />
        <KpiTile label="Projects" value={sum('projects')} hint="With open work" icon={<FolderKanban size={17} aria-hidden />} />
        <KpiTile label="Campaigns" value={sum('campaigns')} hint="In delivery" icon={<Megaphone size={17} aria-hidden />} />
        <KpiTile label="Overdue" value={sum('overdue')} hint="Open items" icon={<CalendarClock size={17} aria-hidden />} />
      </div>
      {data.admin && <Tabs label="Agency views" items={tabs} value={view} onChange={setView} />}
      {data.admin && view === 'Capacity' ? <Capacity data={data.workload} refresh={resource.refresh} /> :
        data.admin && view === 'Financials' ? <Financials clients={data.clients.filter(c => c.finances)} /> :
        <Directory clients={data.clients} admin={data.admin} />}
      {adding && data.admin && <NewClient links={data.links} close={() => setAdding(false)} />}
    </>}
  </div>;
}

function NewClient({ links, close }: { links: Portfolio['links']; close: () => void }) {
  const [name,setName] = useState('');
  const [stage,setStage] = useState('Onboarding');
  const [link,setLink] = useState('none');
  const [currency,setCurrency] = useState('GBP');
  const action = useAction();
  const router = useRouter();
  return <Modal title="Add client" onClose={close}>
    <form className="ov-stack-sm" onSubmit={event => {
      event.preventDefault();
      void action.run(async () => {
        const saved = await api<{ id: string }>('/agency','POST',{ name, currency, stage, link: link === 'none' ? undefined : link });
        router.push('/agency?client=' + saved.id);
      });
    }}>
      <TextInput label="Client name" value={name} onChange={setName} isRequired />
      <Selector label="Starting stage" options={options(['Lead','Onboarding','Active'])} value={stage} onChange={v => setStage(v ?? stage)} />
      <TextInput label="Service currency" description="Use a three-letter code. You cannot change currency later." value={currency} onChange={setCurrency} isRequired />
      {links.length > 0 && <Selector label="Personal shortcut" options={[{ value: 'none', label: 'No shortcut' },
        ...links.map(l => ({ value: l.id, label: l.label + ' · ' + l.origin }))]} value={link} onChange={v => setLink(v ?? 'none')} />}
      <Text type="supporting" color="secondary">This creates a private delivery record here. Each client installation keeps its own sign-in and data.</Text>
      <Feedback error={action.error} />
      <FormActions><Button label="Create client" type="submit" variant="primary" isLoading={action.busy} /></FormActions>
    </form>
  </Modal>;
}

function Directory({ clients, admin }: { clients: Client[]; admin: boolean }) {
  const [search,setSearch] = useState('');
  const [stage,setStage] = useState('Current');
  const [page,setPage] = useState(1);
  const filtered = clients.filter(c => (stage === 'Current' ? c.stage !== 'Archived' : c.stage === stage) &&
    c.name.toLowerCase().includes(search.trim().toLowerCase()));
  return <Panel title="Client portfolio" description="Overdue work first, followed by the next due date.">
    {clients.length ? <>
      <FilterRow>
        <TextInput label="Find a client" value={search} onChange={v => { setSearch(v); setPage(1); }} />
        <Selector label="Lifecycle" options={options(['Current',...stages])} value={stage} onChange={v => { setStage(v ?? 'Current'); setPage(1); }} />
      </FilterRow>
      {filtered.length ? <Rows>{filtered.slice((page-1)*12,page*12).map(c => <li key={c.id}>
        <span><IntentLink href={url(c)}>{c.name}</IntentLink>
          <Text type="supporting" color="secondary">{c.stage} · {c.open} open{c.next ? ' · Due ' + date(c.next) : ''}{c.renewal ? ' · Renewal ' + date(c.renewal) : ''}</Text>
        </span>
        {c.overdue > 0 && <StatusBadge label={c.overdue + ' overdue'} tone="error" />}
        <StatusBadge label={c.health ?? c.access} tone={c.health === 'Healthy' ? 'success' : c.health && c.health !== 'Unrated' ? 'warning' : 'neutral'} />
      </li>)}</Rows> : <Empty title="No matching clients" description="Try a different name or lifecycle stage." />}
      <Pager page={page} total={filtered.length} limit={12} onPage={setPage} />
    </> : <Empty title={admin ? 'Add your first client' : 'No clients assigned'} description={admin
      ? 'Choose Add client to set up a delivery plan and assign your team.' : 'A client owner can assign you to work here.'} />}
  </Panel>;
}

function Capacity({ data, refresh }: { data: Portfolio['workload']; refresh: () => void }) {
  const [person,setPerson] = useState<string>();
  const [minutes,setMinutes] = useState(0);
  const action = useAction();
  return <Panel title="Team capacity" description="Your clients only. Remaining estimates due in the next seven days include overdue work. Logged time covers the past seven days.">
    <Rows>{data.map(p => <li key={p.id}>
      <span>{p.name}<Text type="supporting" color="secondary">{p.tasks} due · {p.planned} min planned · {p.minutes} min logged</Text></span>
      {p.capacity !== null && <StatusBadge tone={p.capacity < p.planned ? 'warning' : 'success'}
        label={Math.abs(p.capacity-p.planned) + (p.capacity < p.planned ? ' min over capacity' : ' min free')} />}
      <Button size="sm" label={p.capacity === null ? 'Set capacity' : 'Edit capacity'} onClick={() => { setPerson(p.id); setMinutes(p.capacity ?? 0); }} />
    </li>)}</Rows>
    {person && <Modal title="Weekly capacity" onClose={() => setPerson(undefined)}>
      <NumberInput label="Available minutes per week" value={minutes} min={0} max={10080} onChange={v => setMinutes(v ?? 0)} />
      <Feedback error={action.error} />
      <Button label="Save capacity" variant="primary" isLoading={action.busy} onClick={() => void action.run(async () => {
        await api('/agency/capacity','POST',{ user: person, minutes }); setPerson(undefined); refresh();
      },'Capacity saved.')} />
    </Modal>}
  </Panel>;
}

function Financials({ clients }: { clients: Client[] }) {
  if (!clients.length) return <Empty title="No owned clients" description="The owner sees financials once a client is added." />;
  return <div className="ov-stack">{Array.from(new Set(clients.map(c => c.currency))).sort().map(currency => {
    const group = clients.filter(c => c.currency === currency).sort((a,b) => b.finances!.net-a.finances!.net);
    const total = (key: 'net'|'profit'|'outstanding') => group.reduce((n,c) => n + c.finances![key],0);
    const net = total('net');
    return <Panel key={currency} title={'Services · ' + currency} description="All linked invoices for your clients, including archived accounts. Shares use net receipts after refunds and proportional tax.">
      <Text>Net receipts {cash(net,currency)} · Gross profit {cash(total('profit'),currency)} · Outstanding {cash(total('outstanding'),currency)}</Text>
      <Rows>{group.map(c => <li key={c.id}>
        <span><IntentLink href={url(c)}>{c.name}</IntentLink><Text type="supporting" color="secondary">{cash(c.finances!.net,currency)} net
          {net > 0 ? ' · ' + (100*c.finances!.net/net).toFixed(1) + '% of receipts' : ''}</Text></span>
        <span>{cash(c.finances!.profit,currency)} profit</span>
      </li>)}</Rows>
    </Panel>;
  })}</div>;
}
