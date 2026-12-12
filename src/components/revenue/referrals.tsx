'use client';

import { useState } from 'react';
import { Button } from '@astryxdesign/core/Button';
import { NumberInput } from '@astryxdesign/core/NumberInput';
import { Text } from '@astryxdesign/core/Text';
import { TextInput } from '@astryxdesign/core/TextInput';
import type { Commission, Partner } from '@/contracts/orders';
import { api, date, useAction, useResource } from '../client';
import { ContactPicker, type RecordOption } from '../crm/common';
import NextLink from '../intent-link';
import { AsyncState, ConfirmDialog, Empty, Feedback, FormActions, Pager, Panel, Rows, SlideDrawer, StatusBadge } from '../ui';
import { cash } from './common';

function PartnerForm({ close, refresh }: { close: () => void; refresh: () => void }) {
  const action = useAction();
  const [contact, setContact] = useState<RecordOption | null>(null);
  const [title, setTitle] = useState('');
  const [percent, setPercent] = useState(10);
  const [days, setDays] = useState(30);
  const contactId = contact?.auxiliaryData?.id;
  return <SlideDrawer title="New referral link" onClose={close}>
    <div className="ov-stack">
      <ContactPicker label="Partner" value={contact} onChange={setContact} isOptional={false} />
      <TextInput label="Programme name shown to customers" value={title} onChange={setTitle} />
      <NumberInput label="Commission %" min={0.01} max={100} value={percent} onChange={n => setPercent(n ?? 0)} />
      <NumberInput label="Days to settle the order" min={1} max={365} value={days} onChange={n => setDays(n ?? 0)} />
      <Text color="secondary">A customer credits an unpaid order when signed in. The earning window starts at that moment. Commission uses the order total including tax, less refunds.</Text>
      <Feedback error={action.error} />
      <FormActions><Button label="Cancel" variant="ghost" onClick={close} />
        <Button label="Create link" variant="primary" isLoading={action.busy} isDisabled={!contactId || !title.trim() || !percent || !days}
          onClick={() => void action.run(async () => {
            await api('/revenue/partners', 'POST', { title, percent, days, contactId });
            refresh(); close();
          }, 'Referral link created.')} /></FormActions>
    </div>
  </SlideDrawer>;
}

function ReviewTransfer({ item, close, refresh }: { item: Commission; close: () => void; refresh: () => void }) {
  const action = useAction();
  const [reference, setReference] = useState('');
  const decision = item.balance < 0 ? 'recover' : item.approved ? 'pay' : 'approve';
  const label = { recover: 'Record recovery', pay: 'Record payout', approve: 'Approve commission' }[decision];
  const amount = Math.abs(item.balance);
  return <SlideDrawer title={item.number} subtitle={item.title} onClose={close}>
    <div className="ov-stack">
      <Panel title={item.email} description={`${item.percent}% if paid by ${date(item.expiresAt)}`}>
        <NextLink href={`/sales/invoices?invoice=${item.invoiceId}`}>Review invoice and refunds</NextLink>
        <Text>Earned {cash(item.earned, item.currency)} · Net paid {cash(item.paid, item.currency)}</Text>
        {item.transfers.length ? <Rows>{item.transfers.map(t => <li key={t.reference}><span>{t.reference}<Text color="secondary">{date(t.date)}</Text></span>{cash(t.amount, item.currency)}</li>)}</Rows> : null}
      </Panel>
      {amount > 0 ? <Panel title={`${label} · ${cash(amount, item.currency)}`}>
        {decision === 'approve' ? <Text>Review the payment and partner agreement before approving this amount. Approval does not transfer funds.</Text> : <>
          <Text>Record only a completed {decision === 'pay' ? 'payment to' : 'recovery from'} the partner. No money moves here.</Text>
          <TextInput label="Bank reference" value={reference} onChange={setReference} />
        </>}
        <FormActions><Button label={label} variant="primary" isLoading={action.busy} isDisabled={decision !== 'approve' && !reference.trim()}
          onClick={() => void action.run(async () => {
            await api(`/revenue/commissions/${item.id}`, 'POST', { action: decision, amount, reference: reference.trim() || undefined });
            refresh(); close();
          }, 'Commission record updated.')} /></FormActions>
        <Feedback error={action.error} />
      </Panel> : <Text>No balance outstanding.</Text>}
    </div>
  </SlideDrawer>;
}

export function Referrals() {
  const [page, setPage] = useState(1);
  const [linesPage, setLinesPage] = useState(1);
  const [creating, setCreating] = useState(false);
  const [stop, setStop] = useState<Partner>();
  const [review, setReview] = useState<Commission>();
  const action = useAction();
  const links = useResource<{ items: Partner[]; total: number }>(`/revenue/partners?page=${page}`);
  const ledger = useResource<{ items: Commission[]; total: number }>(`/revenue/commissions?page=${linesPage}`);
  return <>
    <Panel title="Referral links" description="Share a link with your partner. Customers choose which open order to credit after signing in to the portal."
      action={<Button label="New link" variant="primary" onClick={() => setCreating(true)} />}>
      <Feedback error={action.error} />
      {!links.data ? <AsyncState loading={links.loading} error={links.error} retry={links.refresh} /> : <>
        {!links.data.items.length ? <Empty title="No referral links yet" description="Choose a partner from your contacts and agree their commission rate." /> : null}
        <Rows>{links.data.items.map(item => <li key={item.id}>
          <span>
            <strong>{item.title}</strong>
            <Text color="secondary">{item.email} · {item.percent}% · {item.days} days</Text>
            {item.active ? <TextInput label={`Referral link for ${item.title}`} isLabelHidden isReadOnly value={new URL('/portal/access?ref=' + item.id, window.location.origin).href} onChange={() => undefined} /> : null}
          </span>
          {item.active ? <Button label="Stop link" variant="ghost" onClick={() => setStop(item)} /> : <StatusBadge label="Stopped" />}
        </li>)}</Rows>
        <Pager page={page} limit={25} total={links.data.total} onPage={setPage} />
      </>}
    </Panel>
    <Panel title="Commissions" description="Open an order to review earnings, payouts and any refund recovery."
      action={<Button label="Refresh" variant="ghost" onClick={ledger.refresh} />}>
      {!ledger.data ? <AsyncState loading={ledger.loading} error={ledger.error} retry={ledger.refresh} /> : <>
        {!ledger.data.items.length ? <Empty title="No credited orders" /> : null}
        <Rows>{ledger.data.items.map(item => <li key={item.id}>
          <span><button type="button" className="ov-revenue-row-link" onClick={() => setReview(item)}>{item.number} · {item.title}</button>
            <Text color="secondary">{item.email} · Earned {cash(item.earned, item.currency)} · Net paid {cash(item.paid, item.currency)}</Text>
          </span>
          <StatusBadge label={item.balance < 0 ? 'Recover' : !item.balance ? 'No balance' : item.approved ? 'Approved' : 'Review'} tone={item.balance < 0 ? 'warning' : 'neutral'} />
          <strong>{cash(Math.abs(item.balance), item.currency)}</strong>
        </li>)}</Rows>
        <Pager page={linesPage} limit={25} total={ledger.data.total} onPage={setLinesPage} />
      </>}
    </Panel>
    {creating ? <PartnerForm close={() => setCreating(false)} refresh={() => { setPage(1); links.refresh(); }} /> : null}
    {review ? <ReviewTransfer item={review} close={() => setReview(undefined)} refresh={ledger.refresh} /> : null}
    {stop ? <ConfirmDialog title="Stop this referral link?" description="New orders cannot use this link. Existing referrals keep their original terms."
      actionLabel="Stop link" busy={action.busy} onClose={() => setStop(undefined)} onConfirm={() => void action.run(async () => {
        setStop(undefined);
        await api(`/revenue/partners/${stop.id}/stop`, 'POST', {});
        links.refresh();
      })} /> : null}
  </>;
}
