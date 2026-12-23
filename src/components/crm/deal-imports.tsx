'use client';

import { useState } from 'react';
import { Download, Undo2 } from 'lucide-react';
import { Button } from '@astryxdesign/core/Button';
import { FileInput } from '@astryxdesign/core/FileInput';
import { Selector } from '@astryxdesign/core/Selector';
import { Text } from '@astryxdesign/core/Text';
import type { Pipeline } from '@/contracts/crm';
import { dealImportLimit, type DealImportBatch, type DealImportInput, type DealImportPreview } from '@/contracts/deal-imports';
import { api, date, saveFile, useAction, useResource } from '../client';
import { useUser } from '../shell';
import { AsyncState, ConfirmDialog, Empty, Feedback, FormActions, PageHeader, Pager, Panel, Rows } from '../ui';
import { columns, mappedDeals, parseDealSheet, type Mapping, type Sheet } from './deal-file';

type Reviewed = { input: DealImportInput; result: DealImportPreview };
const deals = (count: number) => `${count} deal${count === 1 ? '' : 's'}`;
const focusSection = (node: HTMLDivElement | null) => node?.focus();

function Review({ review, pipeline, busy, onEdit, onImport }: {
  review: Reviewed; pipeline: Pipeline; busy: boolean; onEdit: () => void; onImport: () => void;
}) {
  const [page, setPage] = useState(1);
  const { items, issues, id } = review.result;
  const count = issues.length || items.length;
  const offset = (page - 1) * 10;
  const format = new Intl.NumberFormat('en-GB', { style: 'currency', currency: pipeline.currency, minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return <div tabIndex={-1} ref={focusSection} role="group" aria-label="Deal preview">
    <Panel title={id ? `${deals(items.length)} for ${pipeline.name}` : `${count} correction${count === 1 ? '' : 's'} needed`}
      description={id ? 'You will own these open deals. This preview expires after 30 minutes.' : 'No deals have been added. Adjust the mapping or correct the file and choose it again.'}>
      {issues.length ? <Rows>{issues.slice(offset, offset + 10).map(({ row, message }) =>
        <li key={row + message}><span><Text weight="medium">Row {row}</Text>{message}</span></li>)}</Rows>
        : <Rows>{items.slice(offset, offset + 10).map(item => <li key={item.row}>
          <span>
            <Text weight="medium">{item.row} · {item.name}</Text>
            <Text type="supporting" color="secondary">{item.contact} · {item.email}</Text>
          </span>
          <span className="ov-cell" style={{ textAlign: 'end', overflowWrap: 'anywhere', fontVariantNumeric: 'tabular-nums' }}>
            <Text weight="medium">{format.format(item.amount)}</Text>
            <Text type="supporting" color="secondary">{item.stage} · {item.probability}% · {item.expectedCloseDate || 'No close date'}</Text>
          </span>
        </li>)}</Rows>}
      <Pager page={page} limit={10} total={count} onPage={setPage} />
      <FormActions>
        <Button label="Edit mapping" isDisabled={busy} onClick={onEdit} />
        {id ? <Button label={`Import ${deals(items.length)}`} variant="primary" onClick={onImport} isLoading={busy} /> : null}
      </FormActions>
    </Panel>
  </div>;
}

function ImportForm({ pipelines, onSaved }: { pipelines: Pipeline[]; onSaved: () => void }) {
  const [selected, setSelected] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [sheet, setSheet] = useState<Sheet>();
  const [mapping, setMapping] = useState<Mapping>({});
  const [targets, setTargets] = useState(new Map<string, string>());
  const [review, setReview] = useState<Reviewed>();
  const action = useAction();
  const pipeline = pipelines.find(item => item.id === selected) ?? pipelines.find(item => item.isDefault) ?? pipelines[0];
  const stages = pipeline.stages.filter(stage => stage.outcome === 'open');
  const sources = sheet && mapping.stage ? [...new Set(sheet.data.map(row => row[sheet.headers.indexOf(mapping.stage!)].trim()).filter(Boolean))] : [];
  const target = (source: string) => {
    const matches = stages.filter(stage => stage.name.toLowerCase() === source.toLowerCase());
    return targets.get(source) ?? (matches.length === 1 ? matches[0].id : '');
  };

  function choose(next: File | null) {
    if (action.busy) return;
    setFile(next);
    setSheet(undefined);
    setTargets(new Map());
    void action.run(async () => {
      if (!next) return;
      if (!/\.(csv|xlsx)$/i.test(next.name)) throw new Error('Choose a CSV or XLSX file.');
      const csv = /\.xlsx$/i.test(next.name)
        ? await (await import('./contact-workbook')).contactWorkbookCsv(next) : await next.text();
      const parsed = parseDealSheet(next.name, csv);
      setMapping(parsed.mapping);
      setSheet(parsed.sheet);
    });
  }

  function preview() {
    void action.run(async () => {
      if (!sheet || !mapping.name || !mapping.email || !mapping.stage) throw new Error('Map the deal name, contact email and stage.');
      if (!sources.length || sources.some(source => !target(source))) throw new Error('Choose an open destination for each stage.');
      const input: DealImportInput = {
        fileName: sheet.fileName, pipelineId: pipeline.id, rows: mappedDeals(sheet, mapping),
        stages: sources.map(from => ({ from, to: target(from) })),
      };
      setReview({ input, result: await api<DealImportPreview>('/sales/imports/preview', 'POST', input) });
    });
  }

  function commit() {
    void action.run(async () => {
      if (!review?.result.id) return;
      await api<DealImportBatch>(`/sales/imports/${review.result.id}/commit`, 'POST', review.input);
      setReview(undefined);
      setFile(null);
      setSheet(undefined);
      onSaved();
    }, `Imported ${deals(review?.result.items.length ?? 0)} into ${pipeline.name}.`);
  }

  return <div className="ov-stack">
    {review ? <Review review={review} pipeline={pipeline} busy={action.busy} onEdit={() => setReview(undefined)} onImport={commit} />
      : <>
        <Panel title="Source file" description="Use a header row and a unique email for each existing contact. Choose contacts you own or that have no owner."
          action={<Button label="CSV template" size="sm" icon={<Download size={15} />} onClick={() =>
            saveFile(columns.map(column => column.label).join(',') + '\r\n', 'ownvero-crm-deals-template.csv', 'text/csv')} />}>
          <div className="ov-form-grid">
            <Selector label="Destination pipeline" value={pipeline.id} isDisabled={action.busy} options={pipelines.map(item => ({
              label: `${item.name} · ${item.currency}`, value: item.id,
            }))} onChange={id => { setSelected(id || ''); setTargets(new Map()); }} />
            <FileInput label="CSV or XLSX file" value={file} onChange={next => choose(Array.isArray(next) ? next[0] ?? null : next)}
              accept=".csv,.xlsx" maxSize={2_000_000} isDisabled={action.busy} isLoading={action.busy && !sheet} />
          </div>
          <Text type="supporting" color="secondary">Up to {dealImportLimit} deals and 2 MB. For Excel, use values on the first sheet and enter dates as YYYY-MM-DD text.</Text>
        </Panel>
        {!stages.length ? <Empty title="This pipeline has no open stages" description="Select another pipeline or add an open stage in Settings." />
          : sheet ? <Panel title={`Match columns for ${deals(sheet.data.length)}`} description={`Only mapped columns are sent. Blank values default to 0 ${pipeline.currency}. Probability defaults to the stage setting.`}>
            <div className="ov-form-grid ov-form-grid--three">
              {columns.map(column => <Selector key={column.field} label={column.label} isRequired={!column.optional}
                isDisabled={action.busy} placeholder={column.optional ? 'Skip column' : 'Select column'} hasClear
                value={mapping[column.field] || null} options={sheet.headers.map(label => ({ label, value: label }))}
                onChange={value => {
                  setMapping({ ...mapping, [column.field]: value || undefined });
                  if (column.field === 'stage') setTargets(new Map());
                }} />)}
            </div>
            {sources.length ? <>
              <Text weight="medium">Match each source stage to an open stage in {pipeline.name}</Text>
              <div className="ov-form-grid ov-form-grid--three">
                {sources.map(source => <Selector key={source} label={source} placeholder="Select stage" hasClear isDisabled={action.busy}
                  value={target(source) || null} options={stages.map(stage => ({ label: stage.name, value: stage.id }))}
                  onChange={id => setTargets(new Map(targets).set(source, id || ''))} />)}
              </div>
            </> : null}
            <FormActions><Button label="Preview deals" variant="primary" isLoading={action.busy} onClick={preview} /></FormActions>
          </Panel> : null}
      </>}
    <Feedback error={action.error} notice={action.notice} />
  </div>;
}

export function DealImports() {
  const allowed = useUser().role !== 'analyst';
  const [page, setPage] = useState(1);
  const [confirm, setConfirm] = useState<DealImportBatch | null>(null);
  const pipelines = useResource<{ items: Pipeline[] }>(allowed ? '/sales/pipelines' : null);
  const history = useResource<{ items: DealImportBatch[]; more: boolean }>(allowed ? '/sales/imports?page=' + page : null);
  const action = useAction();
  const active = pipelines.data?.items.filter(item => !item.archived);
  if (!allowed) return <Empty title="Deal imports require marketer access" />;
  return <div className="ov-stack">
    <PageHeader title="Import deals" back={{ href: '/sales', label: 'Deals' }}
      description="Add open deals without changing contacts, starting workflows or sending messages." />
    <AsyncState loading={pipelines.loading} error={pipelines.error} retry={pipelines.refresh} />
    {active?.length ? <ImportForm pipelines={active} onSaved={() => { setPage(1); history.refresh(); }} />
      : active ? <Empty title="Create a pipeline first" action={<Button label="Manage pipelines" href="/sales/pipelines" />} /> : null}
    <Panel title="Your imports">
      <AsyncState loading={history.loading} error={history.error} retry={history.refresh} />
      <Feedback error={action.error} />
      {history.data?.items.length ? <Rows>{history.data.items.map(batch => <li key={batch.id}>
        <span><Text weight="medium">{batch.fileName}</Text>
          <Text type="supporting" color="secondary">{batch.pipeline} · {deals(batch.count)} · {date(batch.committedAt)}</Text>
          {batch.reversedAt ? <Text type="supporting">Archived {deals(batch.archived)} on {date(batch.reversedAt)}.
            {batch.skippedRows.length ? ` Kept changed, reassigned or linked rows ${batch.skippedRows.join(', ')}.` : ''}</Text> : null}
        </span>
        {!batch.reversedAt ? <Button label="Undo import" icon={<Undo2 size={15} />} size="sm" onClick={() => setConfirm(batch)}
          isDisabled={history.loading || action.busy} /> : null}
      </li>)}</Rows> : history.data ? <Text color="secondary">Your completed imports will appear here.</Text> : null}
      {page > 1 || history.data?.more ? <FormActions>
        <Button label="Previous" isDisabled={page === 1} onClick={() => setPage(page - 1)} />
        <Button label="Next" isDisabled={!history.data?.more} onClick={() => setPage(page + 1)} />
      </FormActions> : null}
    </Panel>
    {confirm ? <ConfirmDialog title={`Undo ${confirm.fileName}?`} actionLabel="Archive unchanged deals" busy={action.busy}
      description={`This will archive up to ${deals(confirm.count)} in ${confirm.pipeline}. Edited, reassigned and linked deals stay in place. Contacts stay unchanged.`}
      onClose={() => setConfirm(null)} onConfirm={() => void action.run(async () => {
        try {
          await api(`/sales/imports/${confirm.id}/undo`, 'POST', { confirm: true });
        } finally {
          setConfirm(null);
          history.refresh();
        }
      })} /> : null}
  </div>;
}
