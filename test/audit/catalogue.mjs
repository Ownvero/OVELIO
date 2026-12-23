// Offline gallery review. Never navigate to template links or load external assets.
// node --import tsx test/audit/catalogue.mjs test-results/catalogue
import { mkdir, writeFile } from 'node:fs/promises';
import { chromium } from 'playwright';
import mjml from 'mjml';

const out = process.argv[2];
if (!out) throw new Error('Specify an output directory.');
await mkdir(out, { recursive: true });
process.env.OWNVERO_CRM_DEV_PREVIEW = 'true';
for (const key of ['DATABASE_URL', 'LISTMONK_URL', 'MAUTIC_URL', 'UMAMI_URL']) delete process.env[key];
const { isDevPreviewMode } = await import('../../src/server/dev-preview');
if (!isDevPreviewMode()) throw new Error('Review only on a developer machine.');
const { allTemplates } = await import('../../src/templates/email');
const { allPageTemplates, pageSections } = await import('../../src/templates/pages');
const { applyBrand, defaultBrand } = await import('../../src/server/studio/brand');
const brand = await defaultBrand();
const items = [];
for (const item of allTemplates) {
  const { html, errors } = await mjml(applyBrand(item.mjml, brand), {
    validationLevel: 'soft', minify: false, keepComments: false, ignoreIncludes: true, fonts: {},
  });
  if (errors.length) throw new Error('Failed to compile ' + item.key);
  items.push({ kind: 'email', key: item.key, html });
}
for (const [kind, list] of [['page', allPageTemplates], ['section', pageSections]]) {
  for (const item of list) {
    const html = '<!doctype html><style>body{margin:0}' + item.css + '</style><body>' + item.html + '</body>';
    items.push({ kind, key: item.key ?? item.id, html });
  }
}
const browser = await chromium.launch({ executablePath: process.env.OWNVERO_CRM_TEST_CHROMIUM });
const results = [];
try {
  const page = await browser.newPage({ viewport: { width: 1100, height: 840 }, reducedMotion: 'reduce' });
  await page.route('**/*', route => route.abort());
  for (const width of [1440, 768, 390]) {
    const height = width === 1440 ? 900 : width === 768 ? 1024 : 844;
    for (let start = 0; start < items.length; start += 20) {
      const group = items.slice(start, start + 20);
      await page.setContent('<!doctype html><style>body{display:grid;grid-template-columns:repeat(5,220px);margin:0;background:#d5dce0;color:#0a252a;font:11px Arial}article{background:white;margin:4px;text-align:center;overflow:hidden;height:202px}header{height:18px;white-space:nowrap;overflow:hidden;line-height:18px;background:#f3f5f6}iframe{border:0;display:block;transform-origin:top left}</style><body></body>');
      const entries = await page.evaluate(async ({ group, width, height, start }) => Promise.all(group.map(async (entry, index) => {
        const card = document.createElement('article');
        const label = document.createElement('header');
        label.textContent = (start + index + 1) + ' ' + entry.kind + ' ' + entry.key;
        const frame = document.createElement('iframe');
        frame.setAttribute('sandbox', 'allow-same-origin');
        frame.width = String(width);
        frame.height = String(height);
        const loaded = new Promise(resolve => { frame.onload = resolve; });
        frame.srcdoc = entry.html;
        card.append(label, frame);
        document.body.append(card);
        await loaded;
        const doc = frame.contentDocument;
        await doc.fonts.ready;
        const actual = doc.documentElement.scrollWidth;
        const text = doc.body.innerText.trim().length;
        const graphics = [...doc.querySelectorAll('svg, img')].filter(el => {
          const box = el.getBoundingClientRect();
          return box.width > 1 && box.height > 1;
        }).length;
        const broken = [...doc.images].filter(img => img.complete && !img.naturalWidth && img.getAttribute('src')).length;
        const scale = Math.min(212 / width, 184 / Math.min(height, Math.max(doc.body.offsetHeight, 1)));
        frame.style.transform = 'translateX(' + Math.max(0, (212 - width * scale) / 2) + 'px) scale(' + scale + ')';
        return { n: start + index + 1, kind: entry.kind, key: entry.key, width, actual, text, graphics, broken };
      })), { group, width, height, start });
      const name = width + '-' + String(start + 1).padStart(3, '0');
      await page.screenshot({ path: out + '/' + name + '.png', animations: 'disabled' });
      console.log(name, entries.length);
      results.push(...entries);
    }
  }
} finally {
  await browser.close();
}
await writeFile(out + '/catalogue.json', JSON.stringify(results, null, 1));
const inspect = results.filter(row => row.width < row.actual || (!row.text && !row.graphics) || row.broken);
console.log({ templates: items.length, renders: results.length, inspect: inspect.length });
if (inspect.length) process.exitCode = 1;
