'use client';

// O3D builder tools: the Insert panel (click to insert after the selected section, or drag), the section toolbar
// (move up/down, duplicate, hide, delete, select section) with keyboard shortcuts, and template placeholder notices.
import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp, CalendarDays, Copy, Eye, EyeOff, MousePointerSquareDashed, Search, Trash2, TriangleAlert } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Component, Editor } from 'grapesjs';
import { Banner } from '@astryxdesign/core/Banner';
import { Button } from '@astryxdesign/core/Button';
import { IconButton } from '@astryxdesign/core/IconButton';
import { Text } from '@astryxdesign/core/Text';
import { TextInput } from '@astryxdesign/core/TextInput';
import type { SavedSection } from '@/contracts/sites';
import { findPagePlaceholders } from '@/templates/placeholders';
import { api, message } from '../client';
import { blockDefinitions, blockGroups } from './blocks';
import type { BlockDefinition } from './blocks';

const sectionTags = new Set(['section', 'header', 'footer', 'nav', 'main', 'aside']);

/** The outermost section-like element containing `component` (or the wrapper child holding it). */
export function topSection(editor: Editor, component: Component | null | undefined): Component | null {
  const wrapper = editor.getWrapper();
  if (!component || !wrapper || component === wrapper) return null;
  let found: Component | null = null;
  let child: Component = component;
  for (let current: Component | undefined = component; current && current !== wrapper; current = current.parent()) {
    if (sectionTags.has(String(current.get('tagName') ?? '').toLowerCase())) found = current;
    child = current;
  }
  return found ?? child;
}

const placeholderOf = (component: Component | null | undefined) => {
  for (let current = component; current; current = current.parent()) {
    const attrs = current.getAttributes();
    const kind = attrs['data-ov-placeholder'] ?? (/\bov-ph-(required|optional)\b/.exec(String(attrs.class ?? current.getClasses().join(' ')))?.[1])
      ?? (attrs['data-ov-sample'] != null ? 'required' : undefined);
    if (kind === 'required' || kind === 'optional') return { component: current, kind: kind as 'required' | 'optional', hint: String(attrs['data-ov-hint'] ?? '') };
  }
  return null;
};

/** Every component still marked as a placeholder, in page order. */
export function placeholderComponents(editor: Editor, kind?: 'required' | 'optional') {
  const wrapper = editor.getWrapper();
  if (!wrapper) return [];
  return wrapper.find('[data-ov-placeholder], [data-ov-sample], .ov-ph-required, .ov-ph-optional').filter(item => !kind || placeholderOf(item)?.kind === kind);
}

// Nested content stays inside the selected grid column, while entire sections
// keep their original before/after placement. Only models from this canvas are used.
type Position = { anchor: Component; before: boolean } | { column: Component; at: number };
const columnSelector = '.ovp-grid-2 > div, .ovp-grid-3 > div, .ovp-grid-4 > div';
function isColumn(item: Component) {
  return item.get('tagName') === 'div' && item.get('droppable') !== false
    && Boolean(item.parent()?.getClasses().some(name => /^ovp-grid-[234]$/.test(name)));
}

function selectedColumn(editor: Editor) {
  let child: Component | undefined;
  for (let current: Component | undefined = editor.getSelected(); current; current = current.parent()) {
    if (isColumn(current)) return { column: current, child };
    child = current;
  }
}

function placement(editor: Editor, block: BlockDefinition, drop?: DragEvent): Position | undefined {
  if (block.category === 'Basics' || block.category === 'Forms' || ['spacer', 'divider'].includes(block.id)) {
    if (!drop) {
      const spot = selectedColumn(editor);
      if (spot) return { column: spot.column, at: spot.child ? spot.child.index() + 1 : spot.column.components().length };
    } else {
      const column = editor.getWrapper()?.find(columnSelector).reverse().find(item =>
        isColumn(item) && item.getEl()?.contains(drop.target as Node));
      if (column) {
        const next = column.components().find((item: Component) => {
          const rect = item.getEl()?.getBoundingClientRect();
          return rect && drop.clientY < rect.top + rect.height / 2;
        });
        return { column, at: next?.index() ?? column.components().length };
      }
    }
  }
  if (!drop) return;
  const anchor = editor.getWrapper()?.components().find((component: Component) => component.getEl()?.contains(drop.target as Node));
  const rect = anchor?.getEl()?.getBoundingClientRect();
  return anchor && rect ? { anchor, before: drop.clientY < rect.top + rect.height / 2 } : undefined;
}

/** Inserts block content in a selected column or after the selected section. */
export function insertContent(editor: Editor, content: BlockDefinition['content'], activate = false, position?: Position) {
  const wrapper = editor.getWrapper();
  if (!wrapper) return;
  const section = position && 'anchor' in position ? position.anchor : topSection(editor, editor.getSelected());
  const nested = position && 'column' in position ? position : null;
  const parent = nested?.column ?? section?.parent() ?? wrapper;
  const before = position && 'before' in position && position.before;
  const at = nested?.at ?? (section ? section.index() + (before ? 0 : 1) : parent.components().length);
  const added = parent.components().add(content as never, { at });
  const first = (Array.isArray(added) ? added[0] : added) as Component | undefined;
  if (!first) return;
  editor.select(first);
  first.view?.el?.scrollIntoView?.({ behavior: 'smooth', block: 'center' });
  if (activate) first.trigger('active');
}

export function InsertPanel({ editor, ready, onBookingButton }: { editor: Editor | null; ready: boolean; onBookingButton: () => void }) {
  const [query, setQuery] = useState('');
  const [saved, setSaved] = useState<SavedSection[]>();
  const [savedError, setSavedError] = useState<string>();
  const loadSaved = useCallback(() => api<{ items: SavedSection[] }>('/sites/sections').then(result => setSaved(result.items), cause => setSavedError(message(cause))), []);
  useEffect(() => { void loadSaved(); }, [loadSaved]);
  const q = query.trim().toLowerCase();
  const matches = (label: string, group: string) => !q || `${label} ${group}`.toLowerCase().includes(q);
  const grouped = useMemo(() => blockGroups.map(group => ({ group, items: blockDefinitions.filter(block => (block.group ?? 'Layout') === group) })), []);
  const activeDrag = useRef<AbortController | null>(null);
  useEffect(() => () => activeDrag.current?.abort(), [editor]);
  const dragStart = (block: BlockDefinition, event: React.DragEvent) => {
    const canvas = editor?.Canvas.getDocument();
    if (!editor || !canvas) return;
    // A native drag crosses into the iframe without the pointer events that
    // GrapesJS's custom sorter expects. Insert through the same model as a click.
    activeDrag.current?.abort();
    const controller = new AbortController();
    activeDrag.current = controller;
    const options = { capture: true, signal: controller.signal };
    const type = 'application/x-ownvero-crm-section';
    event.dataTransfer.setData(type, block.id);
    event.dataTransfer.effectAllowed = 'copy';
    const receive = (drag: DragEvent) => {
      if (!drag.dataTransfer?.types.includes(type)) return;
      drag.preventDefault();
      drag.stopPropagation();
      drag.dataTransfer.dropEffect = 'copy';
      if (drag.type !== 'drop') return;
      controller.abort();
      // Never insert HTML or arbitrary block identifiers supplied by a drag source.
      if (drag.dataTransfer.getData(type) !== block.id) return;
      insertContent(editor, block.content, block.activate, placement(editor, block, drag));
    };
    canvas.addEventListener('dragenter', receive, options);
    canvas.addEventListener('dragover', receive, options);
    canvas.addEventListener('drop', receive, options);
  };
  return <div className="ov-stack-sm">
    <Text type="supporting" color="secondary">Select a column to insert text, media or forms inside it. Drag a section to place it above or below another.</Text>
    <TextInput label="Find a section" isLabelHidden size="sm" placeholder="Find a section or block" value={query} onChange={setQuery} startIcon={<Search size={14} />} hasClear />
    {grouped.map(({ group, items }) => {
      const shown = items.filter(item => matches(item.label, group));
      const booking = group === 'Forms & booking' && matches('Booking button', group);
      if (!shown.length && !booking) return null;
      return <div key={group} className="ov-sites-insert-group">
        <Text type="supporting" weight="semibold" color="secondary">{group}</Text>
        <div className="ov-sites-insert-grid">
          {shown.map(block => <button key={block.id} type="button" className="ov-sites-insert-item" draggable={ready} disabled={!ready}
            onDragStart={event => dragStart(block, event)} onDragEnd={() => activeDrag.current?.abort()}
            onClick={() => editor && insertContent(editor, block.content, block.activate, placement(editor, block))} aria-label={`Add ${block.label}`} title={`Add ${block.label}`}>
            <span aria-hidden="true" dangerouslySetInnerHTML={{ __html: block.media }} />
            <span>{block.label}</span>
          </button>)}
          {booking ? <button type="button" className="ov-sites-insert-item" disabled={!ready} onClick={onBookingButton} aria-label="Add booking button" title="Add a booking button">
            <CalendarDays size={28} aria-hidden="true" strokeWidth={1.6} /><span>Booking button</span>
          </button> : null}
        </div>
      </div>;
    })}
    <div className="ov-sites-insert-group">
      <Text type="supporting" weight="semibold" color="secondary">Saved sections</Text>
      {savedError ? <Banner status="error" title={savedError} endContent={<Button size="sm" label="Retry" onClick={() => { setSavedError(undefined); void loadSaved(); }} />} /> : null}
      {!saved ? <Text type="supporting" color="secondary">Loading saved sections…</Text>
        : !saved.filter(item => matches(item.name, item.category ?? 'Saved')).length ? <Text type="supporting" color="secondary">{q ? 'No saved sections match.' : 'Select a section and choose “Save section” in the toolbar to reuse it here.'}</Text>
          : <ul className="ov-sites-saved">{saved.filter(item => matches(item.name, item.category ?? 'Saved')).map(item => <li key={item.id}>
            <span>{item.name}{item.category && item.category !== 'Saved' ? <Text type="supporting" color="secondary"> · {item.category}</Text> : null}</span>
            <span className="ov-actions">
              <Button size="sm" variant="secondary" label="Insert" isDisabled={!ready} onClick={() => {
                if (!editor) return;
                // Only element-specific (#id) rules travel with a section; class styles come from this page's theme.
                const own = item.css.match(/(@media[^{]+\{)?#[\w-]+[^{]*\{[^}]*\}\}?/g)?.join('') ?? '';
                insertContent(editor, item.html + (own ? `<style>${own}</style>` : ''));
              }} />
              <Button size="sm" variant="ghost" label="Delete" onClick={async () => {
                try { await api(`/sites/sections/${item.id}`, 'DELETE'); void loadSaved(); } catch (cause) { setSavedError(message(cause)); }
              }} />
            </span>
          </li>)}</ul>}
    </div>
  </div>;
}

/** Accessible alternatives to dragging nested blocks. GrapesJS move() takes
 * insertion offsets before removal, so down one row targets index + 2. */
export function ColumnTools({ editor }: { editor: Editor }) {
  const spot = selectedColumn(editor);
  if (!spot?.child) return null;
  const { column, child } = spot;
  const grid = column.parent();
  if (!grid) return null;
  const columns = grid.components().filter((item: Component) => isColumn(item));
  const index = columns.indexOf(column);
  const row = child.index();
  const move = (destination: Component, at?: number) => {
    child.move(destination, { at: at ?? destination.components().length });
    editor.select(child);
    child.getEl()?.scrollIntoView({ block: 'nearest' });
  };
  return <div className="ov-sites-hint" role="group" aria-label="Column layout">
    <Text type="supporting">Column {index + 1} of {columns.length} · Block {row + 1} of {column.components().length}</Text>
    <div className="ov-actions">
      <IconButton size="sm" variant="ghost" label="Move block up" icon={<ArrowUp size={16} />} isDisabled={row <= 0} onClick={() => move(column, row - 1)} />
      <IconButton size="sm" variant="ghost" label="Move block down" icon={<ArrowDown size={16} />} isDisabled={row >= column.components().length - 1} onClick={() => move(column, row + 2)} />
      <IconButton size="sm" variant="ghost" label="Move block to previous column" icon={<ArrowLeft size={16} />} isDisabled={index <= 0} onClick={() => move(columns[index - 1])} />
      <IconButton size="sm" variant="ghost" label="Move block to next column" icon={<ArrowRight size={16} />} isDisabled={index < 0 || index >= columns.length - 1} onClick={() => move(columns[index + 1])} />
    </div>
  </div>;
}

/** Toolbar for the section holding the current selection. Alt+↑/↓ move it, Alt+D duplicates it, Alt+H hides it. */
export function SectionToolbar({ editor, selection, onSave, onSettings }: { onSettings: () => void; editor: Editor | null; selection: number; onSave: () => void }) {
  const [, force] = useState(0);
  const selected = editor?.getSelected();
  const section = editor ? topSection(editor, selected) : null;
  const placeholder = placeholderOf(selected);
  const unchanged = placeholder?.kind === 'required' && placeholder.component.getAttributes()['data-ov-sample'] != null
    && findPagePlaceholders(placeholder.component.toHTML()).some(item => item.kind === 'required');
  const required = editor ? placeholderComponents(editor, 'required').length : 0;
  const destinations = editor?.getWrapper()?.find('a[href^="/replace-link/"], [data-ownvero-crm-countdown]').filter(item => {
    const attrs = item.getAttributes();
    return attrs.href || attrs['data-ownvero-crm-countdown'] === attrs['data-ov-sample-countdown'];
  }) ?? [];
  void selection;

  const act = useCallback((action: 'up' | 'down' | 'duplicate' | 'hide' | 'delete' | 'select') => {
    if (!editor) return;
    const target = topSection(editor, editor.getSelected());
    const parent = target?.parent();
    if (!target || !parent) return;
    const index = target.index();
    const siblings = parent.components();
    if (action === 'up' || action === 'down') {
      const to = action === 'up' ? index - 1 : index + 1;
      if (to < 0 || to >= siblings.length) return;
      siblings.remove(target, { temporary: true } as never);
      siblings.add(target, { at: to });
      editor.select(target);
    } else if (action === 'duplicate') {
      const [copy] = [siblings.add(target.clone(), { at: index + 1 })].flat() as Component[];
      if (copy) editor.select(copy);
    } else if (action === 'hide') {
      if (target.getAttributes()['data-ov-hidden']) target.removeAttributes('data-ov-hidden');
      else target.addAttributes({ 'data-ov-hidden': 'true' });
    } else if (action === 'delete') {
      const next = siblings.at(index + 1) ?? siblings.at(index - 1);
      target.remove();
      if (next) editor.select(next); else editor.select(undefined as never);
    } else {
      editor.select(target);
    }
    target.view?.el?.scrollIntoView?.({ behavior: 'smooth', block: 'nearest' });
    force(value => value + 1);
  }, [editor]);

  useEffect(() => {
    if (!editor) return;
    const keys: [string, string, Parameters<typeof act>[0]][] = [
      ['ov:section-up', '⌥+up', 'up'], ['ov:section-down', '⌥+down', 'down'], ['ov:section-duplicate', '⌥+d', 'duplicate'], ['ov:section-hide', '⌥+h', 'hide'],
    ];
    for (const [id, key, action] of keys) editor.Keymaps.add(id, key, () => act(action), { prevent: true });
    return () => { for (const [id] of keys) editor.Keymaps.remove(id); };
  }, [editor, act]);

  const nextPlaceholder = () => {
    if (!editor) return;
    const all = placeholderComponents(editor, 'required');
    if (!all.length) return;
    const current = all.findIndex(item => item === placeholder?.component);
    const target = all[(current + 1) % all.length];
    editor.select(target);
    target.view?.el?.scrollIntoView?.({ behavior: 'smooth', block: 'center' });
    force(value => value + 1);
  };

  const hidden = Boolean(section?.getAttributes()['data-ov-hidden']);
  const index = section?.index() ?? -1;
  const count = section?.parent()?.components().length ?? 0;
  return <div className="ov-sites-section-bar" role="toolbar" aria-label="Section tools">
    {section ? <>
      <span className="ov-sites-section-name" title={section.getName()}>{hidden ? 'Hidden · ' : ''}{section.getName()}</span>
      <IconButton size="sm" variant="ghost" label="Select the whole section" tooltip="Select section" icon={<MousePointerSquareDashed size={16} />} onClick={() => act('select')} />
      <IconButton size="sm" variant="ghost" label="Move section up (Alt+Up)" tooltip="Move up · Alt+↑" icon={<ArrowUp size={16} />} isDisabled={index <= 0} onClick={() => act('up')} />
      <IconButton size="sm" variant="ghost" label="Move section down (Alt+Down)" tooltip="Move down · Alt+↓" icon={<ArrowDown size={16} />} isDisabled={index < 0 || index >= count - 1} onClick={() => act('down')} />
      <IconButton size="sm" variant="ghost" label="Duplicate section (Alt+D)" tooltip="Duplicate · Alt+D" icon={<Copy size={16} />} onClick={() => act('duplicate')} />
      <IconButton size="sm" variant="ghost" label={hidden ? 'Show section to visitors (Alt+H)' : 'Hide section from visitors (Alt+H)'} tooltip={hidden ? 'Show · Alt+H' : 'Hide · Alt+H'}
        icon={hidden ? <Eye size={16} /> : <EyeOff size={16} />} aria-pressed={hidden} onClick={() => act('hide')} />
      <IconButton size="sm" variant="ghost" label="Delete section" tooltip="Delete (undo with Ctrl+Z)" icon={<Trash2 size={16} />} onClick={() => act('delete')} />
      <Button size="sm" variant="ghost" label="Save section" onClick={onSave} />
    </> : <Text type="supporting" color="secondary">Click a section on the page to move, duplicate, hide or delete it.</Text>}
    <span className="ov-sites-section-spacer" />
    {destinations.length ? <Button size="sm" variant="secondary" label={`${destinations.length} links or dates to set`} onClick={() => {
      const current = destinations.findIndex(item => item === selected);
      const target = destinations[(current + 1) % destinations.length];
      editor?.select(target);
      target.view?.el?.scrollIntoView?.({ block: 'center' });
      onSettings();
    }} /> : null}
    {required ? <Button size="sm" variant="secondary" icon={<TriangleAlert size={14} />} label={`${required} placeholder${required === 1 ? '' : 's'} to replace`} onClick={nextPlaceholder} /> : null}
    {placeholder ? <div className="ov-sites-placeholder-note" role="note" data-kind={placeholder.kind}>
      <Text type="supporting">{placeholder.kind === 'required' ? 'Needs your real content: ' : 'Suggestion: '}{placeholder.hint || 'replace the sample content'}.</Text>
      {unchanged ? <Text type="supporting">Double-click to edit the sample text before confirming.</Text> : null}
      <Button size="sm" variant="secondary" label="Done, it’s my content" isDisabled={unchanged} onClick={() => {
        placeholder.component.removeAttributes(['data-ov-placeholder', 'data-ov-hint', 'data-ov-sample']);
        placeholder.component.removeClass(['ov-ph-required', 'ov-ph-optional']);
        force(value => value + 1);
      }} />
    </div> : null}
  </div>;
}
