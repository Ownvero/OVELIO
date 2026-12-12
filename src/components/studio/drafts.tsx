'use client';

import { LayoutTemplate, Search } from 'lucide-react';
import NextLink from '@/components/intent-link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Button } from '@astryxdesign/core/Button';
import { Selector } from '@astryxdesign/core/Selector';
import { Text } from '@astryxdesign/core/Text';
import { TextInput } from '@astryxdesign/core/TextInput';
import { newsletterSteps, type NewsletterDraft } from '@/contracts/studio';
import { api, date, useAction, useResource } from '../client';
import { useUser } from '../shell';
import { AsyncState, ConfirmDialog, Empty, Feedback, Panel, StatusBadge } from '../ui';
import { draftStatusLabel, draftStatusTone, stepLabels } from './newsletter-status';

/** Newsletter drafts on the Newsletters page: resume, duplicate, archive or delete. */
export function DraftsPanel() {
  const router = useRouter();
  const canEdit = useUser().role !== 'analyst';
  const [filter, setFilter] = useState('active');
  const [search, setSearch] = useState('');
  const query = new URLSearchParams();
  if (filter !== 'active') query.set('status', filter);
  if (search.trim()) query.set('q', search.trim());
  const drafts = useResource<{ items: NewsletterDraft[] }>(`/studio/newsletters?${query}`);
  const action = useAction();
  const [deleting, setDeleting] = useState<NewsletterDraft>();
  const items = (drafts.data?.items ?? []).filter(item => filter !== 'active' || ['draft', 'failed', 'launching'].includes(item.status));
  return <Panel title="Newsletter drafts"
    action={<div className="ov-actions ov-draft-tools">
      <TextInput label="Search drafts" isLabelHidden type="search" placeholder="Find a draft by name or subject" startIcon={<Search size={16} />}
        value={search} onChange={value => setSearch(value.slice(0, 120))} width={264} />
      <Selector label="Show" isLabelHidden value={filter} width={160} onChange={value => setFilter(value ?? 'active')}
      options={[{ value: 'active', label: 'In progress' }, { value: 'scheduled', label: 'Scheduled' }, { value: 'sent', label: 'Sent' }, { value: 'archived', label: 'Archived' }, { value: 'all', label: 'All drafts' }]} /></div>}>
    <Feedback error={action.error} notice={action.notice} />
    {!drafts.data ? <AsyncState loading={drafts.loading} error={drafts.error} retry={drafts.refresh} />
      : items.length ? <ul className="ov-rows ov-drafts" aria-label="Newsletter drafts">
        {items.map(item => <li key={item.id}>
          <span>
            <NextLink href={`/marketing/emails/drafts/${item.id}`}><strong>{item.name}</strong></NextLink>
            <Text type="supporting" color="secondary">{item.subject || 'No subject yet'}</Text>
            <Text type="supporting" color="secondary">Edited {date(item.updatedAt)}{item.updatedBy ? ` by ${item.updatedBy}` : ''}</Text>
          </span>
          <div className="ov-draft-status">
            <StatusBadge label={draftStatusLabel[item.status]} tone={draftStatusTone[item.status]} />
            {['draft', 'failed'].includes(item.status) ? <span>
              Step {newsletterSteps.indexOf(item.step) + 1} of {newsletterSteps.length} · {stepLabels[item.step]}
            </span> : null}
          </div>
          <span className="ov-actions">
            <Button size="sm" label={['draft', 'failed'].includes(item.status) ? `Resume ${item.name}` : `Open ${item.name}`}
              onClick={() => router.push(`/marketing/emails/drafts/${item.id}`)}>
              <span>{['draft', 'failed'].includes(item.status) ? 'Resume' : 'Open'}</span>
            </Button>
            {canEdit && item.status !== 'launching' ? <Button size="sm" variant="ghost" label="Duplicate" isDisabled={action.busy} onClick={() => void action.run(async () => {
              const copy = await api<NewsletterDraft>(`/studio/newsletters/${item.id}/duplicate`, 'POST');
              router.push(`/marketing/emails/drafts/${copy.id}`);
            })} /> : null}
            {canEdit && item.status === 'archived' ? <Button size="sm" variant="ghost" label="Restore" isDisabled={action.busy} onClick={() => void action.run(async () => {
              await api(`/studio/newsletters/${item.id}/unarchive`, 'POST'); drafts.refresh();
            }, 'Newsletter restored.')} /> : null}
            {canEdit && ['draft', 'failed', 'sent', 'cancelled'].includes(item.status) ? <Button size="sm" variant="ghost" label="Archive" isDisabled={action.busy} onClick={() => void action.run(async () => {
              await api(`/studio/newsletters/${item.id}/archive`, 'POST'); drafts.refresh();
            }, 'Newsletter archived. Find it under Show › Archived.')} /> : null}
            {canEdit && !item.engineCampaignId && !item.approvedAt ? <Button size="sm" variant="ghost" label="Delete" onClick={() => setDeleting(item)} /> : null}
          </span>
        </li>)}
      </ul> : search.trim() ? <Empty title="No matching drafts" description="Try another name, subject or status"
        action={<Button label="Clear draft filters" onClick={() => { setSearch(''); setFilter('active'); }} />} />
        : <div className="ov-drafts-empty">
          <div>
            <strong>{filter === 'active' ? 'No newsletters in progress' : 'Nothing here'}</strong>
            <span>{canEdit ? 'Start with a template or reuse a saved design' : 'Drafts appear here as your team works'}</span>
          </div>
          {canEdit ? <div className="ov-actions">
            <Button icon={<LayoutTemplate size={16} />} label="Browse templates" href="/marketing/templates?newsletter=1" />
            <Button variant="ghost" label="My designs" href="/marketing/templates?tab=designs" />
          </div> : null}
        </div>}
    {deleting ? <ConfirmDialog title="Delete draft" description={`Delete “${deleting.name}”? Its design stays in My designs. This cannot be undone.`} actionLabel="Delete" busy={action.busy}
      onClose={() => setDeleting(undefined)} onConfirm={() => void action.run(async () => { await api(`/studio/newsletters/${deleting.id}`, 'DELETE'); setDeleting(undefined); drafts.refresh(); }, 'Draft deleted.')} /> : null}
  </Panel>;
}
