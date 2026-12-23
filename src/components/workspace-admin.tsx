'use client';

import { useState } from 'react';
import { Button } from '@astryxdesign/core/Button';
import { TextInput } from '@astryxdesign/core/TextInput';
import { Selector } from '@astryxdesign/core/Selector';
import { Text } from '@astryxdesign/core/Text';
import { TextArea } from '@astryxdesign/core/TextArea';
import { api, date, useAction, useResource } from './client';
import { useUser } from './shell';
import { AsyncState, ConfirmDialog, Empty, Feedback, PageHeader, Panel, Rows, Tabs } from './ui';

const path = '/settings/workspaces';
const tabs = ['Client links', 'Invitations', 'Pipeline snapshots'] as const;
type Setup = {
  preview: boolean;
  links: { id: string; label: string; origin: string }[];
  invitations: { id: string; email: string; role: string; expiresAt: string }[];
  pipelines: { id: string; name: string }[];
};
type Review = { status: 'ready' | 'created' | 'unchanged'; fingerprint?: string; name: string; stages?: number };

export function WorkspaceAdmin() {
  const user = useUser();
  const resource = useResource<Setup>(user.role === 'admin' ? path : null);
  const [view, setView] = useState<typeof tabs[number]>('Client links');
  if (user.role !== 'admin') return <Empty title="Administrator access required" description="Ask the administrator of this installation for access." />;
  return <div className="ov-stack">
    <PageHeader title="Workspaces" description="Switch between installations and manage access to this one."
      actions={<Button label="Client snapshots" href="/settings/workspaces/snapshots" />} />
    <Tabs label="Workspace administration" items={tabs} value={view} onChange={setView} />
    {resource.data ? <WorkspaceTools key={view} data={resource.data} view={view} refresh={resource.refresh} /> :
      <AsyncState loading={resource.loading} error={resource.error} retry={resource.refresh} />}
  </div>;
}

function WorkspaceTools({ data, view, refresh }: { data: Setup; view: typeof tabs[number]; refresh: () => void }) {
  const [label, setLabel] = useState('');
  const [origin, setOrigin] = useState('');
  const [email, setEmail] = useState('');
  const [role, setRole] = useState('analyst');
  const [code, setCode] = useState('');
  const [pending, setPending] = useState<{ url: string; title: string; detail: string; verb: string }>();
  const [snapshot, setSnapshot] = useState('');
  const [review, setReview] = useState<Review>();
  const action = useAction();
  const transfer = (apply: boolean) => void action.run(async () => {
    let input: unknown;
    try { input = JSON.parse(snapshot); } catch { throw new Error('Paste a complete JSON snapshot to review it.'); }
    const result = await api<Review>(path + '/pipelines', 'POST', { snapshot: input, apply, fingerprint: review?.fingerprint });
    setReview(result);
    if (result.status === 'created') refresh();
  });

  return <div className="ov-stack">
    <Feedback error={action.error} notice={action.notice} />
    {view === 'Client links' ? <Panel title="Your client links" description="Open a separate workspace in a new tab. Check the address before signing in. No password or customer data is transferred.">
      {data.links.length ? <Rows>{data.links.map(item => <li key={item.id}>
        <span style={{ overflowWrap: 'anywhere' }}><a href={item.origin + '/login'} target="_blank" rel="noopener noreferrer">{item.label}</a>
          <Text type="supporting" color="secondary">{item.origin}</Text></span>
        <Button label="Remove" size="sm" variant="ghost" onClick={() => setPending({ url: '/links/' + item.id, title: 'Remove ' + item.label + '?',
          verb: 'Remove link', detail: 'This only removes your shortcut. The installation and its accounts remain active.' })} /></li>)}</Rows> : null}
      <form className="ov-stack-sm" onSubmit={event => {
        event.preventDefault();
        void action.run(async () => {
          await api(path + '/links', 'POST', { label, origin });
          setLabel(''); setOrigin(''); refresh();
        }, 'Workspace link saved.');
      }}>
        <div className="ov-grid"><TextInput label="Client name" value={label} onChange={setLabel} isRequired />
          <TextInput label="Workspace address" value={origin} onChange={setOrigin} placeholder="https://crm.example.org" isRequired /></div>
        <div><Button label="Save link" variant="primary" type="submit" isLoading={action.busy} /></div>
      </form>
    </Panel> : view === 'Invitations' ? <Panel title="Invite a team member" description="Codes work once and expire after 24 hours. Issuing another for the same email invalidates the previous one.">
      {data.preview ? <Text>Invitations are available on an installed workspace. The preview only has sample accounts.</Text> :
        <form className="ov-stack-sm" onSubmit={event => {
          event.preventDefault();
          void action.run(async () => {
            const next = await api<{ code: string }>(path + '/invitations', 'POST', { email, role });
            setCode(next.code); refresh();
          });
        }}>
          <div className="ov-grid"><TextInput label="Email address" type="email" value={email} onChange={setEmail} isRequired />
            <Selector label="Role" options={[{ value: 'analyst', label: 'Analyst' }, { value: 'marketer', label: 'Marketer' }]} value={role} onChange={value => setRole(value ?? 'analyst')} /></div>
          <div><Button label="Create code" type="submit" variant="primary" isLoading={action.busy} /></div>
        </form>}
      {code && <div className="ov-stack-sm" role="status"><Text>Give this code privately to the intended recipient. On the sign-in page, choose “Use an invitation”. No email was sent.</Text>
        <code style={{ overflowWrap: 'anywhere' }}>{code}</code><div><Button label="Hide code" onClick={() => setCode('')} /></div></div>}
      <Rows>{data.invitations.map(item => <li key={item.id}>
        <span style={{ overflowWrap: 'anywhere' }}>{item.email}<Text type="supporting" color="secondary">{item.role} · Expires {date(item.expiresAt)}</Text></span>
        <Button size="sm" label="Revoke" onClick={() => setPending({ title: 'Revoke invitation?', url: '/invitations/' + item.id, verb: 'Revoke code',
          detail: item.email + ' will need a new code to join.' })} /></li>)}</Rows>
    </Panel> : <div className="ov-grid">
      <Panel title="Export a pipeline" description="For older installations. Custom pipeline and stage names are replaced by generic labels. Use Client snapshots for multiple assets.">
        <Rows>{data.pipelines.map(item => <li key={item.id}><span>{item.name}</span>
          <Button label="Save JSON" size="sm" isDisabled={action.busy} onClick={() => void action.run(async () => {
            const payload = await api(path + '/pipelines/' + item.id);
            const link = document.createElement('a');
            link.href = URL.createObjectURL(new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' }));
            link.download = 'ownvero-crm-pipeline.json'; link.click(); setTimeout(() => URL.revokeObjectURL(link.href), 1000);
          })} /></li>)}</Rows>
      </Panel>
      <Panel title="Import configuration" description="Paste a snapshot and review it. Existing pipelines and deals stay unchanged.">
        <TextArea label="Pipeline JSON" value={snapshot} onChange={value => { setSnapshot(value); setReview(undefined); }} />
        {review && <div role="status"><Text>{review.name} · {review.status === 'ready' ? review.stages + ' stages to create' :
          review.status === 'unchanged' ? 'Already installed' : 'Pipeline created'}</Text></div>}
        <div>{review?.status === 'ready' ?
          <Button label="Create pipeline" variant="primary" isLoading={action.busy} onClick={() => transfer(true)} /> :
          <Button label="Review snapshot" isDisabled={!snapshot.trim()} isLoading={action.busy} onClick={() => transfer(false)} />}</div>
      </Panel>
    </div>}
    {pending && <ConfirmDialog title={pending.title} description={pending.detail} actionLabel={pending.verb} busy={action.busy}
      onClose={() => setPending(undefined)} onConfirm={() => void action.run(async () => {
        await api(path + pending.url, 'DELETE'); setPending(undefined); setCode(''); refresh();
      })} />}
  </div>;
}
