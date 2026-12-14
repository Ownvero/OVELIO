'use client';

import { useState } from 'react';
import { Button } from '@astryxdesign/core/Button';
import { Selector } from '@astryxdesign/core/Selector';
import { TextArea } from '@astryxdesign/core/TextArea';
import { Text } from '@astryxdesign/core/Text';
import type { Portfolio } from '@/contracts/agency';
import type { mediaBoard } from '@/server/agency/media';
import { api, date, useAction, useResource } from '../client';
import { AsyncState, ConfirmDialog, Empty, Feedback, Metric, PageHeader, Panel, Rows } from '../ui';

type Board = Awaited<ReturnType<typeof mediaBoard>>;

export function MediaDesk() {
  const portfolio = useResource<Portfolio>('/agency');
  const [chosen, setChosen] = useState('');
  const clients = portfolio.data?.clients.filter(c => c.access === 'owner' && c.stage === 'Active') ?? [];
  const client = clients.find(c => c.id === chosen) ?? clients[0];
  return <div className="ov-stack">
    <PageHeader title="Social & ads" description="Review Page posts and check advertising results for one client at a time."
      back={{href:'/agency',label:'Agency'}} />
    {!portfolio.data ? <AsyncState {...portfolio} retry={portfolio.refresh} /> : client ?
      <>
        <Panel><Selector label="Active client" options={clients.map(c => ({label:c.name,value:c.id}))}
          value={client.id} onChange={value => setChosen(value ?? '')} />
          <Text type="supporting" color="secondary">Connection ID · {client.id}</Text></Panel>
        <Calendar key={client.id} client={client.id} name={client.name} />
      </> : <Panel><Empty title="No active clients" description="Add a client you manage in Agency and set the client to Active." /></Panel>}
  </div>;
}

function Calendar({client,name}: {client:string; name:string}) {
  const path = '/agency/' + client;
  const {data, loading, error, refresh} = useResource<Board>(path + '/media');
  const [message,setMessage] = useState('');
  const [when,setWhen] = useState('');
  const [approval,setApproval] = useState<Board['posts'][number]>();
  const [requestId, setRequestId] = useState(() => crypto.randomUUID());
  const action = useAction();
  if (!data) return <AsyncState loading={loading} error={error} retry={refresh} />;
  const report = data.report;
  const change = (body: object) => api(path + '/media','POST',body);
  return <>
    <Feedback error={action.error} notice={action.notice} />
    <div className="ov-grid">
      <Panel title="New Page post" description={data.page ? 'Facebook Page ' + data.page + ' · review each draft before publishing.' :
        'Drafts only. An operator must connect a Facebook Page before you can schedule posts.'}>
        <form className="ov-stack-sm" onSubmit={event => {
          event.preventDefault();
          void action.run(async () => {
            const time = new Date(when);
            if (!Number.isFinite(time.getTime()) || time.getTime() <= Date.now()) throw new Error('Choose a future date and time.');
            await change({action:'draft',message,when:time.toISOString(),requestId});
            setMessage(''); setWhen(''); setRequestId(crypto.randomUUID()); refresh();
          },'Draft saved for review.');
        }}>
          <TextArea label="Post text" value={message} onChange={setMessage} isRequired />
          <label className="ov-stack-sm">Publish at (local time)
            <input className="ov-step" type="datetime-local" value={when} onChange={e => setWhen(e.target.value)} required />
          </label>
          <div><Button label="Save draft" type="submit" variant="primary" isLoading={action.busy} /></div>
        </form>
      </Panel>
      <Panel title="Advertising" description={data.account ? 'Meta account ' + data.account + ' · last 30 days' :
        'No advertising account connected. Use a read-only token for this client.'}
        action={data.account ? <Button label="Sync results" isLoading={action.busy} onClick={() => void action.run(async () => {
          await api(path + '/insights','POST',{}); refresh();
        },'Advertising report refreshed.')} /> : null}>
        {report ? <>
          <div className="ov-metrics">
            <Metric label={'Spend · ' + report.account_currency} formatted={report.spend} flat />
            <Metric label="Account cap" formatted={report.spend_cap ?? 'Unavailable'} hint={report.account_currency + ' minor units as reported'} flat />
            <Metric label="Impressions" formatted={report.impressions} flat />
            <Metric label="Clicks" formatted={report.clicks} flat />
          </div>
          <Text type="supporting">{report.date_start} – {report.date_stop} · retrieved {date(String(data.checked))}</Text>
        </> : <Text color="secondary">No account report saved.</Text>}
      </Panel>
    </div>
    <Panel title="Publishing calendar" description="Scheduled posts and drafts appear first. Check held items directly on the Page before taking further action."
      action={<Button label="Refresh" isLoading={loading} onClick={refresh} />}>
      {data.posts.length ? <Rows>{data.posts.map(post => <li key={post.id}>
        <span><Text weight="semibold">{date(String(post.publish_at))} · {post.status}</Text>
          <span style={{whiteSpace:'pre-wrap'}}>{post.body}</span>
          {post.receipt ? <Text type="supporting">Receipt · {post.receipt}</Text> : null}
        </span>
        {post.status==='draft' && data.page ? <Button label="Review" isDisabled={action.busy} onClick={() => setApproval(post)} /> : null}
        {['draft','approved'].includes(post.status) ? <Button label="Cancel post" isDisabled={action.busy} onClick={() => void action.run(async () => {
          await change({action:'cancel',id:post.id}); refresh();
        }, 'Post cancelled.')} /> : null}
      </li>)}</Rows> : <Text color="secondary">No posts for {name}.</Text>}
      {data.posts.length === 500 ? <Text type="supporting">Showing the first 500 posts.</Text> : null}
    </Panel>
    {approval ? <ConfirmDialog title={'Publish to ' + name + ' · Page ' + data.page + '?'}
      description={date(String(approval.publish_at)) + ' — ' + approval.body} destructive={false}
      actionLabel="Approve and schedule" busy={action.busy} onClose={() => setApproval(undefined)}
      onConfirm={() => void action.run(async () => {
        await change({action:'approve',id:approval.id}); setApproval(undefined); refresh();
      }, 'Post scheduled.')} /> : null}
  </>;
}
