'use client';

import { useState } from 'react';
import { Button } from '@astryxdesign/core/Button';
import { Selector } from '@astryxdesign/core/Selector';
import { Text } from '@astryxdesign/core/Text';
import { TextArea } from '@astryxdesign/core/TextArea';
import { TextInput } from '@astryxdesign/core/TextInput';
import NextLink from '@/components/intent-link';
import { inboxKinds, type InboxKind, type MessengerThread, type ProviderInbox, type ProviderLink, type Review, type VoiceCall } from '@/contracts/provider-inbox';
import { api, date, duration, useAction, useResource } from '../client';
import { ContactPicker, contactOption } from '../crm/common';
import { useUser } from '../shell';
import { AsyncState, ConfirmDialog, Empty, Feedback, FormActions, PageHeader, Panel, StatusBadge } from '../ui';
import '@/styles/channels.css';

const labels = { messenger: 'Facebook Messenger', voice: 'Twilio Voice', google: 'Google Business Profile' };
const descriptions = {
  messenger: 'Use a Page token with messaging permission. Subscribe your app to messages and message echoes for this Page.',
  voice: 'Route inbound calls on an existing Twilio number to voicemail. Recording starts only after the caller presses 1. Your carrier may charge for calls and storage.',
  google: 'Use a verified location and an authorised offline OAuth grant with business.manage access. The worker checks for new reviews every 30 minutes.',
};
const fields: Record<InboxKind, [string, string, boolean?][]> = {
  messenger: [['page', 'Page ID'], ['accessToken', 'Page access token', true], ['appSecret', 'App secret', true], ['verifyToken', 'Webhook verify token', true]],
  voice: [['accountSid', 'Account SID'], ['numberSid', 'Incoming phone number SID'], ['phone', 'Existing number including country code (+…)'], ['authToken', 'Auth token', true]],
  google: [['account', 'Account ID'], ['location', 'Location ID'], ['clientId', 'Client ID'], ['clientSecret', 'Client secret', true], ['refreshToken', 'Refresh token', true]],
};
type Refresh = { refresh: () => void };

function Connect({ kind, state, refresh }: Refresh & { kind: InboxKind; state: ProviderInbox }) {
  const [values, setValues] = useState<Record<string, string>>({});
  const [confirm, setConfirm] = useState(false);
  const action = useAction();
  const blocked = state.blockers.length > 0;
  const save = () => void action.run(async () => {
    setConfirm(false);
    await api('/channels/providers/connect', 'POST', { kind, ...values, ...(kind === 'voice' ? { confirm: true } : {}) });
    setValues({});
    refresh();
  }, labels[kind] + ' configured.');
  return <Panel title={'Connect ' + labels[kind]} description={descriptions[kind]}>
    <form className="ov-stack-sm" onSubmit={e => { e.preventDefault(); if (kind === 'voice') setConfirm(true); else save(); }}>
      {state.blockers.map(issue => <Text key={issue} color="secondary">{issue}</Text>)}
      {kind === 'messenger' && state.callback ? <Text>Callback URL <code className="ov-channels-code">{state.callback}</code></Text> : null}
      <div className="ov-form-grid">
        {fields[kind].map(([key, label, secret]) => <TextInput key={key} type={secret ? 'password' : 'text'} autoComplete="off"
          label={label} isRequired isDisabled={blocked || action.busy} value={values[key] ?? ''}
          onChange={v => setValues(current => ({ ...current, [key]: v }))} />)}
      </div>
      <Feedback error={action.error} />
      <FormActions><Button variant="primary" type="submit" isDisabled={blocked} isLoading={action.busy}
        label={kind === 'voice' ? 'Review routing' : 'Verify and connect'} /></FormActions>
    </form>
    {confirm ? <ConfirmDialog title="Replace existing voice routes?" actionLabel="Route calls to voicemail"
      description={`Twilio will send all calls and status callbacks for ${values.phone} to this installation. Save the previous URLs in Twilio before continuing. SMS routing stays unchanged.`}
      onClose={() => setConfirm(false)} onConfirm={save} busy={action.busy} /> : null}
  </Panel>;
}

function Connected({ link, refresh }: Refresh & { link: ProviderLink }) {
  const action = useAction();
  const [remove, setRemove] = useState(false);
  return <Panel title={labels[link.kind]} description={descriptions[link.kind]}>
    <div className="ov-stack-sm">
      <code className="ov-channels-code">{link.identity}</code>
      {link.kind === 'google' ? <Text color="secondary">{link.synced ? 'Last update ' + date(link.synced) : 'Waiting for the first review sync.'}
        {link.failed ? ' Sync failed at ' + date(link.failed) + '. Check access and retry.' : ''}</Text> : null}
      <Feedback error={action.error} />
      <FormActions>
        <Button label="Disconnect" isDisabled={action.busy} onClick={() => setRemove(true)} />
        {link.kind === 'google' ? <Button variant="primary" label="Sync reviews" isLoading={action.busy} onClick={() => void action.run(async () => {
          await api('/channels/providers/sync', 'POST', {});
          refresh();
        }, 'Reviews synced.')} /> : null}
      </FormActions>
    </div>
    {remove ? <ConfirmDialog title={'Disconnect ' + labels[link.kind] + '?'} actionLabel="Disconnect" busy={action.busy}
      description={(link.kind === 'voice' ? 'Restore voice and status callbacks in Twilio first or calls will fail. ' : '') +
        'This deletes the saved credentials and hides the owner’s history. Revoke access separately at the provider.'}
      onClose={() => setRemove(false)} onConfirm={() => void action.run(async () => {
        setRemove(false);
        await api('/channels/providers/disconnect', 'POST', { kind: link.kind });
        refresh();
      }, 'Local credentials removed.')} /> : null}
  </Panel>;
}

function Conversation({ thread, refresh }: Refresh & { thread: MessengerThread }) {
  const action = useAction();
  const [label, setLabel] = useState(thread.label);
  const [contact, setContact] = useState(contactOption(thread.contact, ''));
  const [body, setBody] = useState('');
  const [key, setKey] = useState<string>();
  const held = thread.messages.some(m => m.status === 'held');
  return <Panel title={thread.label || 'Messenger conversation'} description={'Page-scoped ID ' + thread.person}>
    <div className="ov-stack-sm">
      {thread.contact ? <NextLink href={'/crm/contacts/' + thread.contact}>Open linked CRM contact</NextLink> : null}
      <details>
        <summary>Identify this person</summary>
        <form className="ov-stack-sm" onSubmit={e => {
          e.preventDefault();
          void action.run(async () => {
            await api('/channels/providers/identify', 'POST', { id: thread.id, label, contact: contact?.auxiliaryData?.id ?? null });
            refresh();
          }, 'Identity saved.');
        }}>
          <TextInput label="Conversation name" isOptional value={label} onChange={setLabel} />
          <ContactPicker value={contact} onChange={setContact} />
          <FormActions><Button type="submit" label="Save identity" isLoading={action.busy} /></FormActions>
        </form>
      </details>
      <ol className="ov-rows ov-channels-messages" aria-label="Latest 30 messages" tabIndex={0}>
        {thread.messages.map(item => <li key={item.id}>
          <Text type="supporting" color="secondary">{date(item.at)} · {item.status === 'received' ? 'Customer' : 'Page · ' + item.status}</Text>
          <div className="ov-channels-body">{item.body}</div>
        </li>)}
      </ol>
      {held ? <Text>Reply held while delivery is uncertain. Check the Page and refresh for a signed receipt.</Text> :
        <form className="ov-stack-sm" onSubmit={e => {
          e.preventDefault();
          const requestKey = key ?? crypto.randomUUID();
          setKey(requestKey);
          void action.run(async () => {
            try {
              await api('/channels/providers/reply', 'POST', { id: thread.id, body, key: requestKey });
              setBody('');
              setKey(undefined);
            } finally { refresh(); }
          }, 'Page accepted the reply.');
        }}>
          <TextArea label="Reply" value={body} onChange={v => { setBody(v); setKey(undefined); }} isRequired isDisabled={action.busy}
            description={thread.lastInbound ? 'Standard response window ends ' + date(new Date(new Date(thread.lastInbound).getTime() + 86_400_000).toISOString()) : 'Wait for a customer message.'} />
          <FormActions><Button type="submit" label="Send reply" variant="primary"
            isLoading={action.busy} isDisabled={!thread.lastInbound || !body.trim() || body.length > 2000} /></FormActions>
        </form>}
      <Feedback error={action.error} />
    </div>
  </Panel>;
}

function CallHistory({ calls }: { calls: VoiceCall[] }) {
  return <Panel title="Incoming calls" description="Use the recording ID in your authorised Twilio console to listen or remove a voicemail.">
    <ul className="ov-rows ov-channels-list" aria-label="Calls">
      {calls.map(item => <li key={item.callId}>
        <Text weight="semibold">{item.caller} · {date(item.started)}</Text>
        <Text>{item.status ?? 'Awaiting final status'} · {duration(item.duration)} · {item.consent ? 'Recording agreed' :
          item.consent === false ? 'Recording declined' : 'No recording consent'}</Text>
        {item.recording ? <Text>Voicemail · {duration(item.recorded)} <code className="ov-channels-code">{item.recording}</code></Text> : null}
      </li>)}
    </ul>
  </Panel>;
}

function ReviewCard({ item, refresh }: Refresh & { item: Review }) {
  const action = useAction();
  const [draft, setDraft] = useState(item.draft ?? item.data.reply);
  const [confirm, setConfirm] = useState(false);
  const data = item.data;
  const version = { id: item.id, version: item.version };
  const save = (body: string | null) => void action.run(async () => {
    await api('/channels/providers/moderate', 'POST', { ...version, body });
    refresh();
  }, body === null ? 'Dismissed locally.' : 'Response saved for approval.');
  return <Panel title={data.author} description={date(data.updateTime) + ' · ' + data.rating.toLowerCase().replaceAll('_', ' ') + ' stars'}
    action={<StatusBadge label={item.held ? 'Held' : item.dismissed ? 'Dismissed' : item.draft ? 'Awaiting approval' : data.state || (data.reply ? 'Acknowledged' : 'New')}
      tone={item.held || data.state === 'REJECTED' ? 'warning' : 'neutral'} />}>
    <div className="ov-stack-sm">
      <div className="ov-channels-body">{data.comment || 'Rating only'}</div>
      {data.reply ? <Text color="secondary">Response on Google · {data.reply}</Text> : null}
      {item.held ? <Text>Response held. Sync reviews to check whether Google received the draft.</Text> :
        <TextArea label="Response draft" value={draft} onChange={setDraft} isDisabled={action.busy}
          description="Only an approved response is submitted to Google. Dismissal affects this inbox only." />}
      <Feedback error={action.error} />
      {!item.held ? <FormActions>
        {!item.dismissed ? <Button label="Dismiss" isDisabled={action.busy} onClick={() => save(null)} /> : null}
        <Button label="Save draft" isDisabled={!draft.trim() || draft === item.draft || action.busy} onClick={() => save(draft)} />
        {item.draft ? <Button label="Approve reply" variant="primary" isDisabled={draft !== item.draft || action.busy} onClick={() => setConfirm(true)} /> : null}
      </FormActions> : null}
    </div>
    {confirm ? <ConfirmDialog title="Submit public reply to Google?" description={item.draft ?? ''} destructive={false} actionLabel="Submit to Google"
      onClose={() => setConfirm(false)} onConfirm={() => void action.run(async () => {
        setConfirm(false);
        try { await api('/channels/providers/publish', 'POST', version); } finally { refresh(); }
      }, 'Google acknowledged the reply. Check moderation status.')} /> : null}
  </Panel>;
}

export function ProviderDesk() {
  const admin = useUser().role === 'admin';
  const [kind, setKind] = useState<InboxKind>('messenger');
  const [page, setPage] = useState(1);
  const list = useResource<ProviderInbox>(admin ? '/channels/providers?page=' + page : null);
  const state = list.data;
  const link = state?.links.find(item => item.kind === kind);
  const count = kind === 'voice' ? state?.calls.length : kind === 'google' ? state?.reviews.length : state?.threads.length;
  return <div className="ov-stack ov-channels ov-provider-inbox">
    <PageHeader title="Messages, calls and reviews" back={{ href: '/sales/inbox', label: 'Inbox' }}
      description="Only the administrator who connects a channel can see its history."
      actions={admin ? <Button label="Refresh" isLoading={list.loading} onClick={list.refresh} /> : null} />
    {!admin ? <Panel><Empty title="Only connection owners have access" /></Panel> :
      !state ? <Panel><AsyncState error={list.error} loading={list.loading} retry={list.refresh} /></Panel> : <>
        <div className="ov-form-grid">
          <Selector label="Choose a channel" value={kind} onChange={value => { if (value) { setKind(value as InboxKind); setPage(1); } }}
            options={inboxKinds.map(value => ({ value, label: labels[value] }))} />
        </div>
        {!link ? <Connect key={kind} kind={kind} state={state} refresh={list.refresh} /> : <>
          <Connected link={link} key={kind} refresh={list.refresh} />
          {!count ? <Panel><Empty title={page === 1 ? 'No activity yet' : 'No more results'} description={page === 1 ? 'Refresh after the first incoming event or sync.' : undefined} /></Panel> : null}
          {kind === 'messenger' ? state.threads.map(thread => <Conversation key={thread.id} thread={thread} refresh={list.refresh} />) : null}
          {kind === 'voice' && count ? <CallHistory calls={state.calls} /> : null}
          {kind === 'google' ? state.reviews.map(item => <ReviewCard key={item.id + ':' + item.version} item={item} refresh={list.refresh} />) : null}
          {page > 1 || count === 20 ? <FormActions>
            <Button label="Previous page" isDisabled={page === 1} onClick={() => setPage(page - 1)} />
            <Text>Page {page}</Text>
            <Button label="Next page" isDisabled={count !== 20} onClick={() => setPage(page + 1)} />
          </FormActions> : null}
        </>}
      </>}
  </div>;
}
