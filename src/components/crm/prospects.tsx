'use client';

import { useState } from 'react';
import { Plus } from 'lucide-react';
import { Button } from '@astryxdesign/core/Button';
import { CheckboxInput } from '@astryxdesign/core/CheckboxInput';
import { FileInput } from '@astryxdesign/core/FileInput';
import { Selector } from '@astryxdesign/core/Selector';
import { Text } from '@astryxdesign/core/Text';
import { TextArea } from '@astryxdesign/core/TextArea';
import { TextInput } from '@astryxdesign/core/TextInput';
import type { OwnveroLeadsCompany, OwnveroLeadsReview } from './ownvero-leads-file';
import NextLink from '@/components/intent-link';
import { prospectSources, prospectStates, type Prospect, type ProspectPage } from '@/contracts/prospects';
import { api, date, useAction, useFields, useResource } from '../client';
import { useUser } from '../shell';
import { AsyncState, ConfirmDialog, Empty, Feedback, FormActions, Modal, PageHeader, Pager, Panel, Rows, StatusBadge } from '../ui';

const sourceOptions = Object.entries(prospectSources).map(([value, label]) => ({ value, label }));
const statuses = [{ value: 'all', label: 'All statuses' }, ...Object.entries(prospectStates).map(([value, label]) => ({ value, label }))];

function ProspectEditor({ current, imported, onClose, onSave }: {
  current?: Prospect; imported?: OwnveroLeadsCompany; onClose: () => void; onSave: () => void;
}) {
  const action = useAction();
  const [confirmed, setConfirmed] = useState(false);
  const details = useFields({
    name: current?.name ?? imported?.name ?? '', domain: current?.domain ?? imported?.domain ?? '', industry: current?.industry ?? imported?.industry ?? '',
    city: current?.city ?? '', country: current?.country ?? '', reference: imported?.reference ?? '', rights: '',
  });
  const [source, setSource] = useState<string>(imported ? 'ownvero_leads' : current?.evidence[0].source ?? 'supplied');

  return <Modal title={current ? `Enrich ${current.name}` : 'Add company prospect'} onClose={onClose}>
    <form className="ov-stack-sm" onSubmit={event => {
      event.preventDefault();
      void action.run(async () => {
        const { name, domain, ...fields } = details.values;
        const data = { ...fields, confirmed, source };
        if (current) await api(`/crm/prospects/${current.id}/enrich`, 'POST', { ...data, version: current.version });
        else await api('/crm/prospects', 'POST', { ...data, name, domain });
        onSave();
      }, current ? 'Prospect updated.' : 'Prospect added.');
    }}>
      <Text type="supporting" color="secondary">Record company facts only. Leave out personal details, private links and contact information.</Text>
      {!current ? <>
        <TextInput label="Company name" isReadOnly={!!imported} isRequired {...details.field('name')} />
        <TextInput label="Company domain" isReadOnly={!!imported} isRequired description="Enter the domain without https:// or a path." {...details.field('domain')} />
      </> : <Text>{current.domain}</Text>}
      <TextInput label="Industry" {...details.field('industry')} />
      <div className="ov-form-grid">
        <TextInput label="City" {...details.field('city')} />
        <TextInput label="Country" {...details.field('country')} />
      </div>
      <Selector label="Source" isDisabled={!!imported} value={source} options={sourceOptions} onChange={value => setSource(value || 'supplied')} />
      <TextInput label="Source reference" isReadOnly={!!imported} description={imported ? "Source origin and observation date from the shortlist." : "Use a document reference or public listing."} isRequired {...details.field('reference')} />
      <TextArea label="Permission to store and use this data" isRequired description="Identify the applicable licence or written permission." {...details.field('rights')} />
      <CheckboxInput label="I checked that this source allows internal research and CRM use." value={confirmed} onChange={value => setConfirmed(value === true)} />
      <Feedback error={action.error} />
      <FormActions>
        <Button label="Cancel" isDisabled={action.busy} onClick={onClose} />
        <Button type="submit" variant="primary" label={current ? 'Save research' : 'Add prospect'} isLoading={action.busy} isDisabled={!confirmed} />
      </FormActions>
    </form>
  </Modal>;
}

const empty = { q: '', country: '', industry: '', status: '' };
const operations = {
  import: {
    label: 'Add to CRM',
    description: 'Create a CRM company or link an existing company with this exact domain. Source notes stay private. No person, email address or marketing permission will be added.',
  },
  suppress: {
    label: 'Suppress domain',
    description: 'Prevent this domain from being added or imported again through Prospects across this installation. Existing CRM records and channel consent stay unchanged. This action is permanent.',
  },
  check: {
    label: 'Check CRM',
    description: 'Look for an exact domain match and link the company if available. This check will never issue another create request.',
  },
};
type Decision = { prospect: Prospect; operation: keyof typeof operations };

export function CompanyProspects() {
  const allowed = useUser().role !== 'analyst';
  const [shortlist, setShortlist] = useState(false);
  const [editor, setEditor] = useState<Prospect | 'new'>();
  const [decision, setDecision] = useState<Decision>();
  const action = useAction();
  const [page, setPage] = useState(1);
  const [query, setQuery] = useState(empty);
  const search = useFields(empty);
  const params = new URLSearchParams({ ...query, page: String(page) });
  const list = useResource<ProspectPage>(allowed ? '/crm/prospects?' + params : null);
  if (!allowed) return <Empty title="Company research requires marketer access" />;
  const reset = () => { search.setValues(empty); setQuery(empty); setPage(1); };
  const busy = list.loading || action.busy;
  const confirm = () => {
    if (!decision) return;
    const { prospect, operation } = decision;
    void action.run(async () => {
      try {
        await api(`/crm/prospects/${prospect.id}/${operation}`, 'POST', { version: prospect.version, confirm: true });
      } finally {
        setDecision(undefined);
        list.refresh();
      }
    }, operation === 'suppress' ? `${prospect.domain} suppressed.` : `${prospect.name} linked to CRM.`);
  };
  return <div className="ov-stack">
    <PageHeader title="Company prospects" back={{ href: '/crm/companies', label: 'Companies' }}
      description="Keep research private until you choose which companies to add to CRM."
      actions={<>
        <Button label="Ownvero Leads CSV" onClick={() => setShortlist(true)} />
        <Button label="Add prospect" icon={<Plus size={16} />} variant="primary" onClick={() => setEditor('new')} />
      </>} />
    <Panel>
      <form className="ov-toolbar" onSubmit={event => { event.preventDefault(); setPage(1); setQuery(search.values); }}>
        <TextInput label="Name, domain or city" type="search" startIcon="search" width={220} {...search.field('q')} />
        <TextInput label="Industry" width={150} {...search.field('industry')} />
        <TextInput label="Country" width={150} {...search.field('country')} />
        <Selector label="Status" width={156} value={search.values.status || 'all'} options={statuses}
          onChange={value => search.field('status').onChange(value && value !== 'all' ? value : '')} />
        <div className="ov-actions">
          <Button type="submit" label="Search" isDisabled={busy} />
          {Object.values(search.values).some(Boolean) || Object.values(query).some(Boolean)
            ? <Button label="Reset" variant="ghost" onClick={reset} /> : null}
        </div>
      </form>
      <Feedback error={action.error} notice={action.notice} />
      <AsyncState loading={list.loading} error={list.error} retry={list.refresh} />
      {list.data?.items.length ? <>
        <Rows>{list.data.items.map(item => <li key={item.id}>
          <span>
            <span className="ov-actions">
              <Text weight="medium">{item.name}</Text>
              <StatusBadge label={prospectStates[item.status]} tone={item.status === 'unconfirmed' ? 'warning' : item.status === 'imported' ? 'success' : 'neutral'} />
            </span>
            <Text type="supporting" color="secondary">{[item.domain, item.industry, item.city, item.country].filter(Boolean).join(' · ')}</Text>
            <details>
              <summary>Sources ({item.evidence.length})</summary>
              <Rows>{item.evidence.map((source, index) => <li key={index}><span>
                <Text weight="medium">{prospectSources[source.source]} · {date(source.recordedAt)}</Text>
                <Text type="supporting">{source.reference}</Text>
                <Text type="supporting" color="secondary">{source.rights}</Text>
              </span></li>)}</Rows>
            </details>
            {item.status === 'unconfirmed' ? <Text type="supporting">Creation is unconfirmed. Check for an exact domain match before taking further action.</Text> : null}
          </span>
          <span className="ov-actions">
            {item.companyId ? <Button label="Open company" size="sm" href={`/crm/companies/${item.companyId}`} as={NextLink} /> : null}
            {item.status === 'ready' ? <>
              <Button label="Enrich" size="sm" isDisabled={busy} onClick={() => setEditor(item)} />
              <Button label="Add to CRM" size="sm" isDisabled={busy} onClick={() => setDecision({ prospect: item, operation: 'import' })} />
            </> : null}
            {item.status === 'unconfirmed' ? <Button label="Check CRM" size="sm" isDisabled={busy} onClick={() => setDecision({ prospect: item, operation: 'check' })} /> : null}
            {item.status !== 'suppressed' ? <Button label="Suppress" variant="ghost" size="sm" isDisabled={busy} onClick={() => setDecision({ prospect: item, operation: 'suppress' })} /> : null}
          </span>
        </li>)}</Rows>
        <Pager page={page} limit={20} total={list.data.total} onPage={setPage} />
      </> : list.data && Object.values(query).some(Boolean) ? <Empty title="No matching companies" action={<Button label="Clear filters" onClick={reset} />} />
        : list.data ? <Empty title="No prospects yet" description="Add a company, its source and the permission that covers CRM use." /> : null}
    </Panel>
    {shortlist ? <Shortlist onClose={() => setShortlist(false)} onSave={() => { reset(); list.refresh(); }} /> : null}
    {editor ? <ProspectEditor current={editor === 'new' ? undefined : editor} onClose={() => setEditor(undefined)}
      onSave={() => { setEditor(undefined); reset(); list.refresh(); }} /> : null}
    {decision ? <ConfirmDialog title={`${operations[decision.operation].label} · ${decision.prospect.domain}`}
      description={operations[decision.operation].description} actionLabel={operations[decision.operation].label}
      destructive={decision.operation === 'suppress'} busy={action.busy} onClose={() => setDecision(undefined)} onConfirm={confirm} /> : null}
  </div>;
}

function Shortlist({ onClose, onSave }: { onClose: () => void; onSave: () => void }) {
  const [review, setReview] = useState<OwnveroLeadsReview>();
  const [selected, select] = useState<OwnveroLeadsCompany>();
  const [page, setPage] = useState(1);
  const action = useAction();
  if (selected && review) return <ProspectEditor imported={selected} onClose={() => select(undefined)} onSave={() => {
    const items = review.items.filter(item => item.domain !== selected.domain);
    onSave();
    if (!items.length) { onClose(); return; }
    setReview({ ...review, items });
    setPage(Math.min(page, Math.ceil(items.length / 5)));
    select(undefined);
  }} />;
  return <Modal title="Ownvero Leads shortlist" onClose={onClose}>
    <div className="ov-stack-sm">
      <Text>Choose a shortlist export. Review each company and confirm your rights before saving it to Prospects.</Text>
      <FileInput label="Shortlist CSV" mode="dropzone" value={null} maxSize={2_000_000} accept=".csv"
        description="Up to 250 rows and 2 MB. The file stays in this browser."
        isLoading={action.busy} isDisabled={action.busy} onChange={next => {
          const file = Array.isArray(next) ? next[0] : next;
          setReview(undefined);
          setPage(1);
          if (file) void action.run(async () => {
            const { parseOwnveroLeads } = await import('./ownvero-leads-file');
            setReview(parseOwnveroLeads(await file.text()));
          });
        }} />
      <Feedback error={action.error} />
      {review ? <>
        <div role="status">{review.items.length} to review · {review.skipped} skipped</div>
        <Text type="supporting" color="secondary">We skip person rows, duplicate domains and records without a valid website and dated source. Emails, phones and contact evidence are excluded.</Text>
        <Rows>{review.items.slice((page - 1) * 5, page * 5).map(item => <li key={item.domain}>
          <span><Text weight="medium">{item.name}</Text>
            <Text type="supporting">{item.domain}</Text>
            <Text type="supporting" color="secondary">{item.reference}</Text>
          </span>
          <Button size="sm" label="Review" onClick={() => select(item)} />
        </li>)}</Rows>
        <Pager page={page} limit={5} total={review.items.length} onPage={setPage} />
      </> : null}
      <FormActions><Button label="Close" onClick={onClose} /></FormActions>
    </div>
  </Modal>;
}
