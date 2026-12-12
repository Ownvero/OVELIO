'use client';

// OVELIO 3.0 shell pieces (workstream A): the active workspace's sub-navigation, the "More in …" page list, keyboard
// shortcuts with their help dialog, and the admin's setup progress link.
import { ListTree } from 'lucide-react';
import NextLink from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { DropdownMenu } from '@astryxdesign/core/DropdownMenu';
import { Kbd } from '@astryxdesign/core/Kbd';
import { Text } from '@astryxdesign/core/Text';
import type { SetupState } from '@/contracts/setup';
import { useResource } from './client';
import type { Role } from '@/contracts';
import { allowed, locate } from './nav';
import type { NavLeaf, Workspace } from './nav';
import { Modal } from './ui';

/** Every page of the active workspace, grouped, as a horizontal list that scrolls on narrow screens. */
export function Subnav({ workspace, leaves, activeHref }: { workspace: Workspace; leaves: NavLeaf[]; activeHref?: string }) {
  const listRef = useRef<HTMLUListElement>(null);
  const [overflow, setOverflow] = useState(false);
  useEffect(() => {
    const list = listRef.current;
    if (!list?.parentElement) return;
    const row = list.parentElement;
    // Fit complete labels at rest. The list can still be swiped or tabbed through.
    const measure = () => {
      const full = row.clientWidth;
      const tabs = Array.from(list.children) as HTMLElement[];
      const pad = parseFloat(getComputedStyle(list).paddingLeft);
      const gap = parseFloat(getComputedStyle(list).columnGap) || 0;
      const width = (tab: HTMLElement) => tab.getBoundingClientRect().width + gap;
      const total = tabs.reduce((sum, tab) => sum + width(tab), 2 * pad - gap);
      const overflow = total > full + 1;
      setOverflow(overflow);
      const available = full - (overflow ? 42 : 0);
      let start = Math.max(0, tabs.findIndex(tab => tab.querySelector('[aria-current="page"]')));
      let end = start;
      let used = 2 * pad + width(tabs[start]) - gap;
      while (start && used + width(tabs[start - 1]) <= available) used += width(tabs[--start]);
      while (end < tabs.length - 1 && used + width(tabs[end + 1]) <= available) used += width(tabs[++end]);
      list.style.maxWidth = overflow ? Math.min(available, Math.ceil(used)) + 'px' : '';
      list.scrollLeft = tabs.slice(0, start).reduce((sum, tab) => sum + width(tab), 0);
    };
    const observer = new ResizeObserver(measure);
    observer.observe(row);
    for (const child of list.children) observer.observe(child);
    return () => observer.disconnect();
  }, [workspace.id, leaves.length, activeHref]);
  if (leaves.length < 2) return null;
  return <nav className="ov-subnav" aria-label={`${workspace.label} pages`}>
    <ul ref={listRef}>
      {leaves.map((item, index) => {
        const divider = index > 0 && item.group !== undefined && item.group !== leaves[index - 1].group;
        return <li key={item.href} data-divider={divider || undefined}>
          <NextLink href={item.href} aria-current={item.href === activeHref ? 'page' : undefined}>{item.label}</NextLink>
        </li>;
      })}
    </ul>
    {overflow ? <div className="ov-pages-menu">
      <DropdownMenu hasChevron={false}
        button={{ label: `All ${workspace.label} pages`, isIconOnly: true, variant: 'ghost', icon: <ListTree size={18} /> }}
        items={Array.from(new Set(leaves.map(item => item.group ?? workspace.label)), group => ({
          type: 'section' as const,
          title: group,
          items: leaves.filter(item => (item.group ?? workspace.label) === group).map(item => ({ label: item.label, href: item.href })),
        }))} />
    </div> : null}
  </nav>;
}

/** "g then a key" jumps; the list is shown in the shortcuts dialog. */
export const goShortcuts: { key: string; label: string; href: string }[] = [
  { key: 'h', label: 'My work', href: '/my-work' },
  { key: 'c', label: 'Contacts', href: '/crm' },
  { key: 'l', label: 'Leads', href: '/crm/leads' },
  { key: 'd', label: 'Deals', href: '/sales' },
  { key: 't', label: 'Tasks', href: '/sales/tasks' },
  { key: 'i', label: 'Inbox', href: '/sales/inbox' },
  { key: 'n', label: 'Newsletters', href: '/marketing/emails' },
  { key: 'p', label: 'Landing pages', href: '/sites' },
  { key: 'r', label: 'Reports', href: '/analytics' },
  { key: 's', label: 'Settings', href: '/settings' },
];

function typing(target: EventTarget | null) {
  const element = target as HTMLElement | null;
  if (!element) return false;
  return element.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(element.tagName) || Boolean(element.closest('[role="dialog"], [contenteditable="true"]'));
}

function availableShortcuts(role: Role) {
  return goShortcuts.filter(item => {
    const { workspace, leaf } = locate(item.href);
    return allowed(role, leaf?.role ?? workspace?.role);
  });
}

export function useShortcuts({ role, onPalette, onHelp, navigate }: { role: Role; onPalette: () => void; onHelp: () => void; navigate: (href: string) => void }) {
  useEffect(() => {
    let pendingG = 0;
    const available = availableShortcuts(role);
    function onKeyDown(event: KeyboardEvent) {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        onPalette();
        return;
      }
      if (event.metaKey || event.ctrlKey || event.altKey || typing(event.target)) return;
      if (event.key === '?') {
        event.preventDefault();
        onHelp();
        return;
      }
      if (event.key === '/') {
        event.preventDefault();
        onPalette();
        return;
      }
      if (event.key === 'g') {
        pendingG = Date.now();
        return;
      }
      if (pendingG && Date.now() - pendingG < 1200) {
        const match = available.find(item => item.key === event.key.toLowerCase());
        pendingG = 0;
        if (match) {
          event.preventDefault();
          navigate(match.href);
        }
      }
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [role, onPalette, onHelp, navigate]);
}

export function ShortcutsDialog({ role, isOpen, onClose }: { role: Role; isOpen: boolean; onClose: () => void }) {
  if (!isOpen) return null;
  return <Modal title="Keyboard shortcuts" onClose={onClose}>
    <dl className="ov-shortcuts">
      <div><dt><Kbd keys="mod+k" /> or <Kbd keys="/" /></dt><dd>Search records, pages and actions</dd></div>
      <div><dt><Kbd keys="?" /></dt><dd>Show this list</dd></div>
      {availableShortcuts(role).map(item => <div key={item.key}><dt><Kbd keys="g" /> then <Kbd keys={item.key} /></dt><dd>Go to {item.label}</dd></div>)}
      <div><dt><Kbd keys="esc" /></dt><dd>Close a dialog or drawer</dd></div>
    </dl>
    <Text type="supporting" color="secondary">Shortcuts are ignored while you type in a field.</Text>
  </Modal>;
}

/** Shown to admins until every essential step is done and the rest are done or skipped. */
export function SetupLink() {
  const state = useResource<SetupState>('/platform/setup');
  if (!state.data || state.data.complete) return null;
  return <NextLink href="/setup" className="ov-setup-link">
    <svg aria-hidden="true" width="28" height="28" viewBox="0 0 28 28">
      <circle cx="14" cy="14" r="10" stroke="currentColor" strokeWidth="3" fill="none" opacity=".22" />
      <circle cx="14" cy="14" r="10" stroke="currentColor" strokeWidth="3" fill="none" pathLength="100"
        transform="rotate(-90 14 14)" strokeLinecap="round" strokeDasharray={`${100 * state.data.done / Math.max(state.data.total, 1)} 100`} />
    </svg>
    <span><strong>Finish setting up</strong><span>{state.data.done} of {state.data.total} done</span></span>
  </NextLink>;
}
