'use client';

import { useEffect, useRef, useState } from 'react';
import { Button } from '@astryxdesign/core/Button';
import { CheckboxInput } from '@astryxdesign/core/CheckboxInput';
import { TextInput } from '@astryxdesign/core/TextInput';
import { Text } from '@astryxdesign/core/Text';
import type { ImportRun, ImportUndoSummary } from '@/contracts';
import { api, date, number, saveFile, useAction, useResource } from '../client';
import { AsyncState, Feedback, FormActions, Modal } from '../ui';

type Props = { onClose: () => void; onBack: () => void; onImported: () => void };

export function ImportHistory({ onClose, onBack, onImported }: Props) {
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState<ImportRun>();
  const history = useResource<ImportRun[]>('/crm/imports?page=' + page);
  if (selected) return <UndoReview run={selected} onClose={onClose} onBack={() => setSelected(undefined)} onImported={onImported} />;
  return <Modal title="Contact import history" onClose={onClose}>
    <Text type="supporting" color="secondary">You can review changes for seven days after the import finishes. Dry runs and uploads without saved changes stay off this list.</Text>
    {!history.data ? <AsyncState loading={history.loading} error={history.error} retry={history.refresh} /> :
      !history.data.length ? <Text>No imports available for review.</Text> :
        history.data.slice(0, 10).map(run => <div key={run.id} className="ov-actions ov-actions--between">
          <div className="ov-cell" style={{ minWidth: 0, overflowWrap: 'anywhere' }}>
            <Text weight="semibold">{run.fileName}</Text>
            <Text type="supporting" color="secondary">{date(run.finishedAt)} · {number(run.total)} rows</Text>
          </div>
          <Button label="Review" size="sm" onClick={() => setSelected(run)} />
        </div>)}
    <FormActions>
      <Button label="Back to upload" onClick={onBack} />
      {page > 1 ? <Button label="Previous" onClick={() => setPage(page - 1)} /> : null}
      {(history.data?.length ?? 0) > 10 ? <Button label="Next" onClick={() => setPage(page + 1)} /> : null}
    </FormActions>
  </Modal>;
}

export function UndoReview({ run, onClose, onBack, onImported }: Props & { run: ImportRun }) {
  const path = '/crm/imports/' + run.id + '/undo';
  const review = useResource<ImportUndoSummary>(path);
  const [sourceRow, setSourceRow] = useState('');
  const [engineId, setEngineId] = useState('');
  const [verified, setVerified] = useState(false);
  const [confirmed, setConfirmed] = useState(false);
  const [progress, setProgress] = useState<ImportUndoSummary>();
  const current = progress ?? review.data;
  const action = useAction();
  const stopped = useRef(false);
  useEffect(() => {
    stopped.current = false;
    return () => { stopped.current = true; };
  }, []);
  async function reconcile() {
    if (!verified) return;
    const result = await api<ImportUndoSummary>(path + '/reconcile', 'POST', {
      row: Number(sourceRow), contactId: Number(engineId), confirm: true,
    });
    setProgress(result);
    setConfirmed(false);
    setSourceRow('');
    setEngineId('');
    setVerified(false);
  }
  async function undo() {
    if (!confirmed || !current?.pending) return;
    stopped.current = false;
    let next = current;
    while (next.pending && !stopped.current) {
      next = await api<ImportUndoSummary>(path, 'POST', { confirm: true });
      setProgress(next);
    }
    setConfirmed(false);
    onImported();
  }
  return <Modal title="Review contact import" onClose={onClose}>
    <div className="ov-cell" style={{ overflowWrap: 'anywhere' }}>
      <Text weight="semibold">{run.fileName}</Text>
      <Text type="supporting" color="secondary">{date(run.finishedAt)} · {number(run.total)} rows</Text>
    </div>
    {!current ? <AsyncState loading={review.loading} error={review.error} retry={review.refresh} /> : <>
      <div className="ov-stack-sm" role="status">
        <Text weight="semibold">{current.pending ? number(current.pending) + ' rows to review' : current.uncertain ? 'Check unconfirmed changes' : 'Review finished'}</Text>
        {current.reviewed ? <Text>{number(current.restoredFields)} fields restored · {number(current.withdrawn)} opt-ins withdrawn · {number(current.conflicts)} rows with conflicts</Text> : null}
        {current.uncertain ? <Text>Check {number(current.uncertain)} unconfirmed rows in the audience engine. Undo skips these rows.</Text> : null}
      </div>
      {current.conflicts || current.uncertain ? <>
        <Text type="supporting" color="secondary">Review the original file against each listed row. Later edits and contacts with changed ownership or identity stay untouched.</Text>
        <Button label="Download rows to check" size="sm" isDisabled={action.busy}
          onClick={() => void action.run(async () => saveFile(await api<string>(path + '/issues'), 'contact-import-review.csv', 'text/csv'))} />
      </> : null}
      {current.uncertain ? <details>
        <summary>Verify an unconfirmed row</summary>
        <div className="ov-stack-sm">
          <Text type="supporting">Compare the original file with the audience engine’s history. Only confirm a write you can independently verify. This makes eligible fields available for undo. It never grants consent.</Text>
          <TextInput label="Source row" value={sourceRow} onChange={value => { setSourceRow(value); setVerified(false); }} isDisabled={action.busy} />
          <TextInput label="Audience contact ID" value={engineId} onChange={value => { setEngineId(value); setVerified(false); }} isDisabled={action.busy} />
          <CheckboxInput label="I verified this import wrote the selected contact." value={verified} isDisabled={action.busy} onChange={setVerified} />
          <Button label="Confirm engine write" size="sm" isDisabled={action.busy || !verified || !/^[0-9]+$/.test(sourceRow) || !/^[0-9]+$/.test(engineId)}
            onClick={() => void action.run(reconcile, 'Engine write verified. Review eligible changes before undoing them.')} />
        </div>
      </details> : null}
      {current.pending ? <>
        <Text>Undo restores fields that still match this import. It keeps later edits and never reinstates email permission.</Text>
        {current.created ? <Text type="supporting" color="secondary">New contacts ({number(current.created)}) keep their email address and linked records. Undo clears the other fields this import added.</Text> : null}
        {current.granted ? <Text>Undo suppresses email for contacts whose current opt-in came from this import ({number(current.granted)} granted).</Text> : null}
        <CheckboxInput label="I understand these changes cannot be redone." value={confirmed} isDisabled={action.busy} onChange={setConfirmed} />
      </> : null}
    </>}
    <Feedback error={action.error} />
    <FormActions>
      {action.busy ? <Button label="Pause after this batch" onClick={() => { stopped.current = true; }} /> :
        <Button label={current && !current.pending ? 'Done' : 'Back'} onClick={current && !current.pending ? onClose : onBack} />}
      {current?.pending ? <Button label="Undo eligible changes" variant="destructive" isDisabled={!confirmed} isLoading={action.busy}
        onClick={() => void action.run(undo)} /> : null}
    </FormActions>
  </Modal>;
}
