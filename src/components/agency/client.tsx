'use client';

import { useState } from 'react';
import { Button } from '@astryxdesign/core/Button';
import { Text } from '@astryxdesign/core/Text';
import { Selector } from '@astryxdesign/core/Selector';
import type { ClientBoard, Task } from '@/contracts/agency';
import { useUser } from '../shell';
import { date, useResource } from '../client';
import { cash } from '../revenue/common';
import { AsyncState, Empty, PageHeader, Panel, Rows, StatusBadge, Tabs } from '../ui';
import { ClientForm, type Change } from './form';

const views = ['Work', 'Team', 'Costs', 'Activity'] as const;

export function ClientView({ id }: { id: string }) {
  const resource = useResource<ClientBoard>('/agency/' + id);
  const [editing, setEditing] = useState<Change>();
  const [view, setView] = useState<typeof views[number]>('Work');
  const board = resource.data;
  if (!board) return <div className="ov-stack">
    <PageHeader title="Client" back={{ href: '/agency', label: 'Agency' }} />
    <AsyncState loading={resource.loading} error={resource.error} retry={resource.refresh} />
  </div>;
  const client = board.client;
  const owner = client.access === 'owner';
  const archived = client.stage === 'Archived';
  const editable = owner && !archived && client.stage !== 'Paused';
  return <div className="ov-stack" style={{ overflowWrap: 'anywhere' }}>
    <PageHeader title={client.name} back={{ href: '/agency', label: 'Agency' }}
      description={[client.stage, client.health, client.renewal && 'Renews ' + date(client.renewal)].filter(Boolean).join(' · ')}
      actions={<>
        {client.origin && !archived && <a href={client.origin + '/login'} target="_blank" rel="noopener noreferrer">Sign in at {client.origin}</a>}
        {owner && !archived && <Button label="Edit client" onClick={() => setEditing({ type: 'profile' })} />}
        <Button label="Refresh" variant="ghost" onClick={resource.refresh} isLoading={resource.loading} />
      </>} />
    {client.objective && <Text>{client.objective}</Text>}
    {owner && <Tabs items={views} value={view} onChange={setView} label="Client views" />}
    {!owner || view === 'Work' ? <Delivery board={board} edit={setEditing} /> :
      view === 'Team' ? <Panel title="Team access" description="Employees see the client brief and all tasks. Contractors see only their own assignments. Both can log time and finish their own work."
        action={editable && <Button label="Assign person" onClick={() => setEditing({ type: 'member' })} />}>
        <Rows>
          <li><span>You · owner</span><span>{cash(client.hourly,client.currency)}/h</span></li>
          {board.members.map(m => <li key={m.id}>
            <span>{m.name}<Text type="supporting" color="secondary">{m.access} · {cash(m.hourly,client.currency)}/h</Text></span>
            {editable && <Button label="Edit access" size="sm" onClick={() => setEditing({ type: 'member', member: m })} />}
            {!archived && <Button label="Revoke" size="sm" variant="ghost" onClick={() => setEditing({ type: 'revoke', member: m })} />}
          </li>)}
        </Rows>
      </Panel> : view === 'Costs' ? <Billing board={board} editable={editable} edit={setEditing} /> :
        <Panel title="Activity" description="The last 50 changes to this client.">
          <Rows>{board.history.map((h,i) => <li key={i}>
            <span>{h.actor ?? 'Portal member'}<Text type="supporting" color="secondary">{h.action.slice(7)}</Text></span>
            <span>{date(h.date)}</span>
          </li>)}</Rows>
        </Panel>}
    {editing && <ClientForm board={board} change={editing} close={() => setEditing(undefined)} refresh={resource.refresh} />}
  </div>;
}

type Shared = { board: ClientBoard; edit: (change: Change) => void };

function Delivery({ board, edit }: Shared) {
  const user = useUser();
  const [project, setProject] = useState('');
  const { client, tasks, reviews } = board;
  const owner = client.access === 'owner';
  const editable = !['Archived','Paused'].includes(client.stage);
  const projects = Array.from(new Set(tasks.map(t => t.project))).sort();
  const visible = tasks.filter(t => !project || project === t.project);
  return <div className="ov-stack">
    <Panel title="Delivery plan" description={client.open + ' open · ' + client.overdue + ' overdue · ' + client.projects + ' active projects'}
      action={owner && editable && <Button label="Add work" variant="primary" onClick={() => edit({ type: 'task', project })} />}>
      {projects.length > 1 && <Selector label="Filter by project" options={[{ label: 'All projects', value: 'all' },
        ...projects.map(p => ({ value: 'p:' + p, label: p }))]} value={project ? 'p:' + project : 'all'} onChange={v => setProject(v && v !== 'all' ? v.slice(2) : '')} />}
      {tasks.length ? <Rows>{visible.map(t => {
        const mine = t.assignee === user.id;
        const pending = reviews.find(r => r.task === t.id && !r.decision);
        const state = t.done ? 'Complete' : pending ? 'In review' : t.blocked ? 'Blocked' : t.overdue ? 'Overdue' : 'Open';
        return <li key={t.id}>
          <span><strong>{t.title}</strong>
            <Text type="supporting" color="secondary">{t.project} · {t.kind} · {t.person} · {date(t.due)}</Text>
            <Text type="supporting" color="secondary">{t.minutes} of {t.estimate} min{t.blocked && t.dependency ? ' · Waiting on ' + t.dependency : ''}</Text>
          </span>
          <StatusBadge label={state} tone={t.done ? 'success' : t.overdue ? 'error' : t.blocked ? 'warning' : 'neutral'} />
          {!t.done && editable && <>
            {owner && <Button size="sm" variant="ghost" label="Plan" onClick={() => edit({ type: 'reschedule', task: t })} />}
            {mine && !t.blocked && <Button size="sm" label="Log time" onClick={() => edit({ type: 'time', task: t })} />}
            {!t.blocked && (t.kind === 'Deliverable' ? owner && !pending && <Button size="sm" label="Request approval" onClick={() => edit({ type: 'review', task: t })} /> :
              (owner || mine) && <Button size="sm" label="Finish" onClick={() => edit({ type: 'done', task: t })} />)}
          </>}
        </li>;
      })}</Rows> : <Empty title="No work planned" description={owner ? 'Add a task, milestone, campaign or client deliverable.' : 'Check back when work has been assigned.'} />}
    </Panel>
    {reviews.length > 0 && <Panel title="Client approvals" description="Only the text submitted for review appears in the customer portal.">
      <Rows>{reviews.map(r => <li key={r.id}>
        <span>{tasks.find((t: Task) => t.id === r.task)?.title} · Version {r.version} · {r.number}
          <details><summary>Review text</summary><p style={{ whiteSpace: 'pre-wrap' }}>{r.body}</p></details>
          {r.feedback && <Text>Client feedback · {r.feedback}</Text>}
        </span>
        <StatusBadge label={r.decision ?? (client.stage === 'Active' ? 'Requested' : 'Hidden')} tone={r.decision === 'Approved' ? 'success' : 'neutral'} />
        {!r.decision && <Button label="Withdraw" size="sm" onClick={() => edit({ type: 'withdraw', review: r })} />}
      </li>)}</Rows>
    </Panel>}
  </div>;
}

function Billing({ board, editable, edit }: Shared & { editable: boolean }) {
  const { client, invoices, costs } = board;
  const f = client.finances!;
  const money = (n: number) => cash(n,client.currency);
  const lines = [
    ['Received after refunds',money(f.received)], ['Outstanding',money(f.outstanding)], ['Net receipts',money(f.net)],
    ['Labour',money(f.labour)], ['Advertising',money(f.advertising)], ['Other expenses',money(f.expense)],
    ['Gross profit',money(f.profit)], ['Gross margin',f.net > 0 ? (100*f.profit/f.net).toFixed(1) + '%' : '—'],
  ];
  return <div className="ov-grid">
    <Panel title="Service profitability" description="All time. Net receipts exclude proportional invoice tax. Costs use logged hours at the rate in effect and recorded expenses.">
      <Rows>{lines.map(([label,value]) => <li key={label}><span>{label}</span><strong>{value}</strong></li>)}</Rows>
    </Panel>
    <div className="ov-stack">
      <Panel title="Invoices" action={editable && <Button label="Link invoice" onClick={() => edit({ type: 'invoice' })} />}>
        {invoices.length ? <Rows>{invoices.map(i => <li key={i.number}>
          <span>{i.number} · {i.status}<Text type="supporting" color="secondary">{money(i.paid)} received · {money(i.outstanding)} due</Text>
            {i.recipient && <Text type="supporting" color="secondary">Portal · {i.recipient}</Text>}</span>
        </li>)}</Rows> : <Text color="secondary">Link one of your service invoices to include its payments and refunds.</Text>}
      </Panel>
      <Panel title="Expenses" action={editable && <Button label="Add expense" onClick={() => edit({ type: 'cost' })} />}>
        {costs.length ? <Rows>{costs.map(c => <li key={c.id}>
          <span>{c.note}<Text type="supporting" color="secondary">{c.category}</Text></span><span>{money(c.amount)}</span>
        </li>)}</Rows> : <Text color="secondary">No expenses recorded.</Text>}
      </Panel>
    </div>
  </div>;
}
