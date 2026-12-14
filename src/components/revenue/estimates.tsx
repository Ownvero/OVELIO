'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Button } from '@astryxdesign/core/Button';
import { DateInput } from '@astryxdesign/core/DateInput';
import { Text } from '@astryxdesign/core/Text';
import { TextArea } from '@astryxdesign/core/TextArea';
import { TextInput } from '@astryxdesign/core/TextInput';
import type { Estimate, EstimateBook, EstimateVersion, Line } from '@/contracts/revenue';
import { billingLabels } from '@/contracts/revenue';
import { api, date, useAction, useResource } from '../client';
import NextLink from '../intent-link';
import { AsyncState, ConfirmDialog, Empty, Feedback, FormActions, PageHeader, Panel, Rows, StatusBadge } from '../ui';
import { LinesEditor, TotalsBox, cash, keyed, toLineInput } from './common';

export function DealEstimates({ id }: { id: string }) {
  const path = '/revenue/deals/' + encodeURIComponent(id) + '/estimates';
  const resource = useResource<EstimateBook>(path);
  const [editing,setEditing] = useState<{ from?: EstimateVersion }>();
  const data = resource.data;
  const current = data?.items.find(e => e.status === 'Open' || e.status === 'Expired');
  const refresh = () => { setEditing(undefined); resource.refresh(); };
  return <div className="ov-stack">
    <PageHeader title="Estimates" back={{ href: '/sales/deals/' + id, label: data?.name ?? 'Deal' }}
      description="Compare prices without changing the deal. Converting an estimate creates a draft quotation for review."
      actions={data?.open && !current && !editing && <Button variant="primary" label="New estimate" onClick={() => setEditing({})} />} />
    {!data || resource.loading ? <AsyncState loading={resource.loading} error={resource.error} retry={refresh} /> :
      editing ? <Editor data={data} path={path} current={current} from={editing.from} cancel={() => setEditing(undefined)} refresh={refresh} /> :
        data.items.length ? data.items.map(e => <History key={e.id} path={path} item={e} deal={data} refresh={refresh}
          revise={from => setEditing({ from })} />) :
          <Empty title="No estimates yet" description={data.open ? 'Start with saved deal items and adjust the scope and pricing.' : 'New estimates need an open deal.'} />}
  </div>;
}

function editable(line: Line) {
  const { productId, name, description, quantity, unitPrice, discountPercent, taxRate, billing } = line;
  return keyed({ productId, name, description, quantity, unitPrice, discountPercent, taxRate, billing });
}

function Editor({ data, current, path, from, cancel, refresh }: {
  data: EstimateBook; current?: Estimate; path: string; from?: EstimateVersion; cancel: () => void; refresh: () => void;
}) {
  const [title,setTitle] = useState(from?.title ?? data.name);
  const [introduction,setIntroduction] = useState(from?.introduction ?? '');
  const [validUntil,setValidUntil] = useState(from && current?.status !== 'Expired' ? from.validUntil : data.validUntil);
  const [lines,setLines] = useState(() => (from?.lines ?? data.lines).map(editable));
  const [error,setError] = useState<string>();
  const action = useAction();
  return <Panel title={current ? current.number + ' · New version' : 'New estimate'}
    description={[data.client,data.currency,from && 'Based on version ' + from.revision].filter(Boolean).join(' · ')}>
    <div className="ov-form-grid">
      <TextInput label="Estimate title" value={title} onChange={setTitle} isRequired />
      <DateInput label="Valid until" value={validUntil as never} onChange={v => { if (typeof v === 'string') setValidUntil(v); }} />
    </div>
    <TextArea label="Scope for the quotation" value={introduction} onChange={setIntroduction} />
    <Text type="supporting" color="secondary">Catalogue lines use the current price and billing cycle for this currency. For negotiated prices, apply a discount or use a custom line.</Text>
    <LinesEditor lines={lines} currency={data.currency} onChange={items => { setLines(items); setError(undefined); }} onError={setError} />
    <TotalsBox lines={lines} currency={data.currency} />
    <Feedback error={action.error ?? error} />
    <FormActions>
      <Button label="Cancel" variant="ghost" onClick={cancel} />
      <Button label={current ? 'Save version' : 'Save estimate'} variant="primary" isLoading={action.busy} isDisabled={!lines.length || !title.trim()}
        onClick={() => void action.run(async () => {
          await api(current ? path + '/' + current.id : path,current ? 'PATCH' : 'POST',{
            title,introduction,validUntil,currency:data.currency,lines:lines.map(toLineInput),revision:current?.revision,
          });
          refresh();
        },'Estimate saved.')} />
    </FormActions>
  </Panel>;
}

function History({ item, deal, path, refresh, revise }: {
  item: Estimate; deal: EstimateBook; path: string; refresh: () => void; revise: (source: EstimateVersion) => void;
}) {
  const [confirm,setConfirm] = useState<'convert' | 'archive'>();
  const [index,setIndex] = useState(0);
  const action = useAction();
  const router = useRouter();
  const version = item.versions[index];
  const open = item.status === 'Open' || item.status === 'Expired';
  const matching = item.currency === deal.currency;
  return <Panel title={item.number + ' · ' + version.title} description={deal.client || 'No customer selected'}
    action={<StatusBadge label={item.status} tone={item.status === 'Expired' ? 'warning' : 'neutral'} />}>
    <div className="ov-actions">
      <Text>Version {version.revision} of {item.revision} · Valid until {date(version.validUntil)}</Text>
      {item.quoteId && <NextLink href={'/sales/proposals/' + item.quoteId}>Open quotation</NextLink>}
    </div>
    {version.introduction && <Text>{version.introduction}</Text>}
    <Rows>{version.lines.map((line,i) => <li key={i}>
      <span>{line.name}<Text type="supporting" color="secondary">{line.quantity} × {cash(line.unitPrice,item.currency)} · {billingLabels[line.billing]}
        {line.discountPercent ? ' · Discount ' + line.discountPercent + '%' : ''} · Tax {line.taxRate}%</Text></span>
      <strong>{cash(line.total,item.currency)}</strong>
    </li>)}</Rows>
    <Text>Total including tax · {cash(version.total,item.currency)}</Text>
    {item.versions.length > 1 && <div className="ov-actions" role="group" aria-label="Version history">
      {item.versions.map((v,i) => <Button key={v.revision} size="sm" label={'Version ' + v.revision + ' · ' + date(v.savedAt)}
        isDisabled={i === index} onClick={() => setIndex(i)} />)}
    </div>}
    {open && !matching && <Text>Deal currency changed. Archive this estimate and start a new one.</Text>}
    {open && <FormActions>
      <Button label="Archive estimate" variant="ghost" onClick={() => setConfirm('archive')} />
      {matching && deal.open && <Button label={index ? 'Use this version' : 'Revise estimate'} onClick={() => revise(version)} />}
      {matching && deal.open && index === 0 && item.status === 'Open' && <Button variant="primary" label="Convert to quotation" onClick={() => setConfirm('convert')} />}
    </FormActions>}
    {confirm && <ConfirmDialog title={confirm === 'convert' ? 'Create a draft quotation?' : 'Archive this estimate?'}
      description={confirm === 'convert' ? 'Freeze version ' + version.revision + ' at ' + cash(version.total,item.currency) + '. No message or invoice will be sent.' :
        'All versions will remain available for reference. Start a new estimate to quote this work.'}
      actionLabel={confirm === 'convert' ? 'Create quotation' : 'Archive'} destructive={confirm === 'archive'}
      busy={action.busy} onClose={() => setConfirm(undefined)} onConfirm={() => void action.run(async () => {
        try {
          const result = await api<{quoteId?:string}>(path + '/' + item.id + '/' + confirm,'POST',{ revision: item.revision });
          if (result.quoteId) router.push('/sales/proposals/' + result.quoteId);
          else refresh();
        } finally { setConfirm(undefined); }
      })} />}
    <Feedback error={action.error} />
  </Panel>;
}
