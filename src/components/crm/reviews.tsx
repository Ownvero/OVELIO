'use client';

import { useState } from 'react';
import { Button } from '@astryxdesign/core/Button';
import { Text } from '@astryxdesign/core/Text';
import { TextInput } from '@astryxdesign/core/TextInput';
import type { ContactReviews, ReviewAttempt } from '@/contracts/reviews';
import { api, date, useAction, useResource } from '../client';
import { useUser } from '../shell';
import { AsyncState, Feedback, FormActions, Modal, Panel, StatusBadge, type Tone } from '../ui';

const statuses: Record<ReviewAttempt['status'], [string, Tone]> = {
  sent: ['Gateway accepted', 'success'], not_sent: ['Not sent', 'warning'], failed: ['Failed', 'error'],
  blocked: ['Blocked', 'error'], unconfirmed: ['Unconfirmed', 'warning'],
};

export function ContactReviewsPanel({ contactId, onChange }: { contactId: number; onChange: () => void }) {
  const { role } = useUser();
  const path = '/crm/contacts/' + contactId + '/reviews';
  const view = useResource<ContactReviews>(role === 'analyst' ? null : path);
  const [edit, setEdit] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<ContactReviews | null>(null);
  const action = useAction();
  if (role === 'analyst') return null;
  const data = view.data;
  const close = () => { setEdit(null); setConfirm(null); };
  return <Panel title="Review requests" action={role === 'admin' && data
    ? <Button size="sm" label={data.url ? 'Edit review link' : 'Set review link'} onClick={() => setEdit(data.url)} /> : undefined}>
    {!data ? <AsyncState loading={view.loading} error={view.error} retry={view.refresh} /> : <div className="ov-stack-sm ov-crm-reviews">
      {data.url ? <Text type="supporting">Review page · {new URL(data.url).hostname}</Text> : null}
      {data.problem ? <Text type="supporting" color="secondary">{data.problem}</Text>
        : <Button label="Request a review" onClick={() => setConfirm(data)} isDisabled={view.loading} />}
      {data.history.length ? <>
        <div className="ov-actions ov-actions--between">
          <Text weight="medium">Recent requests</Text>
          <Button size="sm" variant="ghost" label="Refresh requests" isLoading={view.loading} onClick={view.refresh} />
        </div>
        <ul className="ov-rows" aria-label="Review request history" aria-live="polite">
          {data.history.map(entry => {
            const [label, tone] = statuses[entry.status];
            return <li key={entry.id}><span className="ov-cell">
              <span className="ov-actions"><StatusBadge label={label} tone={tone} /><Text type="supporting">{date(entry.createdAt)}</Text></span>
              <Text type="supporting" color="secondary">{new URL(entry.destination).hostname} · {entry.reason}</Text>
            </span></li>;
          })}
        </ul>
      </> : <Text type="supporting" color="secondary">No review requests for this contact yet.</Text>}
      {!confirm && edit === null ? <Feedback error={action.error} notice={action.notice} /> : null}
    </div>}
    {edit !== null ? <Modal title="Workspace review link" onClose={close}>
      <form className="ov-stack-sm" onSubmit={event => {
        event.preventDefault();
        void action.run(async () => {
          await api('/crm/review-link', 'PUT', { url: edit.trim() });
          close();
          view.refresh();
        }, edit.trim() ? 'Review link saved.' : 'Review requests disabled.');
      }}>
        <TextInput label="Public review page" type="url" value={edit} onChange={setEdit}
          description="Use the HTTPS link for your business. This applies to every contact. Clear it to disable requests." />
        <Feedback error={action.error} />
        <FormActions>
          <Button label="Cancel" onClick={close} />
          <Button type="submit" variant="primary" label={edit.trim() ? 'Save review link' : 'Disable requests'} isDisabled={edit.trim() === data?.url} isLoading={action.busy} />
        </FormActions>
      </form>
    </Modal> : null}
    {confirm ? <Modal title="Request a review" onClose={close}>
      <div className="ov-stack-sm ov-crm-reviews">
        <Text weight="medium">Email {confirm.email}</Text>
        <Text>Ask for honest feedback at {confirm.url}</Text>
        <Text type="supporting" color="secondary">The email includes the workspace postal address and an unsubscribe link. Only contacts with active marketing consent can receive it.</Text>
        {confirm.history.length ? <Text type="supporting">Last attempt · {date(confirm.history[0].createdAt)} · {statuses[confirm.history[0].status][0]}</Text> : null}
        <Feedback error={action.error} />
        <FormActions>
          <Button label="Cancel" onClick={close} />
          <Button label="Send review request" variant="primary" isLoading={action.busy} onClick={() => void action.run(async () => {
            try {
              await api(path, 'POST', { requestKey: confirm.requestKey });
            } finally {
              close();
              view.refresh();
              onChange();
            }
          })} />
        </FormActions>
      </div>
    </Modal> : null}
  </Panel>;
}
