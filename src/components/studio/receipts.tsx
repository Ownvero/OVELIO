'use client';

import { useState } from 'react';
import { Button } from '@astryxdesign/core/Button';
import { Selector } from '@astryxdesign/core/Selector';
import { Text } from '@astryxdesign/core/Text';
import { TextInput } from '@astryxdesign/core/TextInput';
import type { DeliveryReport, ReceiptKind } from '@/contracts/studio';
import { api, date, number, useAction, useResource } from '../client';
import { AsyncState, Feedback, FormActions, Modal, Panel } from '../ui';

const labels: Record<ReceiptKind, string> = {
  pending: 'Needs review', delivered: 'Delivered', bounce: 'Permanent bounce', complaint: 'Complaint', unsubscribe: 'Unsubscribe',
};
const kinds = Object.keys(labels) as ReceiptKind[];

export function ReceiptPanel() {
  const [kind, setKind] = useState<ReceiptKind>('pending');
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState<string>();
  const { data, refresh, loading, error } = useResource<DeliveryReport>(`/studio/deliverability/receipts?kind=${kind}&page=${page}`);
  const total = data?.counts[kind] ?? 0;
  return <Panel title="Delivery receipts" action={<Button size="sm" label="Refresh receipts" onClick={refresh} isLoading={loading} />}
    description="Review sends still awaiting confirmation after 10 minutes. Other views show signed receipts received in the past 30 days.">
    {data ? <>
      <div className="ov-actions">
        <Selector label="Receipt type" value={kind} onChange={value => {
          if (value) { setKind(value as ReceiptKind); setPage(1); }
        }} options={kinds.map(value => ({ value, label: labels[value] + ' · ' + number(data.counts[value]) }))} />
        <Text type="supporting" color="secondary">{data.configured
          ? 'Only confirmed provider reports appear here. Missing receipts leave delivery unknown.'
          : 'New receipts are disabled. Configure the delivery signing key and a provider adapter.'}</Text>
      </div>
      {data.items.length ? <ul className="ov-rows" aria-label={labels[kind]}>
        {data.items.map(row => <li key={row.reference ?? row.id}>
          <span>
            <Text weight="medium">{row.engine} · {date(row.at)}</Text>
            <Text type="supporting" color="secondary">Delivery ID {row.id}</Text>
            {row.reference ? <Text type="supporting" color="secondary">Event {row.reference}</Text> : null}
          </span>
          {kind === 'pending' ? <Button size="sm" label="Review handoff" onClick={() => setSelected(row.id)} /> : null}
        </li>)}
      </ul> : <Text type="supporting">{page > 1 ? 'No more records on this page.' : kind === 'pending'
        ? 'No sends need review.' : 'No matching receipts in the past 30 days.'}</Text>}
      {page > 1 || total > data.pageSize ? <div className="ov-actions">
        <Button size="sm" label="Previous" isDisabled={page === 1} onClick={() => setPage(page - 1)} />
        <Text type="supporting">Page {page} · {number(total)} records</Text>
        <Button size="sm" label="Next" isDisabled={page * data.pageSize >= total} onClick={() => setPage(page + 1)} />
      </div> : null}
    </> : <AsyncState loading={loading} error={error} retry={refresh} />}
    {selected ? <ReviewHandoff id={selected} close={() => setSelected(undefined)} refresh={refresh} /> : null}
  </Panel>;
}

function ReviewHandoff({ id, refresh, close }: { id: string; refresh: () => void; close: () => void }) {
  const [evidence, setEvidence] = useState('');
  const [decision, setDecision] = useState('');
  const action = useAction();
  return <Modal title="Review handoff" onClose={close}>
    <form className="ov-stack-sm" onSubmit={event => {
      event.preventDefault();
      void action.run(async () => {
        await api('/studio/deliverability/receipts/' + id + '/review', 'POST', { evidence, decision });
        refresh();
        close();
      }, 'Relay decision recorded.');
    }}>
      <Text>Find delivery ID {id} in the provider logs. Leave this open for review if the result is unknown.</Text>
      <Selector label="Relay result" value={decision} onChange={value => setDecision(value ?? '')} options={[
        { value: '', label: 'Choose a result' }, { value: 'accepted', label: 'Relay accepted' }, { value: 'rejected', label: 'Relay rejected' },
      ]} />
      <TextInput label="Log reference" description="Use 4–80 letters, numbers, dots, colons, dashes or underscores. Keep addresses and secrets out."
        value={evidence} onChange={setEvidence} />
      <Text type="supporting">This saves an audit entry. It sends no email and makes no claim about inbox delivery.</Text>
      <Feedback error={action.error} />
      <FormActions>
        <Button label="Cancel" onClick={close} />
        <Button label="Record result" type="submit" variant="primary" isLoading={action.busy}
          isDisabled={!decision || !/^[A-Za-z0-9_.:-]{4,80}$/.test(evidence.trim())} />
      </FormActions>
    </form>
  </Modal>;
}
