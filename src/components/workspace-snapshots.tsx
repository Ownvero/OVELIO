'use client';

import { useState } from 'react';
import { Button } from '@astryxdesign/core/Button';
import { Selector } from '@astryxdesign/core/Selector';
import { Switch } from '@astryxdesign/core/Switch';
import { Text } from '@astryxdesign/core/Text';
import { TextArea } from '@astryxdesign/core/TextArea';
import { assetLabels, assetTypes, type AssetType, type SnapshotCatalogue, type SnapshotPlan } from '@/contracts/workspace-snapshots';
import { api, date, saveFile, useAction, useResource } from './client';
import { useUser } from './shell';
import { AsyncState, ConfirmDialog, Empty, Feedback, FormActions, PageHeader, Panel, Rows, StatusBadge } from './ui';

const endpoint = '/settings/workspaces/snapshots';
type Refresh = { refresh: () => void };
function ExportPanel({ options }: { options: SnapshotCatalogue['options'] }) {
  const [ids, setIds] = useState<Partial<Record<AssetType, string | true>>>({});
  const [document, setDocument] = useState('');
  const action = useAction();
  const select = (kind: AssetType, value: string | true | undefined) => {
    setIds(current => ({ ...current, [kind]: value }));
    setDocument('');
  };
  return <Panel title="Choose reusable configuration" description="The export contains rules and built-in template references. Labels, custom content, credentials and customer records stay here.">
    <div className="ov-stack-sm">
      <div className="ov-form-grid">
        {assetTypes.map(kind => {
          if (kind === 'overview') return null;
          const choices = options[kind];
          return <Selector key={kind} label={assetLabels[kind]} hasSearch={choices.length > 8}
            options={[{ label: choices.length ? 'Skip' : 'No matching assets', value: 'skip' }, ...choices.map(item => ({ value: item.id, label: item.name }))]}
            isDisabled={!choices.length || action.busy} value={String(ids[kind] ?? 'skip')}
            onChange={value => select(kind, value && value !== 'skip' ? value : undefined)} />;
        })}
      </div>
      <Switch label="Include my Overview layout" value={Boolean(ids.overview)} isDisabled={action.busy}
        onChange={value => select('overview', value || undefined)} />
      <Text type="supporting" color="secondary">Choose a linear funnel. Each step uses the original page template. Forms keep field order, types, step numbers and standard mappings. Rebuild conditions, consent text, validation and choice labels locally.</Text>
      <Feedback error={action.error} />
      <FormActions>
        <Button label="Prepare snapshot" isLoading={action.busy} isDisabled={!Object.values(ids).some(Boolean)}
          onClick={() => void action.run(async () => setDocument(JSON.stringify(await api(endpoint + '/export', 'POST', ids), null, 2)))} />
      </FormActions>
      {document ? <div className="ov-stack-sm">
        <TextArea label="Portable configuration" value={document} isReadOnly rows={7} />
        <FormActions><Button label="Download JSON" variant="primary" onClick={() => saveFile(document, 'ownvero-crm-snapshot-v2.json', 'application/json')} /></FormActions>
      </div> : null}
    </div>
  </Panel>;
}

function available(text: string) {
  try {
    const input = JSON.parse(text);
    return assetTypes.filter(kind => input?.assets?.[kind] !== undefined);
  } catch { return []; }
}
function DeployPanel({ refresh }: Refresh) {
  const [raw, setRaw] = useState('');
  const [selection, setSelection] = useState<AssetType[]>([]);
  const [review, setReview] = useState<SnapshotPlan>();
  const choices = available(raw);
  const action = useAction();
  const submit = (apply: boolean) => void action.run(async () => {
    let snapshot: unknown;
    try { snapshot = JSON.parse(raw); } catch { throw new Error('Paste a complete version 2 snapshot.'); }
    if (!selection.length) throw new Error('Select a configuration from a version 2 snapshot.');
    const result = await api<SnapshotPlan>(endpoint + '/deploy', 'POST', { snapshot, select: selection, apply, fingerprint: review?.fingerprint });
    setReview(result);
    if (result.status === 'created') refresh();
  });
  return <Panel title="Install selected assets" description="Changes create separate copies. Nothing publishes or sends. Selecting Overview replaces your personal layout.">
    <div className="ov-stack-sm">
      <TextArea label="Snapshot JSON" rows={7} value={raw} isDisabled={action.busy} onChange={value => {
        setRaw(value); setReview(undefined); setSelection(available(value).filter(kind => kind !== 'overview'));
      }} />
      {choices.map(kind => <Switch key={kind} label={assetLabels[kind]} value={selection.includes(kind)} isDisabled={action.busy}
        onChange={enabled => {
          setReview(undefined); setSelection(current => enabled ? [...current, kind] : current.filter(k => k !== kind));
        }} />)}
      {review ? <div className="ov-stack-sm" role="status" style={{ overflowWrap: 'anywhere' }}>
        <Text weight="semibold">{review.status === 'ready' ? 'Review before installing' : review.status === 'created' ? 'Installed' : 'Already installed'}
          {review.id ? ' · ' + review.id.slice(0, 8) : ''}</Text>
        {review.summary.map(line => <Text key={line}>{line}</Text>)}
      </div> : null}
      <Feedback error={action.error} />
      <FormActions>
        {review?.status === 'ready' ? <Button label="Install configuration" variant="primary" isLoading={action.busy} onClick={() => submit(true)} /> :
          <Button label="Review configuration" isLoading={action.busy} isDisabled={!raw.trim()} onClick={() => submit(false)} />}
      </FormActions>
    </div>
  </Panel>;
}

function History({ history, refresh }: Refresh & { history: SnapshotCatalogue['history'] }) {
  const [pending, setPending] = useState<string>();
  const action = useAction();
  return <Panel title="Your deployment history" description="Use the snapshot number to find copies in their workspace. Rollback archives untouched assets and restores any replaced layout.">
    {history.length ? <Rows>{history.map(entry => <li key={entry.id}>
      <div>
        <Text weight="semibold">Snapshot {entry.id.slice(0, 8)} · {date(entry.applied)}</Text>
        <Text type="supporting" color="secondary">{entry.selection.map(k => assetLabels[k]).join(' · ')}</Text>
      </div>
      {entry.rolledBack ? <StatusBadge label={'Rolled back ' + date(entry.rolledBack)} /> :
        <Button label="Roll back" size="sm" onClick={() => setPending(entry.id)} isDisabled={action.busy} />}
    </li>)}</Rows> : <Empty title="No deployments yet" description="Your latest 50 installations will appear here." />}
    <Feedback error={action.error} />
    {pending ? <ConfirmDialog title={'Roll back snapshot ' + pending.slice(0, 8) + '?'} actionLabel="Roll back"
      description="Changed or linked assets can prevent the entire rollback. Existing source records stay untouched."
      onClose={() => setPending(undefined)} busy={action.busy} onConfirm={() => void action.run(async () => {
        setPending(undefined);
        await api(endpoint + '/rollback', 'POST', { id: pending });
        refresh();
      }, 'Snapshot rolled back.')} /> : null}
  </Panel>;
}

export function WorkspaceSnapshots() {
  const user = useUser();
  const data = useResource<SnapshotCatalogue>(user.role === 'admin' ? endpoint : null);
  if (user.role !== 'admin') return <Empty title="Administrator access required" />;
  return <div className="ov-stack">
    <PageHeader title="Client snapshots" description="Move configuration between independent installations." back={{ href: '/settings/workspaces', label: 'Workspaces' }} />
    {data.data ? <>
      <ExportPanel options={data.data.options} />
      <DeployPanel refresh={data.refresh} />
      <History history={data.data.history} refresh={data.refresh} />
    </> : <AsyncState loading={data.loading} error={data.error} retry={data.refresh} />}
  </div>;
}
