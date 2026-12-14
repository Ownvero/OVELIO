'use client';

import { useState } from 'react';
import { Button } from '@astryxdesign/core/Button';
import { Selector } from '@astryxdesign/core/Selector';
import { Text } from '@astryxdesign/core/Text';
import { TextInput } from '@astryxdesign/core/TextInput';
import type { MessagingProvider, ProviderStatus } from '@/contracts/channels';
import { api, date, useAction, useResource } from '../client';
import { AsyncState, ConfirmDialog, Feedback, FormActions, Modal, PageHeader, Panel, StatusBadge } from '../ui';
import '@/styles/channels.css';

type Field = { key: string; label: string; description: string; secret?: boolean; optional?: boolean };

const fields: Record<MessagingProvider, Field[]> = {
  twilio: [
    { key: 'accountSid', label: 'Account SID', description: 'Twilio console › Account info. Starts with AC.' },
    { key: 'authToken', label: 'Auth token', description: 'Signs Twilio’s webhooks and authorises sends.', secret: true },
    { key: 'sender', label: 'Sender', description: 'Your Twilio number in international format (+…) or a Messaging Service SID (MG…).' },
  ],
  whatsapp: [
    { key: 'phoneNumberId', label: 'Phone number ID', description: 'WhatsApp Manager › Phone numbers, or the API Setup page of your Meta app.' },
    { key: 'businessAccountId', label: 'WhatsApp Business Account ID', description: 'Optional, for reference.', optional: true },
    { key: 'accessToken', label: 'Access token', description: 'A system user token with whatsapp_business_messaging permission.', secret: true },
    { key: 'appSecret', label: 'App secret', description: 'Meta app › App settings › Basic. Checks the X-Hub-Signature-256 of each webhook.', secret: true },
    { key: 'verifyToken', label: 'Verify token', description: 'Any long random string. Enter the same value in the Meta webhook settings.', secret: true },
  ],
};

const descriptions: Record<MessagingProvider, string> = {
  twilio: 'Twilio Programmable Messaging. Texts are sent only to numbers with recorded SMS consent; STOP and START replies update it.',
  whatsapp: 'Meta WhatsApp Cloud API. Free-form replies only within 24 hours of the customer’s last message; otherwise an approved template.',
};

export function ChannelSettings() {
  const status = useResource<{ providers: ProviderStatus[] }>('/channels/settings');
  return <div className="ov-stack ov-channels">
    <PageHeader title="SMS & WhatsApp" description="Connect your own Twilio and WhatsApp Business accounts. Credentials are stored encrypted and never shown again."
      actions={<Button href="/sales/inbox/providers" label="Messenger, voice and reviews" />} />
    <ChannelHandoffs />
    {status.data ? <div className="ov-grid">
      {status.data.providers.map(provider => <ProviderPanel key={provider.provider} status={provider} onChanged={status.refresh} />)}
    </div> : <Panel><AsyncState loading={status.loading} error={status.error} retry={status.refresh} /></Panel>}
  </div>;
}

function ProviderPanel({ status, onChanged }: { status: ProviderStatus; onChanged: () => void }) {
  const [draft, setDraft] = useState<Record<string, string>>(() => Object.fromEntries(fields[status.provider].map(field => [field.key, field.secret ? '' : status.settings[field.key] ?? ''])));
  const [confirm, setConfirm] = useState(false);
  const action = useAction();
  const saved = Boolean(status.updatedAt);
  const blocked = status.blockers.length > 0;
  return <Panel title={status.label} description={descriptions[status.provider]}
    action={<StatusBadge label={status.connected ? 'Connected' : 'Not connected'} tone={status.connected ? 'success' : 'warning'} />}>
    <div className="ov-stack-sm">
      {status.blockers.map(blocker => <Text key={blocker} color="secondary">{blocker}</Text>)}
      {saved ? <Text type="supporting" color="secondary">Saved {date(status.updatedAt!)}{status.secretsSaved.length ? ' · leave a secret blank to keep it only when the account and sender are unchanged' : ''}</Text> : null}
      <form className="ov-stack-sm" onSubmit={event => {
        event.preventDefault();
        void action.run(async () => {
          await api(`/channels/settings/${status.provider}`, 'PATCH', draft);
          setDraft(value => Object.fromEntries(Object.entries(value).map(([key, item]) => [key, fields[status.provider].find(field => field.key === key)?.secret ? '' : item])));
          onChanged();
        }, `${status.label} saved.`);
      }}>
        {fields[status.provider].map(field => <TextInput key={field.key} label={field.label} description={field.description}
          type={field.secret ? 'password' : 'text'} autoComplete="off" isDisabled={blocked || action.busy}
          isRequired={!field.optional && !(field.secret && status.secretsSaved.includes(field.key))}
          isOptional={field.optional || (field.secret && status.secretsSaved.includes(field.key))}
          placeholder={field.secret && status.secretsSaved.includes(field.key) ? 'Saved' : undefined}
          value={draft[field.key] ?? ''} onChange={value => setDraft(current => ({ ...current, [field.key]: value }))} />)}
        <Feedback error={action.error} />
        <FormActions>
          {saved ? <Button label="Disconnect" isDisabled={action.busy} onClick={() => setConfirm(true)} /> : null}
          <Button type="submit" variant="primary" label={`Save ${status.label}`} isLoading={action.busy} isDisabled={blocked} />
        </FormActions>
      </form>
      {status.webhooks.length ? <div className="ov-stack-sm">
        <Text weight="semibold">{status.provider === 'twilio' ? 'Webhooks to set in the Twilio console' : 'Webhook to set in your Meta app'}</Text>
        {status.webhooks.map(hook => <Text key={hook.url} type="supporting" color="secondary">{hook.label}: <code className="ov-channels-code">{hook.url}</code></Text>)}
      </div> : null}
    </div>
    {confirm ? <ConfirmDialog title={`Disconnect ${status.label}?`} actionLabel="Disconnect" busy={action.busy}
      description="The saved credentials are deleted. Sends stop with a “not connected” reason and webhooks from the provider are refused."
      onClose={() => setConfirm(false)} onConfirm={() => void action.run(async () => {
        await api(`/channels/settings/${status.provider}`, 'DELETE');
        setConfirm(false);
        onChanged();
      }, `${status.label} disconnected.`)} /> : null}
  </Panel>;
}

type ChannelHandoff = {
  id: string; channel: string; address: string; createdAt: string; ready: boolean;
};

function ChannelHandoffs() {
  const handoffs = useResource<ChannelHandoff[]>('/channels/handoffs');
  const [review, setReview] = useState<ChannelHandoff>();
  const [reference, setReference] = useState('');
  const [outcome, setOutcome] = useState<string | null>(null);
  const action = useAction();
  if (!handoffs.data) return <AsyncState loading={handoffs.loading} error={handoffs.error} retry={handoffs.refresh} />;
  if (!handoffs.data.length) return null;
  return <Panel title="Check unconfirmed sends" description="Check provider logs before recording a decision. Further messages to this number on this channel stay on hold until you confirm the outcome."
    action={<Button label="Refresh sends" size="sm" onClick={handoffs.refresh} />}>
    <ul className="ov-rows">
      {handoffs.data.map(item => <li key={item.id}>
        <span style={{ minWidth: 0, overflowWrap: 'anywhere' }}>
          <Text weight="semibold">{item.channel === 'sms' ? 'SMS' : 'WhatsApp'}</Text>
          <Text type="supporting" color="secondary">{item.address} · {date(item.createdAt)}</Text>
          {!item.ready ? <Text type="supporting">Allow five minutes for the provider to respond, then refresh.</Text> : null}
        </span>
        <Button label="Review send" size="sm" isDisabled={!item.ready} onClick={() => {
          setReference('');
          setOutcome(null);
          setReview(item);
        }} />
      </li>)}
    </ul>
    {review ? <Modal title="Confirm messaging outcome" onClose={() => setReview(undefined)}>
      <form className="ov-stack-sm" onSubmit={event => {
        event.preventDefault();
        if (!outcome || reference.trim().length < 3) return;
        void action.run(async () => {
          await api('/channels/handoffs', 'POST', { id: review.id, outcome, reference });
          setReview(undefined);
          handoffs.refresh();
        }, 'Outcome saved. No message was sent.');
      }}>
        <Text>{review.channel === 'sms' ? 'SMS' : 'WhatsApp'} · {review.address}</Text>
        <Text type="supporting">Leave this unresolved if delivery is uncertain. A failed outcome will allow a new send.</Text>
        <Selector hasClear label="Confirmed outcome" options={[{ value: 'sent', label: 'Provider accepted' }, { value: 'failed', label: 'Provider rejected' }]}
          value={outcome} onChange={setOutcome} placeholder="Choose an outcome" />
        <TextInput label="Provider log reference" value={reference} onChange={setReference} isRequired
          description="Keep the original evidence. Only its reference hash is stored in the audit log." />
        <Feedback error={action.error} />
        <FormActions>
          <Button label="Cancel" onClick={() => setReview(undefined)} isDisabled={action.busy} />
          <Button type="submit" variant="primary" label="Record outcome" isLoading={action.busy}
            isDisabled={!outcome || reference.trim().length < 3 || reference.trim().length > 128} />
        </FormActions>
      </form>
    </Modal> : null}
  </Panel>;
}
