// Release evidence must never come from a login screen, a customer database or a redirect.
import { AxeBuilder } from '@axe-core/playwright';
import type { BrowserContext, Page } from 'playwright';

export async function signInForAudit(context: BrowserContext, base: string) {
  const origin = new URL(base).origin;
  const health = await context.request.get(origin + '/api/health', { maxRedirects: 0 });
  const state = health.ok() && await health.json();
  if (state?.mode !== 'developer_preview' || state.storage !== 'embedded') {
    throw new Error('Run this check against an isolated, embedded developer preview.');
  }
  const login = await context.request.post(origin + '/api/auth/dev-login', { headers: { origin }, maxRedirects: 0 });
  if (!login.ok()) throw new Error(`Preview sign-in failed: HTTP ${login.status()}`);
}

export async function visitForAudit(page: Page, base: string, route: string) {
  const url = new URL(route, base);
  if (url.origin !== new URL(base).origin) throw new Error('Audit routes must be local to the preview.');
  const response = await page.goto(url.href);
  if (!response?.ok() || new URL(page.url()).pathname !== url.pathname) {
    throw new Error(`Could not verify ${route}: HTTP ${response?.status()} on ${page.url()}`);
  }
  await page.waitForLoadState('networkidle', { timeout: 12000 });
  await page.locator('[aria-busy="true"]').first().waitFor({ state: 'hidden', timeout: 8000 });
  return response;
}

/** Inspect the console document. Authored template/site frames have separate rendering checks. */
export async function scanConsole(page: Page) {
  // Run in-page so that a library of sandboxed template previews does not require a helper page per run.
  const run = new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).setLegacyMode(true).exclude('iframe').analyze();
  const report = await Promise.race([run, new Promise<null>(resolve => setTimeout(() => resolve(null), 90_000).unref())]);
  if (!report) return [{ id: 'sweep-timeout', impact: null, help: 'axe did not finish within 90 s, page unchecked', nodes: 0, targets: [] }];
  return report.violations.map(item => ({
    id: item.id, impact: item.impact ?? null, help: item.help, nodes: item.nodes.length,
    targets: item.nodes.slice(0, 3).map(node => node.target.join(' ')),
  }));
}
