/// <reference types="next/image-types/global" />
'use client';
import crmIcon from './brand/ownvero-crm.svg';

import { Building2, ShieldCheck, ArrowUpRight, Clock3, LogOut, Moon, PanelLeftClose, PanelLeftOpen, Plus, Search, Star, Sun } from 'lucide-react';
import NextLink from '@/components/intent-link';
import { usePathname, useRouter } from 'next/navigation';
import { createContext, useContext, useMemo, useState, useSyncExternalStore } from 'react';
import type { CSSProperties, ReactNode } from 'react';
import { AppShell } from '@astryxdesign/core/AppShell';
import { BreadcrumbItem, Breadcrumbs } from '@astryxdesign/core/Breadcrumbs';
import { CommandPalette } from '@astryxdesign/core/CommandPalette';
import { DropdownMenu } from '@astryxdesign/core/DropdownMenu';
import { IconButton } from '@astryxdesign/core/IconButton';
import { Kbd } from '@astryxdesign/core/Kbd';
import { Link } from '@astryxdesign/core/Link';
import { SideNav, SideNavItem, SideNavSection } from '@astryxdesign/core/SideNav';
import { Text } from '@astryxdesign/core/Text';
import { TopNav } from '@astryxdesign/core/TopNav';
import type { SearchableItem, SearchSource } from '@astryxdesign/core/Typeahead/utils';
import type { CompanySettings, User } from '@/contracts';
import { workspaceColours } from './brand-colours';
import type { SearchResult } from '@/contracts/platform';
import { api, request, useAction } from './client';
import { allowed, createActions, entryHref, locate, workspaces } from './nav';
import type { NavLeaf, Workspace } from './nav';
import { SetupLink, ShortcutsDialog, Subnav, useShortcuts } from './shell-extras';
import { useColorMode } from './providers';
import { Empty, Feedback, Panel } from './ui';
import { AccountMenu, EnvironmentBadge, NotificationBell, StarToggle, useWorkspace, WorkspaceProvider } from './workspace';
import { modeHome, type OperatingMode, type RecordMark } from '@/contracts/workspace';

const UserContext = createContext<User | null>(null);
const PreviewContext = createContext(false);

export function useUser() {
  const user = useContext(UserContext);
  if (!user) throw new Error('The workspace is unavailable.');
  return user;
}

/** True in the developer preview, where every record is sample data in an embedded database. */
export function usePreview() {
  return useContext(PreviewContext);
}

export function Brand() {
  // eslint-disable-next-line @next/next/no-img-element -- a small bundled SVG; the image optimiser adds nothing
  return <span className="ov-brand"><img src={crmIcon.src} width={28} height={28} alt="" /><span className="ov-wordmark">Ownvero CRM</span></span>;
}

type CommandMeta = { href: string; group: string; subtitle?: string; aliases: string[] };
type CommandEntry = SearchableItem<CommandMeta>;

const kindLabel: Record<SearchResult['kind'], string> = {
  contact: 'Contact', company: 'Company', deal: 'Deal', task: 'Task', campaign: 'Campaign', email: 'Email',
  template: 'Template', page: 'Landing page', form: 'Form', funnel: 'Funnel', flow: 'Workflow',
  quote: 'Proposal', invoice: 'Invoice', appointment: 'Meeting',
};

function navigationCommands(user: User): CommandEntry[] {
  const entries: CommandEntry[] = [];
  for (const space of workspaces) {
    const landing = space.items.find(item => item.href === space.href);
    if (allowed(user.role, landing?.role ?? space.role)) {
      const label = landing && landing.label !== space.label ? `${space.label} › ${landing.label}` : space.label;
      entries.push({ id: 'ws:' + space.id, label, auxiliaryData: { href: space.href, group: 'Go to', subtitle: space.description, aliases: landing?.aliases ?? [] } });
    }
    for (const leaf of space.items) {
      if (!allowed(user.role, leaf.role ?? space.role) || leaf.href === space.href) continue;
      entries.push({ id: 'leaf:' + leaf.href, label: `${space.label} › ${leaf.label}`, auxiliaryData: { href: leaf.href, group: 'Go to', aliases: leaf.aliases ?? [] } });
    }
  }
  if (allowed(user.role, 'marketer')) entries.push({
    id: 'review:deals', label: 'Follow-up queue',
    auxiliaryData: { href: '/my-work?review=follow-ups', group: 'Go to', subtitle: 'Review deals without an open task', aliases: ['review deals', 'follow up', 'next steps', 'unplanned'] },
  });
  for (const action of createActions) {
    if (!allowed(user.role, action.role)) continue;
    entries.push({ id: 'new:' + action.href, label: `Create ${action.label.toLowerCase()}`, auxiliaryData: { href: action.href, group: 'Create', aliases: ['new', 'add'] } });
  }
  return entries;
}

function matches(entry: CommandEntry, query: string) {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  const haystack = [entry.label, ...(entry.auxiliaryData?.aliases ?? [])].join(' ').toLowerCase();
  return q.split(/\s+/).every(part => haystack.includes(part));
}

/** Navigation and create commands answer instantly; live records from every workspace are appended when they arrive. */
const markEntry = (group: string) => (mark: RecordMark): CommandEntry => ({
  id: `${group}:${mark.kind}:${mark.recordId}`, label: mark.label,
  auxiliaryData: { href: mark.href, group, subtitle: kindLabel[mark.kind], aliases: [] },
});

function useCommandSource(user: User): { source: SearchSource<CommandEntry>; lookup: Map<string, CommandEntry> } {
  const { marks } = useWorkspace();
  return useMemo(() => {
    const commands = navigationCommands(user);
    // Before a query is typed: starred records, then recently opened ones, then navigation.
    const starred = marks.starred.slice(0, 6).map(markEntry('Starred'));
    const recent = marks.recent.filter(item => !marks.starred.some(star => star.kind === item.kind && star.recordId === item.recordId)).slice(0, 5).map(markEntry('Recent'));
    const lookup = new Map([...starred, ...recent, ...commands].map(entry => [entry.id, entry]));
    const inflight: { controller?: AbortController } = {};
    const source: SearchSource<CommandEntry> = {
      bootstrap: () => [...starred, ...recent, ...commands.slice(0, 12)],
      cancel: () => inflight.controller?.abort(),
      async search(query, context) {
        inflight.controller?.abort();
        const local = [...starred, ...recent, ...commands].filter(entry => matches(entry, query)).slice(0, 8);
        if (query.trim().length < 2) return local;
        context?.update(local);
        const controller = new AbortController();
        inflight.controller = controller;
        try {
          const found = await request<{ items: SearchResult[] }>('/api/console/platform/search?q=' + encodeURIComponent(query.trim()), { signal: controller.signal });
          const shown = new Set(local.map(item => item.auxiliaryData?.href));
          const records = found.items.filter(item => !shown.has(item.href)).map(item => ({
            id: 'rec:' + item.kind + ':' + item.id,
            label: item.title,
            auxiliaryData: { href: item.href, group: kindLabel[item.kind], subtitle: item.subtitle, aliases: [] },
          } satisfies CommandEntry));
          for (const record of records) lookup.set(record.id, record);
          return [...local, ...records];
        } catch {
          return local;
        }
      },
    };
    return { source, lookup };
  }, [user, marks]);
}

// Breakpoints follow the Astryx mobile drawer and compact control widths.
function viewport(query: string) {
  return {
    subscribe(changed: () => void) {
      const media = window.matchMedia(query);
      media.addEventListener('change', changed);
      return () => media.removeEventListener('change', changed);
    },
    read: () => window.matchMedia(query).matches,
  };
}
const desktop = viewport('(min-width: 1024px)');
const small = viewport('(max-width: 639px)');

export function useSmallScreen() {
  return useSyncExternalStore(small.subscribe, small.read, () => false);
}

type ShellProps = { compactRail?: boolean; user: User; workspace: Pick<CompanySettings, 'name' | 'accent'>; devPreview?: boolean; children: ReactNode };

export function Shell(props: ShellProps) {
  return <WorkspaceProvider><ShellFrame {...props} /></WorkspaceProvider>;
}

function ShellFrame({ user, workspace, devPreview = false, compactRail = false, children }: ShellProps) {
  const isDesktop = useSyncExternalStore(desktop.subscribe, desktop.read, () => true);
  const isSmall = useSmallScreen();
  const [compact, setCompact] = useState(compactRail);
  const collapsed = isDesktop && compact;
  function setRail(value: boolean) {
    setCompact(value);
    document.cookie = `ownvero_crm_rail=${value ? 'compact' : 'full'}; Path=/; SameSite=Lax; Max-Age=31536000${location.protocol === 'https:' ? '; Secure' : ''}`;
  }
  const pathname = usePathname();
  const router = useRouter();
  const { mode, toggle } = useColorMode();
  const logout = useAction();
  const { preferences, preferencesLoaded, savePreferences } = useWorkspace();
  const operatingMode = preferences.mode ?? 'business';
  const landing = modeHome[operatingMode];
  const switchMode = async (next: OperatingMode) => {
    if (await savePreferences({ mode: next })) router.push(modeHome[next]);
  };
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const { workspace: current, leaf, isDetail } = locate(pathname);
  // A sub-page other than the workspace's own landing page (whose href equals the workspace href).
  const onLeaf = Boolean(leaf && leaf.href !== current?.href);
  const { source, lookup } = useCommandSource(user);
  const colours = workspaceColours(workspace.accent);
  const highlight = `light-dark(${colours.light}, ${colours.dark})`;
  const accent = colours.theme ? undefined : {
    '--ov-chart': highlight,
    '--ov-open-bar': 'var(--ov-chart-muted)',
    '--color-accent': highlight,
    '--color-text-accent': highlight,
    '--color-icon-accent': highlight,
    '--color-accent-muted': `color-mix(in srgb, ${highlight} 12%, var(--color-background-surface))`,
    '--ov-chart-muted': `color-mix(in srgb, ${highlight} 32%, var(--color-background-surface))`,
  } as CSSProperties;
  useShortcuts({ role: user.role, onPalette: () => setPaletteOpen(open => !open), onHelp: () => setShortcutsOpen(true), navigate: href => router.push(href) });

  const visible = workspaces.filter(space => allowed(user.role, space.role));
  const creatable = createActions.filter(action => allowed(user.role, action.role));
  const leavesOf = (space: Workspace) => space.items.filter(item => allowed(user.role, item.role ?? space.role));
  const isActiveLeaf = (item: NavLeaf) => leaf?.href === item.href;

  /** A workspace's primary pages, plus the page the user is on when it is not one of them. */
  const navItems = (space: Workspace) => {
    const leaves = leavesOf(space);
    return leaves.filter(item => item.primary || isActiveLeaf(item));
  };
  // CRM, Marketing and Sites & Forms list their primary pages under a heading; the rest are one entry each. Pages
  // not pinned here are one click away in the workspace's sub-navigation.
  const grouped = visible.filter(space => space.id === 'crm' || space.id === 'marketing' || space.id === 'sites');
  const single = visible.filter(space => !grouped.includes(space));

  const sideNav = <SideNav className="ov-sidebar"
    collapsible={{ isCollapsed: collapsed, onCollapsedChange: setRail, hasButton: false }}
    footer={<div className="ov-stack-sm ov-sidenav-footer">
      {!collapsed ? <label className="ov-mode-select">
        <span className="ov-visually-hidden">Operating mode</span>
        <select value={operatingMode} disabled={!preferencesLoaded}
          onChange={event => void switchMode(event.target.value as OperatingMode)}>
          <option value="business">Business</option><option value="agency">Agency</option><option value="enterprise">Enterprise</option>
        </select>
      </label> : null}
      {!collapsed && user.role === 'admin' ? <SetupLink /> : null}
      {!collapsed ? <div className="ov-sidenav-workspace">
        <span className="ov-sidenav-avatar" aria-hidden="true">{(workspace.name || 'O').slice(0, 1).toUpperCase()}</span>
        <span><Text weight="semibold">{workspace.name || 'Workspace'}</Text><Text type="supporting" color="secondary">{devPreview ? 'Developer preview' : user.role[0].toUpperCase() + user.role.slice(1)}</Text></span>
      </div> : null}
      <SideNavItem label="Sign out" icon={LogOut} isDisabled={logout.busy} onClick={() => void logout.run(async () => {
        const result = await request<{ ok: boolean; logoutUrl?: string }>('/api/auth/logout', { method: 'POST' });
        if (result?.logoutUrl) {
          window.location.assign(result.logoutUrl);
          return;
        }
        router.replace('/login');
        router.refresh();
      })} />
      <Feedback error={logout.error} />
    </div>}>
    {single.filter(space => space.id === 'home').map(space => <SideNavSection key={space.id} title={space.label} isHeaderHidden>
      {operatingMode === 'agency' ? <SideNavItem label="Agency" href="/agency" icon={Building2} isSelected={leaf?.href === '/agency'} /> : null}
      {operatingMode === 'enterprise' ? <SideNavItem label="Governance" href="/enterprise" icon={ShieldCheck} isSelected={leaf?.href === '/enterprise'} /> : null}
      <SideNavItem label="My work" href="/my-work" icon={space.icon} isSelected={current?.id === 'home' && (operatingMode === 'business' || leaf?.href !== landing)} />
    </SideNavSection>)}
    {grouped.map(space => <SideNavSection key={space.id} title={space.label}>
      {navItems(space).map(item => <SideNavItem key={item.href} label={item.label} href={item.href} icon={item.icon ?? space.icon} isSelected={isActiveLeaf(item)} />)}
    </SideNavSection>)}
    <SideNavSection title="Workspace" isHeaderHidden>
      {single.filter(space => space.id !== 'home').map(space => {
        const items = navItems(space);
        const target = items.length === 1 ? items[0].href : entryHref(space, user.role);
        return <SideNavItem key={space.id} label={space.label} href={target} icon={space.icon} isSelected={current?.id === space.id} />;
      })}
    </SideNavSection>
  </SideNav>;

  const topNav = <TopNav className="ov-topnav" label="Workspace"
    heading={<NextLink href={landing} aria-label="Ownvero CRM home" className="ov-brand-link"><Brand /></NextLink>}
    startContent={<div className="ov-location">
      {isDesktop ? <IconButton variant="ghost" label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
        icon={collapsed ? <PanelLeftOpen size={18} /> : <PanelLeftClose size={18} />} onClick={() => setRail(!collapsed)} /> : null}
      <Breadcrumbs label="Location">
      <BreadcrumbItem href={landing}>{workspace.name || 'Workspace'}</BreadcrumbItem>
      {current ? <BreadcrumbItem href={(onLeaf || isDetail) && allowed(user.role, current.role) ? entryHref(current, user.role) : undefined} isCurrent={!onLeaf && !isDetail}>{current.label}</BreadcrumbItem> : null}
      {onLeaf && leaf ? <BreadcrumbItem href={isDetail ? leaf.href : undefined} isCurrent={!isDetail}>{leaf.label}</BreadcrumbItem> : null}
      {isDetail ? <BreadcrumbItem isCurrent>Details</BreadcrumbItem> : null}
      </Breadcrumbs>
    </div>}
    endContent={<div className="ov-actions ov-topbar-actions">
      <StarToggle />
      <EnvironmentBadge preview={devPreview} />
      <button type="button" className="ov-cmd-trigger" onClick={() => setPaletteOpen(true)}>
        <Search size={16} aria-hidden="true" />
        <span className="ov-cmd-trigger-text" aria-hidden="true">Find a record or page</span><span className="ov-visually-hidden">Search records and pages</span>
        <span className="ov-cmd-trigger-kbd" aria-hidden="true"><Kbd keys="mod+k" /></span>
      </button>
      {creatable.length ? <DropdownMenu hasChevron={!isSmall}
        button={{ label: 'Create', variant: 'primary', size: 'md', isIconOnly: isSmall, icon: <Plus size={16} aria-hidden="true" /> }}
        items={[...new Set(creatable.map(action => action.group))].map(group => ({
          type: 'section' as const,
          title: group,
          items: creatable.filter(action => action.group === group).map(action => ({ label: action.label, href: action.href })),
        }))}
      /> : null}
      {!isSmall ? <IconButton variant="ghost" label={mode === 'light' ? 'Use dark theme' : 'Use light theme'} icon={mode === 'light' ? <Moon size={18} /> : <Sun size={18} />} onClick={toggle} /> : null}
      <NotificationBell />
      <AccountMenu user={user} showTheme={isSmall} onShortcuts={() => setShortcutsOpen(true)} />
    </div>} />;

  return <UserContext.Provider value={user}>
    <PreviewContext.Provider value={devPreview}>
      <div className="ov-console" data-rail={collapsed ? 'compact' : 'full'} style={accent}>
        <AppShell sideNav={sideNav} topNav={topNav} variant="surface" mobileNav={{ breakpoint: 'lg' }}>
          {current ? <Subnav workspace={current} leaves={leavesOf(current)} activeHref={leaf?.href} /> : null}
          <div className="ov-page">
            {current && !allowed(user.role, leaf?.role ?? current.role)
              ? <Panel><Empty title="Your role cannot access this page" description="Ask an administrator if you need it." action={<Link href="/my-work">Return to My work</Link>} /></Panel>
              : children}
          </div>
        </AppShell>
        <ShortcutsDialog role={user.role} isOpen={shortcutsOpen} onClose={() => setShortcutsOpen(false)} />
        <CommandPalette
          isOpen={paletteOpen}
          onOpenChange={setPaletteOpen}
          searchSource={source}
          label="Search records, pages and actions"
          emptySearchText="Nothing matches. Try a name, email, deal or page."
          renderItem={item => <div className="ov-cmd-item">
            <span className="ov-cmd-kind" aria-hidden="true">
              {item.auxiliaryData?.group === 'Starred' ? <Star size={16} /> : item.auxiliaryData?.group === 'Recent' ? <Clock3 size={16} />
                : item.auxiliaryData?.group === 'Create' ? <Plus size={16} /> : <ArrowUpRight size={16} />}
            </span>
            <span className="ov-cell">
              <span className="ov-cmd-item-title">{item.label}</span>
              <span className="ov-cmd-item-meta">{[item.auxiliaryData?.group, item.auxiliaryData?.subtitle].filter(Boolean).join(' · ')}</span>
            </span>
          </div>}
          onValueChange={selectedId => {
            const match = lookup.get(selectedId);
            if (match?.auxiliaryData?.href) {
              setPaletteOpen(false);
              router.push(match.auxiliaryData.href);
            }
          }}
        />
      </div>
    </PreviewContext.Provider>
  </UserContext.Provider>;
}

/** Fetches the workspace's team for owner and assignee pickers. */
export async function loadTeam() {
  return api<Pick<User, 'id' | 'name' | 'email' | 'role'>[]>('/platform/users');
}

/** Full-screen editors (email studio, page builder) render without the workspace chrome but share the user and preview state. */
export function StudioFrame({ user, devPreview = false, children }: { user: User; devPreview?: boolean; children: ReactNode }) {
  return <UserContext.Provider value={user}>
    <PreviewContext.Provider value={devPreview}><WorkspaceProvider>{children}</WorkspaceProvider></PreviewContext.Provider>
  </UserContext.Provider>;
}
