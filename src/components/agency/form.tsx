'use client';

import { useState } from 'react';
import { Button } from '@astryxdesign/core/Button';
import { DateInput } from '@astryxdesign/core/DateInput';
import { NumberInput } from '@astryxdesign/core/NumberInput';
import { Selector } from '@astryxdesign/core/Selector';
import { Text } from '@astryxdesign/core/Text';
import { TextArea } from '@astryxdesign/core/TextArea';
import { TextInput } from '@astryxdesign/core/TextInput';
import { healthOptions, stages, taskKinds, type ClientBoard, type Task } from '@/contracts/agency';
import { api, useAction } from '../client';
import { useUser } from '../shell';
import { Feedback, FormActions, Modal } from '../ui';
import IntentLink from '../intent-link';

export type Change =
  | { type: 'profile' | 'invoice' | 'cost' }
  | { type: 'task'; project: string }
  | { type: 'member'; member?: ClientBoard['members'][number] }
  | { type: 'revoke'; member: ClientBoard['members'][number] }
  | { type: 'withdraw'; review: ClientBoard['reviews'][number] }
  | { type: 'time' | 'done' | 'reschedule' | 'review'; task: Task };

const labels = {
  task: 'Add work', member: 'Save access', revoke: 'Revoke access', profile: 'Save client',
  time: 'Log time', done: 'Finish work', reschedule: 'Update plan', invoice: 'Link invoice', cost: 'Add expense',
  review: 'Share in portal', withdraw: 'Withdraw version',
};
const choices = (list: readonly string[]) => list.map(value => ({ value, label: value }));

export function ClientForm({ change, board, close, refresh }: {
  change: Change; board: ClientBoard; close: () => void; refresh: () => void;
}) {
  const actor = useUser();
  const action = useAction();
  const { client: c, tasks, invoices, members, colleagues } = board;
  const { type } = change;
  const task = 'task' in change ? change.task : undefined;
  const member = 'member' in change ? change.member : undefined;
  const [stage,setStage] = useState<string>(c.stage);
  const [health,setHealth] = useState<string>(c.health ?? 'Unrated');
  const [renewal,setRenewal] = useState<string | null>(c.renewal);
  const [objective,setObjective] = useState(c.objective ?? '');
  const [hourly,setHourly] = useState(member?.hourly ?? (type === 'profile' ? c.hourly ?? 0 : 0));
  const [access,setAccess] = useState<string>(member?.access ?? 'contractor');
  const [person,setPerson] = useState(member?.id ?? '');
  const [project,setProject] = useState(change.type === 'task' ? change.project : '');
  const [title,setTitle] = useState('');
  const [category,setCategory] = useState('Task');
  const [due,setDue] = useState(task?.due ?? new Date().toISOString().slice(0,10));
  const [assignee,setAssignee] = useState(task?.assignee ?? actor.id);
  const [after,setAfter] = useState('none');
  const [minutes,setMinutes] = useState(30);
  const [number,setNumber] = useState('');
  const [cost,setCost] = useState(0);
  const [expense,setExpense] = useState('expense');
  const [body,setBody] = useState('');
  const [recipient,setRecipient] = useState('');
  const available = colleagues.filter(p => !members.some(m => m.id === p.id));
  const orders = invoices.filter(i => i.recipient);
  const reviewUnavailable = c.stage !== 'Active' || !orders.length;
  const canSubmit = !(type === 'member' && !person || type === 'review' && (reviewUnavailable || !number || !recipient || !body.trim()));
  const submit = () => {
    const kind = change.type;
    switch (change.type) {
      case 'task': return { kind, title, project, due, assignee, estimate: minutes, type: category, after: after === 'none' ? undefined : after };
      case 'profile': return { kind, stage, health, renewal, objective, hourly };
      case 'member': return { kind, user: person, access, hourly };
      case 'revoke': return { kind, user: change.member.id };
      case 'reschedule': return { kind, task: change.task.id, assignee, due };
      case 'time': return { kind, task: change.task.id, minutes };
      case 'done': return { kind, task: change.task.id };
      case 'cost': return { kind, category: expense, amount: cost, note: title };
      case 'invoice': return { kind, number };
      case 'review': return { kind, task: change.task.id, number, recipient: recipient.trim().toLowerCase(), body };
      case 'withdraw': return { kind, review: change.review.id };
    }
  };
  const btn = type === 'profile' && stage === 'Archived' ? 'Archive client permanently' : labels[type];
  return <Modal title={labels[type]} onClose={close}>
    <form className="ov-stack-sm" onSubmit={event => {
      event.preventDefault();
      if (!canSubmit) return;
      void action.run(async () => {
        await api('/agency/' + c.id,'POST',{ revision: c.revision, op: submit() });
        close();
        refresh();
      },'Client updated.');
    }}>
      {task && <Text>{task.project} · {task.title}</Text>}
      {type === 'profile' && <>
        <Selector label="Lifecycle stage" options={choices(stages)} value={stage} onChange={v => setStage(v ?? stage)} />
        {stage === 'Archived' && <Text>Archiving is final. It removes client assignments and closes portal access to deliverables. The independent installation is unaffected.</Text>}
        {stage === 'Paused' && <Text>Pausing freezes work and hides portal reviews here. The independent installation is unaffected.</Text>}
        <Selector label="Account health" options={choices(healthOptions)} value={health} onChange={v => setHealth(v ?? health)} />
        <DateInput label="Renewal date" hasClear value={(renewal ?? undefined) as never} onChange={v => setRenewal(typeof v === 'string' && v ? v : null)} />
        <TextArea label="Objectives and success measures" value={objective} onChange={setObjective} />
      </>}
      {type === 'member' && <>
        {member ? <Text>{member.name}</Text> : available.length ?
          <Selector label="Team member" value={person} options={available.map(p => ({ label: p.name, value: p.id }))} onChange={v => setPerson(v ?? '')} /> :
          <Text>Add an active marketer or administrator in <IntentLink href="/settings/workspaces">Workspaces</IntentLink> first.</Text>}
        <Selector label="Client access" options={[{ label: 'Employee · all tasks', value: 'employee' },{ label: 'Contractor · assigned tasks', value: 'contractor' }]}
          value={access} onChange={v => setAccess(v ?? access)} />
        <Text type="supporting" color="secondary">Assign only trusted internal users. Their existing workspace permissions still apply.</Text>
      </>}
      {(type === 'member' || type === 'profile') && <NumberInput label={(type === 'profile' ? 'Your hourly cost' : 'Hourly cost') + ' (' + c.currency + ')'}
        value={hourly} min={0} onChange={v => setHourly(v ?? 0)} />}
      {type === 'revoke' && <Text>{member?.name} will lose access to this client. Their open work will return to you.</Text>}
      {type === 'task' && <>
        <TextInput label="Project name" value={project} onChange={setProject} isRequired />
        <TextInput label="Work title" value={title} onChange={setTitle} isRequired />
        <Selector label="Type" options={choices(taskKinds)} value={category} onChange={v => setCategory(v ?? category)} />
        {category === 'Deliverable' && <Text type="supporting" color="secondary">Completion requires client approval in the portal through a paid order. Use a task for internal review.</Text>}
        {tasks.some(t => !t.done) && <Selector label="Depends on" value={after} onChange={v => setAfter(v ?? 'none')}
          options={[{ label: 'No dependency', value: 'none' },...tasks.filter(t => !t.done).map(t => ({ label: t.project + ' · ' + t.title, value: t.id }))]} />}
      </>}
      {(type === 'task' || type === 'reschedule') && <>
        <Selector label="Assignee" options={[{ value: actor.id, label: 'Me' }, ...members.map(m => ({ value: m.id, label: m.name }))]}
          value={assignee} onChange={v => setAssignee(v ?? actor.id)} />
        <DateInput label="Due date" value={due as never} onChange={v => { if (typeof v === 'string' && v) setDue(v); }} />
      </>}
      {(type === 'time' || type === 'task') && <NumberInput label={type === 'time' ? 'Minutes worked' : 'Estimated minutes'}
        min={type === 'time' ? 1 : 0} max={type === 'time' ? 1440 : 60000} value={minutes} onChange={v => setMinutes(v ?? 0)} />}
      {type === 'invoice' && <>
        <TextInput label="Service invoice number" value={number} onChange={setNumber} placeholder="INV-1001" isRequired />
        <Text>Check the customer and currency in <IntentLink href="/sales/invoices">Invoices</IntentLink>. Each of your invoices can be linked once.</Text>
      </>}
      {type === 'cost' && <>
        <TextInput label="Expense description" value={title} onChange={setTitle} isRequired />
        <Selector label="Category" value={expense} onChange={v => setExpense(v ?? expense)}
          options={[{ label: 'Expense', value: 'expense' },{ label: 'Advertising', value: 'advertising' }]} />
        <NumberInput label={'Amount (' + c.currency + ')'} value={cost} min={0} onChange={v => setCost(v ?? 0)} />
      </>}
      {type === 'review' && (reviewUnavailable ?
        <Text>Set the client to Active and link the invoice for a paid <IntentLink href="/sales/orders">portal order</IntentLink> under Costs.</Text> : <>
          <Selector label="Portal recipient" value={number} onChange={v => setNumber(v ?? '')}
            options={orders.map(o => ({ label: o.number + ' · ' + o.recipient, value: o.number }))} />
          <TextInput label="Confirm recipient email" value={recipient} onChange={setRecipient} type="email" isRequired />
          <TextArea label="Deliverable for client review" value={body} onChange={setBody} />
          <Text type="supporting" color="secondary">Only this text will be shared with the selected portal account. Include a public title. No notification email will be sent.</Text>
        </>)}
      {type === 'withdraw' && <Text>This version will disappear from the portal. Its history stays here.</Text>}
      <Feedback error={action.error} />
      <FormActions><Button label="Cancel" type="button" variant="ghost" onClick={close} />
        <Button label={btn} variant="primary" type="submit" isDisabled={!canSubmit} isLoading={action.busy} /></FormActions>
    </form>
  </Modal>;
}
