// Ownvero CRM 3.0 evidence capture (F-01). Signs in to a running developer preview, visits every navigation route at
// desktop (1440×900), tablet (768×1024) and mobile (390×844), saves a screenshot per route and viewport, and records
// every visible interactive control (role, accessible name, disabled state, target) into a JSON inventory.
//
//   OWNVERO_CRM_DEV_PREVIEW=true npx next start -p 3206 &
//   node --import tsx scripts/capture-ui.ts --out docs/release/evidence/ownvero-crm-3/before [--base http://localhost:3206]
//
// Add --axe true --viewports desktop,mobile,dark,tablet to scan each capture and include dark desktop.
// To recheck a changed subset add --only /sites/forms,/analytics/sales and use a separate output directory.
// The inventory lists what is on screen; it does not claim a control works. Status is assigned in the tracker from
// named tests and manual checks.
import { mkdir, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright';
import { scanConsole, signInForAudit, visitForAudit } from './preview-audit';
import { workspaces } from '../src/components/nav';

const args = new Map<string, string>();
for (let index = 2; index < process.argv.length; index += 2) args.set(process.argv[index].replace(/^--/, ''), process.argv[index + 1]);
const base = args.get('base') ?? 'http://localhost:3206';
const out = args.get('out') ?? 'docs/release/evidence/ownvero-crm-3/capture';
const only = args.get('viewports')?.split(',');
const audit = args.get('axe') === 'true';
const screenshots = args.get('screenshots') !== 'false';

const viewports = [
  { name: 'desktop', width: 1440, height: 900 },
  { name: 'mobile', width: 390, height: 844 },
  ...(only?.includes('dark') ? [{ name: 'dark', width: 1440, height: 900 }] : []),
  { name: 'tablet', width: 768, height: 1024 },
].filter(item => !only || only.includes(item.name));

const extra = (args.get('routes') ?? '').split(',').filter(Boolean);
const requested = args.get('only')?.split(',').filter(Boolean);
const routes = requested?.length ? [...new Set(requested)] : [...new Set([...workspaces.flatMap(space => [space.href, ...space.items.map(item => item.href)]), ...extra])];

type Control = { role: string; name: string; disabled: boolean; href?: string; tag: string };

async function main() {
  const browser = await chromium.launch(existsSync('/opt/pw-browsers/chromium') ? { executablePath: '/opt/pw-browsers/chromium' } : {});
  const inventory: { route: string; viewport: string; title: string; status: number; errors: string[]; overflow: boolean; controls: Control[] }[] = [];
  const reports: { route: string; viewport: string; violations: Awaited<ReturnType<typeof scanConsole>> }[] = [];
  await mkdir(out, { recursive: true });
  for (const viewport of viewports) {
    const context = await browser.newContext({ viewport: { width: viewport.width, height: viewport.height }, reducedMotion: 'reduce', colorScheme: 'light' });
    await signInForAudit(context, base);
    if (viewport.name === 'dark') await context.addCookies([{ name: 'ownvero_crm_theme', value: 'dark', url: base }]);
    const page = await context.newPage();
    for (const route of routes) {
      const errors: string[] = [];
      const onError = (error: Error) => errors.push('pageerror: ' + error.message);
      const onConsole = (message: { type(): string; text(): string }) => { if (message.type() === 'error') errors.push('console: ' + message.text().slice(0, 200)); };
      page.on('pageerror', onError);
      page.on('console', onConsole);
      const response = await visitForAudit(page, base, route).catch(async failure => {
        const busy = await page.locator('[aria-busy="true"]').evaluateAll(items => items.slice(0, 3).map(el => ({
          tag: el.tagName, label: el.getAttribute('aria-label'), role: el.getAttribute('role'),
        }))).catch(() => []);
        console.error(viewport.name, route, JSON.stringify({ errors, busy }));
        throw failure;
      });
      const actual = await page.locator('html').getAttribute('data-theme');
      if (actual !== (viewport.name === 'dark' ? 'dark' : 'light')) throw new Error(`Unexpected theme on ${route}: ${actual}`);
      const title = (await page.locator('h1').first().textContent({ timeout: 2000 }).catch(() => '')) ?? '';
      const controls = await page.evaluate(() => {
        const selector = 'a[href], button, input, select, textarea, [role="button"], [role="link"], [role="tab"], [role="menuitem"], [role="switch"], [role="checkbox"], [role="radio"], [role="combobox"], [tabindex="0"]';
        const seen = new Set<Element>();
        const found: { role: string; name: string; disabled: boolean; href?: string; tag: string }[] = [];
        for (const element of document.querySelectorAll<HTMLElement>(selector)) {
          if (seen.has(element) || element.closest('[inert], [aria-hidden="true"]')) continue;
          seen.add(element);
          const rect = element.getBoundingClientRect();
          const style = getComputedStyle(element);
          if (!rect.width || !rect.height || style.visibility === 'hidden' || style.display === 'none') continue;
          const labelledBy = element.getAttribute('aria-labelledby');
          const name = (element.getAttribute('aria-label')
            || (labelledBy ? labelledBy.split(' ').map(id => document.getElementById(id)?.textContent ?? '').join(' ') : '')
            || ((element instanceof HTMLInputElement || element instanceof HTMLSelectElement || element instanceof HTMLTextAreaElement) && element.labels?.[0]?.textContent)
            || element.getAttribute('title')
            || element.textContent
            || (element as HTMLInputElement).placeholder
            || '').replace(/\s+/g, ' ').trim().slice(0, 80);
          const role = element.getAttribute('role') || (element.tagName === 'A' ? 'link' : element.tagName === 'BUTTON' ? 'button' : element.tagName === 'INPUT' ? `input:${(element as HTMLInputElement).type}` : element.tagName.toLowerCase());
          found.push({
            role, name, tag: element.tagName.toLowerCase(),
            disabled: element.hasAttribute('disabled') || element.getAttribute('aria-disabled') === 'true',
            href: element instanceof HTMLAnchorElement ? element.getAttribute('href') ?? undefined : undefined,
          });
        }
        return found;
      });
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1 ||
        [...document.querySelectorAll('main, [role="main"], .astryx-layout-content')].some(el => el.scrollWidth > el.clientWidth + 1));
      const clippedTab = await page.locator('.ov-subnav ul').evaluateAll(lists => lists.some(list => {
        const box = list.getBoundingClientRect();
        return [...list.querySelectorAll('a')].some(link => {
          const tab = link.getBoundingClientRect();
          const overlap = Math.min(box.right, tab.right) - Math.max(box.left, tab.left);
          return (overlap > 1 || link.getAttribute('aria-current') === 'page') && overlap < tab.width - 1;
        });
      }));
      if (clippedTab) errors.push('A page tab is cut off or the current page is outside the row');
      inventory.push({ route, viewport: viewport.name, title: title.trim(), status: response?.status() ?? 0, errors, overflow, controls });
      if (errors.length || overflow || !title.trim()) {
        console.error(viewport.name, route, JSON.stringify({ errors, overflow, heading: !!title.trim() }));
        await writeFile(path.join(out, 'controls.json'), JSON.stringify(inventory, null, 1));
      }
      if (screenshots) {
        const file = path.join(out, 'screens', viewport.name, (route.replace(/^\//, '').replace(/\//g, '__') || 'root') + '.png');
        await mkdir(path.dirname(file), { recursive: true });
        await page.screenshot({ path: file, fullPage: false });
      }
      if (audit) {
        const violations = await scanConsole(page);
        reports.push({ route, viewport: viewport.name, violations });
        if (violations.length) {
          console.error(viewport.name, route, JSON.stringify(violations));
          process.exitCode = 1;
        }
        if (errors.length || overflow || !title.trim()) process.exitCode = 1;
        await writeFile(path.join(out, 'axe.json'), JSON.stringify(reports, null, 1));
      }
      page.off('pageerror', onError);
      page.off('console', onConsole);
      process.stdout.write(`${viewport.name} ${route} ${response?.status() ?? 'ERR'} controls=${controls.length}${errors.length ? ' errors=' + errors.length : ''}${overflow ? ' OVERFLOW' : ''}\n`);
    }
    await context.close();
  }
  await browser.close();
  await mkdir(out, { recursive: true });
  await writeFile(path.join(out, 'controls.json'), JSON.stringify(inventory, null, 1));
}

void main().catch(error => { console.error(error); process.exit(1); });
