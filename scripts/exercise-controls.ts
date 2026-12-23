// Ownvero CRM 3.0 control exerciser (O3F-). On a running developer preview (sample data, nothing leaves the machine), opens
// every navigation route, then clicks each visible, enabled, non-destructive button-like control in turn on a fresh
// load and records what happened: a dialog/menu/drawer opened, the URL changed, a console API request was made, the
// DOM changed, or nothing at all ("inert"). Links are checked by fetching their targets. Page errors and console API
// 5xx responses after a click are recorded as failures.
//
// Destructive or outward-facing controls (delete, archive, send, launch, publish, sign out, disconnect …) are not
// clicked; they are listed as "skipped (destructive)" and covered by named unit and journey tests instead.
//
//   node --import tsx scripts/exercise-controls.ts --out docs/release/evidence/ownvero-crm-3/after/exercise.json [--base http://localhost:3206]
import { mkdir, writeFile } from 'node:fs/promises';
import { existsSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright';
import type { Page } from 'playwright';
import { signInForAudit, visitForAudit } from './preview-audit';
import { workspaces } from '../src/components/nav';

const args = new Map<string, string>();
for (let index = 2; index < process.argv.length; index += 2) args.set(process.argv[index].replace(/^--/, ''), process.argv[index + 1]);
const base = args.get('base') ?? 'http://localhost:3206';
const out = args.get('out') ?? 'docs/release/evidence/ownvero-crm-3/exercise.json';
const only = args.get('routes')?.split(',');
const routes = only ?? [...new Set(workspaces.flatMap(space => space.items.map(item => item.href)))];
const destructive = /delete|remove|archive|discard|sign out|log out|disconnect|revoke|send( |$)|send now|launch|publish|unpublish|start sending|cancel campaign|refund|void|merge|reset|retry all|deactivate|disable/i;

type Outcome = 'dialog' | 'navigated' | 'request' | 'dom-change' | 'inert' | 'error' | 'skipped (destructive)' | 'not clickable';
type Result = { route: string; control: string; role: string; outcome: Outcome; detail?: string };

const selector = 'button:not([disabled]):not([aria-disabled="true"]), [role="button"]:not([aria-disabled="true"]), [role="tab"], [role="switch"], [role="checkbox"]:not(input), summary';

async function snapshot(page: Page) {
  return page.evaluate(() => ({
    url: location.href,
    content: document.querySelector('main')?.innerText,
    dialogs: document.querySelectorAll('[role="dialog"], [role="menu"], [role="listbox"], dialog[open], [popover]:popover-open').length,
    selected: [...document.querySelectorAll('[aria-selected=true],[aria-pressed=true],[aria-checked=true],input:checked,details[open]')].map(el => el.outerHTML.slice(0, 250)),
  }));
}

async function controlsOn(page: Page) {
  return page.evaluate(sel => {
    const seen = new Map<string, number>();
    return [...document.querySelectorAll<HTMLElement>(sel)].flatMap((element, position) => {
      const rect = element.getBoundingClientRect();
      if (!rect.width || !rect.height || getComputedStyle(element).visibility === 'hidden') return [];
      if (element.closest('header, nav, [role="navigation"], .ov-subnav, [inert], [aria-hidden="true"]')) return []; // shell chrome is exercised once, separately
      const label = element.getAttribute('aria-labelledby')?.split(/\s+/).map(id => document.getElementById(id)?.textContent).join(' ');
      const name = (element.getAttribute('aria-label') || label || (element instanceof HTMLInputElement && element.labels?.[0]?.textContent) || element.textContent || element.getAttribute('title') || '').replace(/\s+/g, ' ').trim().slice(0, 80);
      const role = element.getAttribute('role') || element.tagName.toLowerCase();
      const key = role + '|' + name;
      const index = seen.get(key) ?? 0;
      seen.set(key, index + 1);
      return index < 3 ? [{ name, role, index, position }] : []; // repeated row controls: the first three are representative
    });
  }, selector);
}

async function main() {
  const browser = await chromium.launch(existsSync('/opt/pw-browsers/chromium') ? { executablePath: '/opt/pw-browsers/chromium' } : {});
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' });
  await signInForAudit(context, base);
  const pages = await Promise.all([context.newPage(), context.newPage()]);
  const results: Result[] = [];
  const links = new Map<string, number>();

  await mkdir(path.dirname(out), { recursive: true });
  const completed: string[] = [];
  const pending = [...routes];
  async function exercise(page: Page) {
    for (let route = pending.shift(); route; route = pending.shift()) {
      await visitForAudit(page, base, route);
      const hrefs = await page.$$eval('a[href^="/"]', anchors => [...new Set(anchors.map(anchor => anchor.getAttribute('href')!.split('#')[0]))]);
      for (const href of hrefs) {
        if (links.has(href) || href.startsWith('/api/') || href.startsWith('//')) continue;
        const response = await context.request.get(base + href, { maxRedirects: 3 }).catch(() => null);
        links.set(href, response?.status() ?? 0);
      }
      const controls = await controlsOn(page);
      // Work backwards so completing the first row does not shift the indexes of later ones.
      for (const control of controls.reverse()) {
        if (destructive.test(control.name)) { results.push({ route, control: control.name, role: control.role, outcome: 'skipped (destructive)' }); continue; }
        await visitForAudit(page, base, route);
        const errors: string[] = [];
        let requests = 0;
        const onError = (error: Error) => errors.push(error.message);
        const onResponse = (response: { url(): string; status(): number; request(): { method(): string } }) => {
          const url = new URL(response.url());
          if (url.pathname.startsWith('/api/console')) { requests += 1; if (response.status() >= 500) errors.push(`HTTP ${response.status()} ${response.request().method()} ${url.pathname}`); }
        };
        page.on('pageerror', onError);
        page.on('response', onResponse);
        // Re-resolve the same visible control, including its row occurrence. A substring
        // match can pick a different (even destructive) button after a list mutates.
        const resolveControl = async () => (await controlsOn(page)).find(item =>
          item.name === control.name && item.role === control.role && item.index === control.index);
        // Suspense boundaries can finish after the document and other panels are ready.
        let current = await resolveControl();
        for (let attempt = 0; !current && attempt < 8; attempt++) {
          await page.waitForTimeout(250);
          current = await resolveControl();
        }
        const locator = page.locator(selector).nth(current?.position ?? control.position);
        const before = await snapshot(page);
        const expandedBefore = await locator.getAttribute('aria-expanded', { timeout: 800 }).catch(() => null);
        let outcome: Outcome = 'inert';
        let detail: string | undefined;
        try {
          if (!current || !current.name) throw new Error('Missing or unnamed after reload');
          const initial = await locator.evaluate(element => ({
            active: element.matches('[aria-selected=true],[aria-current=page],[aria-pressed=true],[aria-checked=true]'),
            disabled: element.matches(':disabled,[aria-disabled=true]'),
            type: element.getAttribute('type'),
          }));
          await locator.click({ timeout: 3000 });
          await page.waitForTimeout(500);
          await page.locator('[aria-busy="true"]').first().waitFor({ state: 'hidden', timeout: 5000 });
          const after = await snapshot(page);
          const expandedAfter = await locator.getAttribute('aria-expanded', { timeout: 500 }).catch(() => null);
          if (errors.length) { outcome = 'error'; detail = errors.join(' | ').slice(0, 300); }
          else if (after.dialogs > before.dialogs || (expandedAfter !== expandedBefore && expandedAfter === 'true')) outcome = 'dialog';
          else if (after.url !== before.url) { outcome = 'navigated'; detail = new URL(after.url).pathname; }
          else if (requests) outcome = 'request';
          else if (after.content !== before.content || JSON.stringify(after.selected) !== JSON.stringify(before.selected)) outcome = 'dom-change';
          else detail = JSON.stringify(initial);
        } catch (error) {
          outcome = 'not clickable';
          detail = error instanceof Error ? error.message.split('\n')[0].slice(0, 160) : String(error);
        }
        page.off('pageerror', onError);
        page.off('response', onResponse);
        results.push({ route, control: control.name, role: control.role, outcome, detail });
      }
      const summary = results.filter(item => item.route === route).reduce<Record<string, number>>((all, item) => ({ ...all, [item.outcome]: (all[item.outcome] ?? 0) + 1 }), {});
      completed.push(route);
      // Synchronous, single-writer checkpoint. A partial file must never look like final acceptance.
      writeFileSync(out, JSON.stringify({ partial: true, base, routes, completed, results }, null, 1));
      process.stdout.write(`${route} ${JSON.stringify(summary)}\n`);
    }
  }
  await Promise.all(pages.map(exercise));
  await browser.close();
  if (pending.length) throw new Error('Incomplete sweep');
  const brokenLinks = [...links].filter(([, status]) => status >= 400 || status === 0).map(([href, status]) => ({ href, status }));
  const totals = results.reduce<Record<string, number>>((all, item) => ({ ...all, [item.outcome]: (all[item.outcome] ?? 0) + 1 }), {});
  await writeFile(out, JSON.stringify({ base, routes, at: new Date().toISOString(), totals, linksChecked: links.size, brokenLinks, results }, null, 1));
  if (totals.error || brokenLinks.length) process.exitCode = 1;
  console.log(JSON.stringify({ totals, linksChecked: links.size, brokenLinks: brokenLinks.length }));
}
void main().catch(error => { console.error(error); process.exit(1); });
