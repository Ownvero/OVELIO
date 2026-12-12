// Only built-in templates enter this cache. A design, contact preview or imported HTML must never use it.
import { mergeTags, renderMergeTags } from '@/contracts/merge-tags';
import { templateBatchSize, type TemplateSample } from '@/contracts/studio';
import { findTemplate, type EmailTemplate } from '@/templates/email';
import { AppError } from '../config';
import { db } from '../db';
import { applyBrand, getBrand, workspaceProfile } from './brand';
import { compileMjml } from './compile';

type Cache = { fingerprint: string; items: Map<string, Promise<TemplateSample>> };
let current: Cache | undefined;
const defaultValues = Object.fromEntries(mergeTags.map(tag => [tag.tag, tag.example]));

function requiredTemplate(key: string) {
  const template = findTemplate(key);
  if (!template) throw new AppError(404, 'That template was not found.');
  return template;
}

/** Browser-only transport. Keep all text, examples, attributes and responsive styles from the real compiler.
 * Drop inert Outlook comments and collapse indentation to a single space between elements. */
export function browserMarkup(html: string) {
  return html.replace(/<!--\[if [^\]]{1,40}\]>[\s\S]*?-->/gi, '').replace(/>\s*\n\s*</g, '> <');
}

async function renderer(brandId?: string | null) {
  const [brand, company] = await Promise.all([getBrand(db, brandId), workspaceProfile()]);
  const values = {
    ...defaultValues, 'workspace.name': company.name, 'workspace.address': company.postalAddress || defaultValues['workspace.address'],
    'workspace.website': company.website || defaultValues['workspace.website'], unsubscribe_url: '#',
  };
  const fingerprint = JSON.stringify([brand, values]);
  if (current?.fingerprint !== fingerprint) current = { fingerprint, items: new Map() };
  // Capture this specific cache. A concurrent request for another brand cannot populate or read it.
  const items = current.items;
  const line = (text: string) => renderMergeTags(text, values, { html: false }).replaceAll('[[brand.name]]', () => brand.name);
  async function compile(template: EmailTemplate): Promise<TemplateSample> {
    const result = await compileMjml(applyBrand(template.mjml, brand), {
      preheader: applyBrand(template.preheader, brand), title: applyBrand(template.subject, brand),
    });
    if (!result.html) throw new AppError(500, 'The template preview could not be compiled.');
    return {
      key: template.key, subject: line(template.subject), preheader: line(template.preheader),
      html: renderMergeTags(result.html, values),
    };
  }
  return (template: EmailTemplate) => {
    const cached = items.get(template.key);
    if (cached) {
      items.delete(template.key);
      items.set(template.key, cached);
      return cached;
    }
    const pending = compile(template);
    items.set(template.key, pending);
    if (items.size > 64) items.delete(items.keys().next().value!);
    pending.catch(() => {
      if (items.get(template.key) === pending) items.delete(template.key);
    });
    return pending;
  };
}

export async function templateHtml(key: string, brandId?: string | null) {
  const template = requiredTemplate(key);
  const render = await renderer(brandId);
  return (await render(template)).html;
}

/** One read of the brand per visible group, bounded even for a hand-crafted request. */
export async function previewBatch(keys: string[], signal: AbortSignal) {
  if (!keys.length || keys.length > templateBatchSize) throw new AppError(400, `Request between 1 and ${templateBatchSize} previews.`);
  const templates = [...new Set(keys)].map(requiredTemplate);
  const render = await renderer();
  const items: TemplateSample[] = [];
  for (const template of templates) {
    if (signal.aborted) break;
    const sample = await render(template);
    items.push({ ...sample, html: browserMarkup(sample.html) });
  }
  return { items };
}
