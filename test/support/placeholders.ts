// Test support (O3-D5): templates mark invented content as required placeholders, and publishing refuses them. Tests that
// publish a page replace the text itself. Clearing only the marker leaves the original sample in place.
type Pages = typeof import('../../src/server/sites/pages');
type Author = Parameters<Pages['publishPage']>[1];

const fixture = 'Acceptance fixture';

// The fixture author supplies a dedicated synthetic address for each action.
const withDestinations = (value: string) => value
  .replace(/data-ownvero-crm-countdown="[^"]*"/g, 'data-ownvero-crm-countdown="2099-01-01T09:00:00Z"')
  .replaceAll('https://replace.invalid/', 'https://acceptance.test/')
  .replaceAll('/replace-link/', '/acceptance/');

export const withoutPlaceholders = (markup: string) => {
  const edited = markup
    .replace(/<span\b[^>]*data-ov-placeholder="required"[^>]*>[^<]*<\/span>/gi, `<span>${fixture}</span>`)
    .replace(/\sdata-ov-(sample|hint)="[^"]*"/g, '');
  return withDestinations(edited).replace(/\sdata-ov-placeholder="(?:required|optional)"/g, '')
    .replace(/\bov-ph-(?:required|optional)\b/g, '');
};

/** The same for a saved GrapesJS document, which the builder loads (and re-saves HTML from) on the next open. */
export function documentWithoutPlaceholders<T>(document: T): T {
  const strip = (value: unknown): unknown => {
    if (typeof value === 'string') return withDestinations(value);
    if (Array.isArray(value)) return value.map(strip).filter(item => !(typeof item === 'string' && /^ov-ph-(?:required|optional)$/.test(item)));
    if (!value || typeof value !== 'object') return value;
    const item = value as { attributes?: Record<string, unknown> };
    const cleared = Object.fromEntries(Object.entries(value)
      .filter(([key]) => !['data-ov-placeholder', 'data-ov-sample', 'data-ov-hint'].includes(key))
      .map(([key, child]) => [key, strip(child)]));
    if (item.attributes?.['data-ov-placeholder'] === 'required' && item.attributes['data-ov-sample']) {
      return { ...cleared, content: '', components: [{ type: 'textnode', content: fixture }] };
    }
    if ('data-ownvero-crm-countdown' in cleared) cleared['data-ownvero-crm-countdown'] = '2099-01-01T09:00:00Z';
    return cleared;
  };
  return strip(document) as T;
}

export async function fillPlaceholders(pages: Pages, pageId: string, user: Author) {
  const { designId } = await pages.designFor(pageId);
  const design = await pages.loadDesign(designId);
  const html = withoutPlaceholders(design.html);
  if (html !== design.html) await pages.saveDesign(designId, { version: design.version, document: documentWithoutPlaceholders(design.document), html, css: design.css }, user);
}

/** Publishes a page created from a template after its author has replaced the placeholders. */
export async function publishFilled(pages: Pages, pageId: string, user: Author) {
  await fillPlaceholders(pages, pageId, user);
  return pages.publishPage(pageId, user);
}
