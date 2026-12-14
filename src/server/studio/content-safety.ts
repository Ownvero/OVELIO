import { sampleDestination } from '@/templates/destinations';
import { describePlaceholders, findPagePlaceholders } from '@/templates/placeholders';

export const sampleCopy = /lorem ipsum|your headline here|write something your readers|describe this image|left column text|right column text|a short supporting line|benchmarks from 1,200 teams/i;

/** Check the sanitised output, including anchors whose href was removed by
 * sanitisation. This is an offline check, never a request to the destination. */
export function linkProblems(html: string, website?: string) {
  const broken = new Set<string>();
  const insecure = new Set<string>();
  const homepageLabels = new Map<string, Set<string>>();
  for (const [anchor, body] of html.matchAll(/<a\b[^>]*>([\s\S]*?)<\/a>/gi)) {
    const tag = anchor.slice(0, anchor.indexOf('>'));
    const attr = /\shref\s*=\s*(?:"([^"]*)"|'([^']*)')/i.exec(tag);
    if (!attr && /\s(?:name|id)=/i.test(tag) && !body.trim()) continue;
    let href = (attr?.[1] ?? attr?.[2] ?? '').replace(/&amp;/g, '&').trim();
    if (/^\{\{\s*(?:unsubscribe_url|UnsubscribeURL)\s*\}\}$/.test(href)) continue;
    if (website !== undefined) href = href.replace(/\{\{\s*workspace\.website\s*\}\}/gi, () => website);
    if (sampleDestination(href) || !href || href.startsWith('#')) {
      broken.add(href || '(empty)');
      continue;
    }
    if (/^(mailto:|tel:)\S+$/i.test(href) || (website === undefined && /^\{\{\s*workspace\.website\s*\}\}$/.test(href))) continue;
    try {
      const url = new URL(href);
      if (!/^https?:$/.test(url.protocol) || url.username || url.password || href.includes('{{') && !/^https?:\/\/[^/{]+\//i.test(href)) broken.add(href);
      if (url.protocol === 'http:') insecure.add(href);
      // Older samples used one homepage for unrelated actions even when a
      // customer supplied a real brand URL. A logo and footer may link home.
      const label = body.replace(/<[^>]*>/g, '').replace(/\s+/g, ' ').trim().toLowerCase();
      if (url.pathname === '/' && !url.search && !url.hash && label && !/^(?:visit our )?website$/.test(label)) {
        const labels = homepageLabels.get(url.origin) ?? new Set<string>();
        labels.add(label);
        homepageLabels.set(url.origin, labels);
        if (labels.size > 1) broken.add(url.origin + ' (different actions share one homepage)');
      }
    } catch { broken.add(href); }
  }
  return { broken: [...broken], insecure: [...insecure] };
}

export function emailBlocker(html: string, website?: string) {
  const required = findPagePlaceholders(html).filter(hit => hit.kind === 'required');
  if (required.length) return describePlaceholders(required);
  if (sampleCopy.test(html.replace(/<[^>]+>/g, ' '))) return 'Replace the starter text and sample claims before sending.';
  const count = linkProblems(html, website).broken.length;
  if (count) return `Replace or remove ${count} missing, shared or sample email destination(s) before sending.`;
  return '';
}
