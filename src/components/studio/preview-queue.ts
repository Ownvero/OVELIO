import { templateBatchSize, type TemplateSample } from '@/contracts/studio';

type Result = { data: TemplateSample } | { error: string };
type Entry = { listeners: Set<() => void>; result?: Result };
type Batch = (keys: string[], signal: AbortSignal) => Promise<{ items: TemplateSample[] }>;

/** Per mounted picker. A fast pass over cards never enters the queue, an open dialog gets first
 * place, and a return to the last few rows costs no request. No HTML is persisted between pages. */
export function createPreviewQueue(load: Batch) {
  const entries = new Map<string, Entry>();
  const waiting = new Set<string>();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let flight: { keys: string[]; controller: AbortController } | undefined;

  function trim() {
    if (entries.size <= 24) return;
    for (const [key, entry] of entries) {
      if (!entry.listeners.size) entries.delete(key);
      if (entries.size <= 24) break;
    }
  }

  function schedule(immediate = false) {
    if (flight || !waiting.size) return;
    if (timer && !immediate) return;
    clearTimeout(timer);
    timer = setTimeout(() => { void flush(); }, immediate ? 0 : 64);
  }

  async function flush() {
    timer = undefined;
    if (!waiting.size) return;
    const keys = [...waiting].slice(0, templateBatchSize);
    keys.forEach(key => waiting.delete(key));
    const controller = new AbortController();
    flight = { keys, controller };
    let results: TemplateSample[] = [];
    let error = 'Preview unavailable';
    try {
      results = (await load(keys, controller.signal)).items;
    } catch (failure) {
      if (failure instanceof Error) error = failure.message;
    }
    if (controller.signal.aborted) return;
    flight = undefined;
    for (const key of keys) {
      const entry = entries.get(key);
      if (!entry) continue;
      const data = results.find(item => item.key === key);
      entry.result = data ? { data } : { error };
      entry.listeners.forEach(listener => listener());
    }
    trim();
    schedule(true);
  }

  function enqueue(key: string, immediate: boolean) {
    if (flight?.keys.includes(key)) return;
    if (immediate && waiting.size) {
      const rest = [...waiting];
      waiting.clear();
      waiting.add(key);
      rest.forEach(item => waiting.add(item));
    } else waiting.add(key);
    schedule(immediate);
  }

  return {
    read: (key: string) => entries.get(key)?.result,
    retry(key: string) {
      const entry = entries.get(key);
      if (!entry) return;
      entry.result = undefined;
      entry.listeners.forEach(listener => listener());
      enqueue(key, true);
    },
    subscribe(key: string, listener: () => void, immediate = false) {
      const entry: Entry = entries.get(key) ?? { listeners: new Set() };
      entries.delete(key);
      entries.set(key, entry);
      entry.listeners.add(listener);
      if (!entry.result) enqueue(key, immediate);
      return () => {
        entry.listeners.delete(listener);
        if (entry.listeners.size) return;
        waiting.delete(key);
        if (!entry.result || 'error' in entry.result) entries.delete(key);
        if (flight && flight.keys.every(item => !entries.get(item)?.listeners.size)) {
          flight.controller.abort();
          flight = undefined;
          schedule();
        }
        trim();
      };
    },
  };
}
