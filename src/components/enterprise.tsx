'use client';

import { useState } from 'react';
import { Button } from '@astryxdesign/core/Button';
import { Selector } from '@astryxdesign/core/Selector';
import { Text } from '@astryxdesign/core/Text';
import { TextInput } from '@astryxdesign/core/TextInput';
import { Building2, KeyRound, UsersRound, ShieldCheck } from 'lucide-react';
import { api, date, useAction, useResource } from './client';
import { AsyncState, ConfirmDialog, Feedback, Metric, PageHeader, Panel, Rows } from './ui';
import { useUser } from './shell';
import type { governance } from '@/server/enterprise';

type Dashboard = Awaited<ReturnType<typeof governance>>;
type Person = Dashboard['people'][number];

export function Enterprise() {
  const me = useUser();
  const { data, loading, error, refresh } = useResource<Dashboard>('/enterprise');
  const [name, setName] = useState('');
  const [department, setDepartment] = useState('');
  const [member, setMember] = useState('');
  const [days, setDays] = useState('0');
  const [revoke, setRevoke] = useState<Person>();
  const action = useAction();
  if (!data) return <AsyncState loading={loading} error={error} retry={refresh} />;
  const selected = data.people.find(p => p.id === member);
  const options = data.departments.map(d => ({ label: d.name, value: d.id }));
  const edit = (change: unknown) => void action.run(async () => {
    await api('/enterprise', 'POST', change);
    setName(''); setMember(''); setDays('0'); refresh();
  }, 'Department records updated.');
  return <div className="ov-stack">
    <PageHeader title="Enterprise governance" description={data.admin ? 'Review sign-ins and delegate session management by department.' :
      data.department ? 'Manage sign-ins for members of your department.' : 'Review your department and active sessions.'}
      actions={<Button label="Refresh" isLoading={loading} onClick={refresh} />} />
    <Feedback error={action.error} notice={action.notice} />
    <div className="ov-metrics">
      <Metric label="Departments" value={data.departments.length} icon={<Building2 size={17} />} />
      <Metric label="Active accounts" value={data.people.length} icon={<UsersRound size={17} />} />
      <Metric label="Console sessions" value={data.people.reduce((sum,p) => sum + p.sessions, 0)} icon={<KeyRound size={17} />} />
      <Metric label="Administrators" value={data.people.filter(p => p.role === 'admin').length} icon={<ShieldCheck size={17} />} hint="In your view" />
    </div>
    <div className={data.admin ? 'ov-grid ov-grid--lead' : 'ov-stack'}>
      <Panel title="Access review" description="Ending all console sessions requires the person to sign in again. Their account remains active.">
        <Rows>{data.people.map(p => <li key={p.id}>
          <span><Text weight="semibold">{p.name}</Text>
            <Text type="supporting" color="secondary">{p.role} · {data.departments.find(d => d.id === p.department)?.name ?? 'No department'} · {p.sessions} sessions</Text>
            {p.until ? <Text type="supporting">Delegation ends {date(String(p.until))}</Text> : null}
          </span>
          {p.id !== me.id && (data.admin || data.department) && p.sessions > 0 ?
            <Button size="sm" label="End sessions" onClick={() => setRevoke(p)} /> : null}
        </li>)}</Rows>
      </Panel>
      {data.admin ? <div className="ov-stack">
        <Panel title="Departments">
          <form className="ov-stack-sm" onSubmit={event => { event.preventDefault(); edit({ action: 'create', name }); }}>
            <TextInput label="Department name" value={name} onChange={setName} isRequired />
            <Button type="submit" label="Add department" isLoading={action.busy} />
          </form>
          <Rows>{data.departments.map(d => <li key={d.id}><span>{d.name}</span><Text type="supporting">{data.people.filter(p => p.department === d.id).length} members</Text></li>)}</Rows>
        </Panel>
        {options.length ? <Panel title="Assign a member" description="Each person can belong to one department. Delegates can end other members’ console sessions. They gain no additional record access.">
          <Selector hasClear label="Team member" value={member || null} onChange={value => { setMember(value ?? ''); setDays('0'); }}
            options={data.people.filter(p => p.role !== 'admin').map(p => ({ label: p.name, value: p.id }))} />
          <Selector hasClear label="Department" value={department || null} onChange={value => setDepartment(value ?? '')} options={options} />
          {selected?.role === 'marketer' ? <Selector label="Allow session management" value={days} onChange={value => setDays(value ?? '0')}
            options={['0','1','7','30'].map(value => ({ label: value === '0' ? 'No authority' : value === '1' ? '1 day' : value + ' days', value }))} /> : null}
          <div className="ov-actions">
            <Button variant="primary" label="Save membership" isDisabled={!member || !department} isLoading={action.busy}
              onClick={() => edit({ action: 'assign', user: member, department, delegateDays: Number(days) })} />
            {selected?.department ? <Button label="Remove membership" isDisabled={action.busy} onClick={() => edit({ action: 'remove', user: member })} /> : null}
          </div>
        </Panel> : null}
      </div> : null}
    </div>
    <Panel title="Governance history" description="Last 50 department actions in your view">
      {data.events.length ? <Rows>{data.events.map(item => <li key={item.id}>
        <span><Text weight="semibold">{item.actor ?? 'Former user'} · {item.action.replaceAll('-', ' ')}</Text>
          <Text type="supporting" color="secondary">{item.summary}</Text></span>
        <Text type="supporting">{date(String(item.at))}</Text>
      </li>)}</Rows> : <Text color="secondary">No department actions yet.</Text>}
    </Panel>
    {revoke ? <ConfirmDialog title={'End sessions for ' + revoke.name + '?'} description="All their current console sessions will close. They can sign in again."
      actionLabel="End sessions" onClose={() => setRevoke(undefined)} busy={action.busy} onConfirm={() => void action.run(async () => {
        await api('/enterprise/revoke','POST',{user:revoke.id});
        setRevoke(undefined); refresh();
      }, 'Sessions ended.')} /> : null}
  </div>;
}
