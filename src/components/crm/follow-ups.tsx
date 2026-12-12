'use client';

import { useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, CheckCheck, CheckCircle2 } from 'lucide-react';
import { Button } from '@astryxdesign/core/Button';
import { DateTimeInput } from '@astryxdesign/core/DateTimeInput';
import { Selector } from '@astryxdesign/core/Selector';
import { TextInput } from '@astryxdesign/core/TextInput';
import type { Deal, FollowUpPage } from '@/contracts/crm';
import { api, useAction, useResource } from '../client';
import Link from '../intent-link';
import { AsyncState, Empty, Feedback, SlideDrawer, StatusBadge } from '../ui';
import { dateTime, money, morningIn, relative, shortDate, toLocalInput } from './common';

const path = '/crm/my-work/follow-ups';
type Saved = { id: string; title: string; dueAt: string };

function Review({ deal, save, reload, skip, previous, total, position }: {
  deal: Deal; save: (task: Saved) => void; reload: () => void;
  skip: () => void; previous: () => void; total: number; position: number;
}) {
  const [title, setTitle] = useState('Follow up on ' + deal.name);
  const [type, setType] = useState('follow_up');
  const [due, setDue] = useState(() => toLocalInput(morningIn([5, 6].includes(new Date().getDay()) ? 'next-week' : 1)));
  const action = useAction();
  const reasons = deal.healthReasons.length ? deal.healthReasons : ['No open task for this deal'];
  const busy = action.busy;
  return <form className="ov-review" onSubmit={event => {
    event.preventDefault();
    if (!title.trim() || !due || busy) return;
    void action.run(async () => {
      if (!(new Date(due).getTime() > Date.now())) throw new Error('Choose a future due time.');
      save(await api<Saved>(path, 'POST', { dealId: deal.id, type, title: title.trim(), dueAt: new Date(due).toISOString() }));
    });
  }}>
    <div className="ov-review-record">
      <div className="ov-actions ov-actions--between">
        <span>{deal.pipelineName} · {deal.stageName}</span>
        <StatusBadge label={deal.overdue ? 'Past close date' : deal.health === 'at_risk' ? 'At risk' : 'No open task'}
          tone={deal.overdue ? 'error' : deal.health === 'at_risk' ? 'warning' : 'neutral'} />
      </div>
      <h2><Link href={`/sales/deals/${deal.id}`}>{deal.name}</Link></h2>
      <div className="ov-actions">
        <strong>{money(deal.amount, deal.currency)} {deal.currency}</strong>
        {deal.contactId ? <Link href={`/crm/contacts/${deal.contactId}`}>{deal.contactName || 'View contact'}</Link> : null}
      </div>
      <div className="ov-review-context">
        <span>{deal.expectedCloseDate ? `Expected close ${shortDate(deal.expectedCloseDate)}` : 'No close date'}</span>
        <span>{deal.lastActivityAt ? 'Last activity ' + relative(deal.lastActivityAt) : 'No activity logged'}</span>
      </div>
      <p>{reasons.join(' · ')}</p>
    </div>
    <div className="ov-actions ov-actions--between">
      <strong>Plan a task for yourself</strong>
      <span className="ov-review-count">{position} of {total}</span>
    </div>
    <TextInput label="Task title" value={title} onChange={value => setTitle(value.slice(0, 300))} isRequired isDisabled={busy} />
    <Selector label="Type" value={type} onChange={value => setType(value ?? 'follow_up')} isDisabled={busy}
      options={[{ value: 'follow_up', label: 'Follow-up' }, { value: 'call', label: 'Call' }, { value: 'email', label: 'Email' }, { value: 'meeting', label: 'Meeting' }]} />
    <DateTimeInput label="Due" isRequired value={due as never} onChange={value => setDue(value ?? undefined)} isDisabled={busy} />
    <div className="ov-actions">
      <Button variant="ghost" size="sm" label="In one hour" isDisabled={busy} onClick={() => setDue(toLocalInput(new Date(Date.now() + 3_600_000).toISOString()))} />
      <Button variant="ghost" size="sm" label="Tomorrow" isDisabled={busy} onClick={() => setDue(toLocalInput(morningIn(1)))} />
      <Button variant="ghost" size="sm" label="Next Monday" isDisabled={busy} onClick={() => setDue(toLocalInput(morningIn('next-week')))} />
    </div>
    <small>Saves a task without contacting the customer.<span className="ov-review-keys"> Press Ctrl or ⌘ + Enter to save.</span></small>
    {action.error ? <div><Feedback error={action.error} /><Button label="Refresh queue" onClick={reload} /></div> : null}
    <div className="ov-review-controls">
      {total > 1 ? <>
        <Button label="Previous deal" isIconOnly icon={<ArrowLeft size={16} />} onClick={previous} isDisabled={busy} />
        <Button label="Skip" onClick={skip} isDisabled={busy} />
      </> : null}
      <Button type="submit" variant="primary" icon={total > 1 ? <ArrowRight size={16} /> : <CheckCheck size={16} />}
        label={total > 1 ? 'Save and next' : 'Save task'} isDisabled={!due || !title.trim() || title.length > 300} isLoading={busy} />
    </div>
  </form>;
}

export function FollowUps({ close, changed }: { close: () => void; changed: () => void }) {
  const [offset, setOffset] = useState(0);
  const [saved, setSaved] = useState<Saved | null>(null);
  const [planned, setPlanned] = useState(0);
  const [position, setPosition] = useState(0);
  const [batch, setBatch] = useState<FollowUpPage>();
  const { data: page, error, loading, refresh } = useResource<FollowUpPage>(path + '?offset=' + offset);
  const data = batch ?? page;
  const top = useRef<HTMLDivElement>(null);
  // Closing a batch should cost one dashboard read, even after many saves or an out-of-date queue.
  const closed = useRef(false);
  function finish() {
    if (closed.current) return;
    closed.current = true;
    close();
    changed();
  }
  const resetFocus = () => {
    top.current?.focus({ preventScroll: true });
    top.current?.scrollIntoView({ block: 'nearest' });
  };
  const loadAt = (next: number) => {
    setBatch(undefined);
    setPosition(0);
    if (offset === next) refresh();
    else setOffset(next);
  };
  const move = (index: number) => {
    if (!data) return;
    const next = (index + data.total) % data.total;
    if (next >= data.offset && next < data.offset + data.items.length) setPosition(next - data.offset);
    else loadAt(next);
    resetFocus();
  };
  function reload() {
    loadAt(0);
    resetFocus();
  }
  const deal = data?.items[position];
  return <SlideDrawer title="Follow-up queue" subtitle="Your open deals without a task · Overdue and at-risk deals first" onClose={finish} width={530}>
    <div className="ov-review-flow" onKeyDown={event => {
      if (event.key !== 'Enter' || !(event.metaKey || event.ctrlKey) || event.nativeEvent.isComposing || event.defaultPrevented) return;
      event.preventDefault();
      if (!event.repeat) event.currentTarget.querySelector('form')?.requestSubmit();
    }}>
      <div tabIndex={-1} ref={top} className="ov-review-top" role="status">
        {saved ? <div className="ov-review-saved">
          <CheckCircle2 aria-hidden="true" size={18} />
          <div><strong>{planned} {planned === 1 ? 'task' : 'tasks'} saved</strong> · {dateTime(saved.dueAt)}
            <Link href={`/sales/tasks?task=${saved.id}`}>{saved.title}</Link></div>
        </div> : null}
      </div>
      {loading || !data ? <AsyncState loading={loading} error={error} retry={reload} /> : !deal ?
        <Empty title="Every open deal has a next step" description="You have no open deals without a task."
          action={<Button label="Back to My work" onClick={finish} />} /> :
        <Review key={deal.id} deal={deal} position={data.offset + position + 1} total={data.total} reload={reload}
          skip={() => move(data.offset + position + 1)} previous={() => move(data.offset + position - 1)}
          save={task => {
            if (closed.current) { changed(); return; }
            setSaved(task);
            setPlanned(value => value + 1);
            // Only remove a record after the server confirms its task. Each subsequent
            // save checks ownership and competing tasks again, even within this page.
            if (position + 1 < data.items.length) {
              setBatch({ ...data, total: data.total - 1, items: data.items.filter(item => item.id !== deal.id) });
            } else {
              // At a boundary, refresh to discover new work before declaring completion.
              loadAt(data.offset + position < data.total - 1 ? data.offset + position : 0);
            }
            resetFocus();
          }} />}
    </div>
  </SlideDrawer>;
}
