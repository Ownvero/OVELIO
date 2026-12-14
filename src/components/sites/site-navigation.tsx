'use client';

import { useState } from 'react';
import { Banner } from '@astryxdesign/core/Banner';
import { Button } from '@astryxdesign/core/Button';
import { Selector } from '@astryxdesign/core/Selector';
import { Switch } from '@astryxdesign/core/Switch';
import { Text } from '@astryxdesign/core/Text';
import { TextInput } from '@astryxdesign/core/TextInput';
import { ArrowDown, ArrowUp, Network } from 'lucide-react';
import type { NavigationEditor, SiteDomain, SiteLink, SiteNavigation } from '@/contracts/sites';
import { api, useAction, useResource } from '../client';
import { useUser } from '../shell';
import { AsyncState, ConfirmDialog, Empty, Feedback, Panel, SlideDrawer } from '../ui';

export function NavigationButton({ onSaved }: { onSaved: () => void }) {
  const [open, setOpen] = useState(false);
  const user = useUser();
  if (user.role === 'analyst') return null;
  return <>
    <Button label="Site navigation" icon={<Network size={16} />} onClick={() => setOpen(true)} />
    {open ? <NavigationDrawer close={() => setOpen(false)} onSaved={() => { setOpen(false); onSaved(); }} /> : null}
  </>;
}

function NavigationDrawer({ close, onSaved }: { close: () => void; onSaved: () => void }) {
  const [domain, setDomain] = useState('workspace');
  const [dirty, setDirty] = useState(false);
  const [discard, setDiscard] = useState<string | null>(null);
  const domains = useResource<{ items: SiteDomain[] }>('/sites/domains');
  const editor = useResource<NavigationEditor>('/sites/navigation' + (domain === 'workspace' ? '' : '?domainId=' + domain));
  const leave = (next: string) => {
    setDirty(false);
    setDiscard(null);
    if (!next) close();
    else setDomain(next);
  };
  const choose = (next: string) => { if (next !== domain) { if (dirty) setDiscard(next); else leave(next); } };
  const action = useAction();
  return <SlideDrawer title="Site navigation" subtitle="Shared header, footer and type" width={660} onClose={() => { if (!action.busy) choose(''); }}>
    <div className="ov-stack">
      {domains.data ? <Selector label="Publishing address" value={domain} isDisabled={action.busy} options={[
        { value: 'workspace', label: 'Workspace address · /s/' },
        ...domains.data.items.map(item => ({ value: item.id, label: item.hostname, description: item.status === 'verified' ? 'Verified' : 'Pending verification' })),
      ]} onChange={value => { if (value) choose(value); }} />
        : <AsyncState loading={domains.loading} error={domains.error} retry={domains.refresh} />}
      {editor.data ? <Menu key={domain} editor={editor.data} changed={() => setDirty(true)} busy={action.busy}
        publish={draft => void action.run(async () => {
          await api('/sites/navigation', 'PUT', { ...draft, domainId: editor.data!.domainId, version: editor.data!.version });
          onSaved();
        }, 'Site navigation updated.')} />
        : <AsyncState loading={editor.loading} error={editor.error} retry={editor.refresh} />}
      <Feedback error={action.error} />
      {discard !== null ? <ConfirmDialog title="Discard menu edits?" description="The published menu will stay unchanged." actionLabel="Discard edits"
        onClose={() => setDiscard(null)} onConfirm={() => leave(discard)} /> : null}
    </div>
  </SlideDrawer>;
}

function Menu({ editor, changed, publish, busy }: {
  editor: NavigationEditor; changed: () => void; publish: (config: SiteNavigation) => void; busy: boolean;
}) {
  const [draft, setDraft] = useState(editor.config);
  const [confirm, setConfirm] = useState(false);
  const update = (patch: Partial<SiteNavigation>) => { setDraft({ ...draft, ...patch }); changed(); };
  const { links } = draft;
  const pages = new Map(editor.pages.map(page => [page.id, page]));
  const available = editor.pages.filter(page => !links.some(link => link.pageId === page.id));
  const roots = links.filter(link => !link.parentId);
  const ordered = roots.flatMap(root => [root, ...links.filter(link => link.parentId === root.pageId)]);
  const missing = links.some(link => !pages.has(link.pageId));
  const invalid = missing || (draft.enabled && !links.length) || links.some(link => !link.label.trim() || link.label.trim().length > 80);
  const edit = (link: SiteLink, patch: Partial<SiteLink>) => update({ links: links.map(row => row === link ? { ...row, ...patch } : row) });
  const move = (link: SiteLink, target: SiteLink) => update({ links: links.map(row => row === link ? target : row === target ? link : row) });
  const remove = (link: SiteLink) => update({ links: links.filter(row => row !== link).map(row => row.parentId === link.pageId ? { ...row, parentId: null } : row) });
  return <>
    <Switch label="Show navigation on selected pages" value={draft.enabled} onChange={enabled => update({ enabled })}
      description="Only published pages appear. A child link stays hidden until its parent is live." />
    <Panel title="Shared style">
      <TextInput label="Header name" value={draft.title} onChange={title => update({ title: title.slice(0, 80) })} placeholder="Your business name" isOptional />
      <TextInput label="Footer text" value={draft.footer} onChange={footer => update({ footer: footer.slice(0, 240) })} placeholder="Copyright or contact information" isOptional />
      <div className="ov-form-grid">
        <Selector label="Page typeface" value={draft.font}
          options={[{ value: 'inherit', label: 'Keep page styles' }, { value: 'sans', label: 'System sans serif' }, { value: 'serif', label: 'Georgia' }]}
          onChange={value => { if (value) update({ font: value as SiteNavigation['font'] }); }} />
        <label className="ov-stack-sm">Accent colour
          <input type="color" value={draft.accent} onChange={event => update({ accent: event.target.value })} style={{ width: '100%', height: 36 }} />
        </label>
      </div>
      <div role="group" aria-label="Menu preview" style={{ borderTop: '4px solid ' + draft.accent, padding: '12px', overflowWrap: 'anywhere',
        color: '#172333', background: 'white', fontFamily: draft.font === 'serif' ? 'Georgia, serif' : 'system-ui, sans-serif' }}>
        <strong>{draft.title}</strong>
        <div className="ov-actions">{roots.map(root => <div key={root.pageId}>{root.label}
          {links.filter(link => link.parentId === root.pageId).map(link => <div key={link.pageId} style={{ borderLeft: '2px solid ' + draft.accent, paddingLeft: 8 }}>{link.label}</div>)}
        </div>)}</div>
        {draft.footer ? <small>{draft.footer}</small> : null}
      </div>
    </Panel>
    <Panel title={`Pages · ${links.length} of 60`} description="Reorder pages within a level. Removing a parent moves its children to the top level.">
      {available.length && links.length < 60 ? <Selector label="Add a page" placeholder="Find a page" hasSearch value=""
        options={available.map(page => ({ value: page.id, label: page.name, description: page.status + ' · ' + page.url }))}
        onChange={value => {
          const page = available.find(item => item.id === value);
          if (page) update({ links: [...links, { pageId: page.id, label: page.name.slice(0, 80), parentId: null }] });
        }} /> : null}
      {!editor.pages.length ? <Empty title="No pages here yet" description="Create a landing page on this address to start your menu." /> : null}
      {missing ? <Banner status="warning" title="Remove unavailable pages before publishing." /> : null}
      {ordered.map(link => {
        const page = pages.get(link.pageId);
        const siblings = links.filter(row => row.parentId === link.parentId);
        const index = siblings.indexOf(link);
        const hasChildren = links.some(row => row.parentId === link.pageId);
        return <div key={link.pageId} className="ov-stack-sm" style={{ padding: '12px 0', paddingLeft: link.parentId ? 20 : 0 }}>
          <Text weight="bold">{page ? page.name + ' · ' + page.status : 'Page unavailable'}</Text>
          <div className="ov-form-grid">
            <TextInput label="Menu label" value={link.label} onChange={label => edit(link, { label: label.slice(0, 80) })} isRequired />
            <Selector label="Parent page" value={link.parentId ?? 'root'} isDisabled={hasChildren}
              options={[{ value: 'root', label: 'Top level' }, ...roots.filter(row => row !== link).map(row => ({ value: row.pageId, label: row.label || 'Untitled' }))]}
              onChange={value => { if (value) edit(link, { parentId: value === 'root' ? null : value }); }} />
          </div>
          <div className="ov-actions">
            <Button label="Up" size="sm" icon={<ArrowUp size={14} />} isDisabled={index === 0} onClick={() => move(link, siblings[index - 1])} />
            <Button label="Down" size="sm" icon={<ArrowDown size={14} />} isDisabled={index === siblings.length - 1} onClick={() => move(link, siblings[index + 1])} />
            <Button label="Remove" size="sm" variant="ghost" onClick={() => remove(link)} />
          </div>
        </div>;
      })}
    </Panel>
    <div className="ov-actions ov-actions--end">
      {editor.previous ? <Button label="Load previous version" variant="ghost" onClick={() => update(editor.previous!)} /> : null}
      <Button variant="primary" isDisabled={invalid || busy} label="Publish navigation" onClick={() => setConfirm(true)} />
    </div>
    {confirm ? <ConfirmDialog title="Publish this navigation?" destructive={false} busy={busy}
      description={draft.enabled ? 'Selected live pages will show this header and footer immediately. Drafts will use them when published.' : 'This removes shared navigation from live pages on this address.'}
      actionLabel="Publish" onClose={() => setConfirm(false)} onConfirm={() => { setConfirm(false); publish(draft); }} /> : null}
  </>;
}
