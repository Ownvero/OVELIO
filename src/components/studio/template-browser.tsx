'use client';

import { ArrowLeft, ArrowRight, Star } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { Button } from '@astryxdesign/core/Button';
import { IconButton } from '@astryxdesign/core/IconButton';
import type { EmailTemplateSummary, TemplateSample } from '@/contracts/studio';
import { request, useResource } from '../client';
import { AsyncState, FormActions, Modal } from '../ui';
import { DeviceToggle, EmailFrame } from './common';
import { createPreviewQueue } from './preview-queue';
import '@/styles/templates.css';

const favouritesKey = 'ownvero_crm:template-favourites';

/** Favourite template keys, kept in this browser only. Storage may be unavailable (private mode), so every access is
 * guarded and favourites then last for the visit. */
let memoryFavourites = '[]';
const favouriteListeners = new Set<() => void>();
function readFavourites(): string {
  try { return window.localStorage.getItem(favouritesKey) ?? memoryFavourites; } catch { return memoryFavourites; }
}
function subscribeFavourites(listener: () => void) {
  favouriteListeners.add(listener);
  window.addEventListener('storage', listener);
  return () => { favouriteListeners.delete(listener); window.removeEventListener('storage', listener); };
}
export function useFavourites() {
  const raw = useSyncExternalStore(subscribeFavourites, readFavourites, () => '[]');
  const keys = useMemo(() => {
    try {
      const parsed: unknown = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed.filter((item): item is string => typeof item === 'string') : [];
    } catch { return []; }
  }, [raw]);
  function toggle(key: string) {
    const next = JSON.stringify(keys.includes(key) ? keys.filter(item => item !== key) : [...keys, key]);
    memoryFavourites = next;
    try { window.localStorage.setItem(favouritesKey, next); } catch { /* memory only */ }
    favouriteListeners.forEach(listener => listener());
  }
  return { keys, toggle };
}

export function usePreviewQueue() {
  return useState(() => createPreviewQueue((keys, signal) => {
    const query = new URLSearchParams();
    keys.forEach(key => query.append('key', key));
    return request<{ items: TemplateSample[] }>(`/api/console/studio/templates/previews?${query}`, { signal });
  }))[0];
}

type PreviewQueue = ReturnType<typeof createPreviewQueue>;

function useSample(queue: PreviewQueue, key: string, immediate = false) {
  const subscribe = useCallback((notify: () => void) => queue.subscribe(key, notify, immediate), [queue, key, immediate]);
  return useSyncExternalStore(subscribe, () => queue.read(key), () => undefined);
}

function Frame({ label, html, failed }: { label: string; html?: string; failed?: boolean }) {
  return html ? <iframe title={`Thumbnail of ${label}`} sandbox="" referrerPolicy="no-referrer" srcDoc={html} tabIndex={-1} aria-hidden="true" />
    : <span className="ov-studio-thumb-empty" aria-hidden="true" data-status={failed ? 'Preview unavailable' : 'Loading preview…'} />;
}

function DesignFrame({ path, label }: { path: string; label: string }) {
  const { data, error } = useResource<{ html: string }>(path);
  return <Frame label={label} html={data?.html} failed={!!error} />;
}

function TemplateFrame({ queue, templateKey, label }: { queue: PreviewQueue; templateKey: string; label: string }) {
  const result = useSample(queue, templateKey);
  return <Frame label={label} html={result && 'data' in result ? result.data.html : undefined} failed={result && 'error' in result} />;
}

type Target = { path: string } | { templateKey: string; queue: PreviewQueue };

// One observer pair for a gallery, even after expanding all pages. A viewport or card-size
// change arrives as a batch, with no layout reads in React and no scroll listener.
const watched = new Map<HTMLDivElement, (visible: boolean) => void>();
let viewport: IntersectionObserver | undefined;
let sizes: ResizeObserver | undefined;

function observeCard(element: HTMLDivElement, onChange: (visible: boolean) => void) {
  viewport ??= new IntersectionObserver(entries => {
    for (const entry of entries) watched.get(entry.target as HTMLDivElement)?.(entry.isIntersecting);
  }, { rootMargin: '80px 0px' });
  sizes ??= new ResizeObserver(entries => {
    for (const entry of entries) {
      (entry.target as HTMLDivElement).style.setProperty('--ov-thumb-scale', String(entry.contentRect.width / 640));
    }
  });
  watched.set(element, onChange);
  viewport.observe(element);
  sizes.observe(element);
  return () => {
    watched.delete(element);
    viewport?.unobserve(element);
    sizes?.unobserve(element);
    if (!watched.size) {
      viewport?.disconnect();
      sizes?.disconnect();
      viewport = undefined;
      sizes = undefined;
    }
  };
}

/** Only mount browser documents within one small scroll margin. The button stays mounted, named and
 * keyboard accessible even while a preview is unloaded. No content is removed from the result list. */
export function Thumb(props: Target & { label: string; onOpen?: () => void }) {
  const { label, onOpen } = props;
  const ref = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    const element = ref.current;
    if (element) return observeCard(element, setVisible);
  }, []);
  const body = !visible ? null : 'path' in props ? <DesignFrame path={props.path} label={label} />
    : <TemplateFrame queue={props.queue} templateKey={props.templateKey} label={label} />;
  return <div ref={ref} className="ov-studio-thumb-wrap">
    {onOpen ? <button type="button" className="ov-studio-thumb" onClick={onOpen} aria-label={`Preview ${label}`}>{body}</button> : <div className="ov-studio-thumb">{body}</div>}
  </div>;
}

export function FavouriteFilter({ active, count, onToggle }: { active: boolean; count: number; onToggle: () => void }) {
  return <button type="button" className="ov-studio-chip" aria-pressed={active} onClick={onToggle}>
    <Star size={16} aria-hidden="true" fill={active ? 'currentColor' : 'none'} /> Favourites{count ? ` (${count})` : ''}
  </button>;
}

export function Favourite({ item, favourites }: { item: EmailTemplateSummary; favourites: ReturnType<typeof useFavourites> }) {
  const starred = favourites.keys.includes(item.key);
  const label = starred ? `Remove ${item.name} from favourites` : `Add ${item.name} to favourites`;
  return <button type="button" className="ov-tpl-star" aria-pressed={starred} aria-label={label} title={label}
    onClick={() => favourites.toggle(item.key)}><Star size={16} aria-hidden="true" fill={starred ? 'currentColor' : 'none'} /></button>;
}

/** Browse matching designs without closing the dialog or resetting the preview width. */
export function TemplatePreview({ queue, template, items, onBrowse, onClose, children }: {
  queue: PreviewQueue; template: EmailTemplateSummary; items: EmailTemplateSummary[]; onBrowse: (key: string) => void; onClose: () => void; children: React.ReactNode;
}) {
  const result = useSample(queue, template.key, true);
  const sample = result && 'data' in result ? result.data : undefined;
  const [device, setDevice] = useState<'desktop' | 'mobile'>('desktop');
  const favourites = useFavourites();
  const index = items.findIndex(item => item.key === template.key);
  const previous = index > 0 ? items[index - 1] : undefined;
  const next = items[index + 1];
  useEffect(() => {
    const move = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey ||
        (event.target instanceof Element && event.target.closest('input, textarea, select, [role="radiogroup"], [role="radio"]'))) return;
      const target = event.key === 'ArrowLeft' ? previous : event.key === 'ArrowRight' ? next : undefined;
      if (target) { event.preventDefault(); onBrowse(target.key); }
    };
    window.addEventListener('keydown', move);
    return () => window.removeEventListener('keydown', move);
  }, [next, previous, onBrowse]);
  return <Modal title={template.name} onClose={onClose} size="wide">
    <div className="ov-actions ov-actions--between ov-preview-tools">
      <div className="ov-actions" role="group" aria-label="Browse matching templates">
        <IconButton label="Previous template" tooltip="Previous template (←)" icon={<ArrowLeft size={16} />} isDisabled={!previous} onClick={() => previous && onBrowse(previous.key)} />
        <span>{index >= 0 ? `${index + 1} of ${items.length}` : 'Outside results'}</span>
        <IconButton label="Next template" tooltip="Next template (→)" icon={<ArrowRight size={16} />} isDisabled={!next} onClick={() => next && onBrowse(next.key)} />
        <Favourite item={template} favourites={favourites} />
      </div>
      <DeviceToggle value={device} onChange={setDevice} />
    </div>
    <div className="ov-preview-inbox" aria-live="polite" aria-atomic="true">
      <strong>{sample?.subject || template.name}</strong>
      <span>{sample?.preheader || template.description}</span>
    </div>
    <div className="ov-preview-window">
      {sample ? <EmailFrame key={template.key} html={sample.html} title={`${template.name} preview`} device={device} fitDesktop />
        : <AsyncState loading={!result} error={result && 'error' in result ? result.error : undefined} retry={() => queue.retry(template.key)} />}
    </div>
    <div className="ov-studio-card-meta">{template.category} · {template.description}</div>
    <FormActions><Button label="Close" onClick={onClose} />{children}</FormActions>
  </Modal>;
}
