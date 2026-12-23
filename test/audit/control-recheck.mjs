// Context-specific evidence for controls with no observable effect or intermittent load failures.
// node --import tsx test/audit/control-recheck.mjs http://127.0.0.1:3216 test-results/capture/controls.json test-results/recheck.json
import { chromium } from 'playwright';
import { readFile, writeFile } from 'node:fs/promises';
import { signInForAudit, visitForAudit } from '../../scripts/preview-audit';

const [base, capture, out, ...only] = process.argv.slice(2);
if (!out || !['127.0.0.1', 'localhost'].includes(new URL(base).hostname)) throw new Error('Specify a local preview, capture and output path.');
const inventory = JSON.parse(await readFile(capture, 'utf8'));
const browser = await chromium.launch({ executablePath: process.env.OWNVERO_CRM_TEST_CHROMIUM });
const results = [];
const links = [];
try {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' });
  await signInForAudit(ctx, base);
  const page = await ctx.newPage();
  page.setDefaultTimeout(10000);
  async function check(route, name, run) {
    if (only.length && !only.includes(route) && !only.includes(name)) return;
    try {
      await visitForAudit(page, base, route);
      const outcome = await run();
      if (!outcome) throw new Error('No change observed');
      results.push({ route, name, outcome });
    } catch (err) {
      results.push({ route, name, error: err.message.split('\n')[0] });
    }
    console.log(results.at(-1));
  }
  const byName = (name, role = 'button') => page.getByRole(role, { name, exact: true });
  const popup = '[role="dialog"]:visible, [role="menu"]:visible, [role="listbox"]:visible, dialog[open], [popover]:popover-open';
  const open = async (locator) => {
    const target = locator.first();
    await target.click();
    await page.locator(popup).first().waitFor({ state: 'visible' });
    return 'Open panel or list';
  };
  await check('/crm', 'Saved views', () => open(page.getByRole('combobox').filter({ hasText: 'Saved views' }).or(byName('Saved views', 'combobox'))));
  for (const name of ['Dev Raman', 'Dina Farah', 'Olivia Shaw', 'Grace Liu', 'Noah Ellison', 'Tom Whitaker']) {
    const label = 'Set next action, edit next action for ' + name;
    await check('/crm/leads', label, () => open(page.getByRole('button', { name: 'edit next action for ' + name })));
  }
  for (const label of ['Add deal in Negotiation', 'Actions for Harbourline Retail — Loyalty platform']) {
    await check('/sales', label, () => open(byName(label)));
  }
  for (const [route, field] of [['/sales/inbox', 'Search email'], ['/marketing/emails', 'Search emails'], ['/analytics/website', 'Search events']]) {
    await check(route, 'Search', async () => {
      await page.getByLabel(field, { exact: true }).fill('audit-needle');
      const observed = page.waitForResponse(r => r.url().includes('/api/console/') && r.url().includes('audit-needle'));
      await byName('Search').click();
      return (await observed).ok() && 'Search request with entered value';
    });
  }
  for (const [route, other, first] of [['/sales/inbox', 'Activity', 'Threads'], ['/marketing', 'Calendar', 'List'], ['/analytics/sales', 'Source', 'Owner'], ['/crm/fields', 'Company fields', 'Contact fields'], ['/analytics/attribution', 'First', 'Linear'],
    ['/analytics/website', 'Expanded', 'Compact'], ['/analytics/website', 'Unique visitors', 'Page views'],
    ['/analytics/website', 'Cohorts (0)', 'Segments (1)']]) {
    await check(route, first, async () => {
      const tab = byName(first, 'radio');
      await byName(other, 'radio').click();
      if (await tab.getAttribute('aria-checked') === 'true') throw new Error('Alternate selection failed');
      await tab.click();
      return await tab.getAttribute('aria-checked') === 'true' && 'Switched away and back';
    });
  }
  await check('/sales/sequences', 'New lead follow-up', async () => {
    const row = byName('New lead follow-up');
    await row.click();
    const selected = await page.getByText('Enrolments · New lead follow-up', { exact: true }).count();
    return selected > 0 && 'Already selected, details present';
  });
  for (const route of ['/marketing/media', '/sites/assets']) {
    await check(route, 'Copy URL', async () => {
      // Read only from a fresh, isolated browser clipboard, and retain no clipboard content.
      await ctx.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: base });
      await byName('Copy URL').first().click();
      await page.waitForFunction(async () => /^https?:\/\//.test(await navigator.clipboard.readText()));
      return 'URL copied';
    });
  }
  await check('/marketing/transactional', 'Transactional Receipt', () => open(page.getByRole('combobox').filter({ hasText: 'Transactional Receipt' })));
  for (const index of [0, 1, 2]) await check('/sites', 'Stats ' + (index + 1), () => open(byName('Stats').nth(index)));
  await check('/sites', 'More actions', () => open(byName('More actions')));
  await check('/sites/popups', 'Edit', () => open(byName('Edit')));
  for (const route of ['/analytics', '/analytics/sales']) {
    await check(route, 'Show table', async () => {
      await byName('Show table').first().click();
      await byName('Show chart').first().waitFor();
      return 'Switched from chart to table';
    });
  }
  for (const [route, pattern] of [['/analytics/marketing', /No campaign.*Show records/], ['/analytics/funnels', /Deal won.*Show records/], ['/analytics/funnels', /Deal created.*Show records/]]) {
    await check(route, String(pattern), () => open(page.getByRole('button', { name: pattern })));
  }
  for (const title of ['Customer case study', "Editor's letter"]) {
    await check('/marketing/templates', title, async () => {
      await byName('Add ' + title + ' to favourites').click();
      await page.reload();
      await byName('Remove ' + title + ' from favourites').waitFor();
      return 'Favourite retained after reload';
    });
  }
  await check('/marketing/templates', 'Favourites', async () => {
    await byName('Favourites (2)').click();
    await page.waitForFunction(() => document.querySelectorAll('.ov-studio-gallery article').length === 2);
    return 'Filtered to the two saved templates';
  });
  await check('/marketing/templates', "Preview Editor's letter", () => open(byName("Preview Editor's letter")));
  await check('/marketing/templates', 'Create newsletter', async () => {
    await byName('Create newsletter').first().click();
    await page.waitForURL(/marketing\/emails\/drafts\//);
    return 'Opened saved newsletter draft';
  });
  for (const name of ['Negotiation', 'Proposal', 'Qualified', 'Lead in']) {
    await check('/sales/pipelines', 'Reorder ' + name, async () => {
      const handle = byName('Reorder ' + name);
      await handle.focus();
      await handle.press('Space');
      await page.waitForFunction(() => document.querySelector('.ov-crm-handle[aria-pressed=true]') !== null);
      await page.keyboard.press('Escape');
      return 'Keyboard drag activated and cancelled';
    });
  }
  for (const index of [0, 1, 2]) {
    await check('/settings/privacy', 'Copy code ' + (index + 1), async () => {
      await ctx.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: base });
      await page.evaluate(() => navigator.clipboard.writeText(''));
      await byName('Copy code').nth(index).click();
      await page.waitForFunction(async () => (await navigator.clipboard.readText()).length > 0);
      return 'Copied code to isolated browser clipboard';
    });
  }
  const hrefs = only.length ? [] : [...new Set(inventory.flatMap(entry => entry.controls.map(item => item.href))
    .filter(href => href?.startsWith('/') && !href.startsWith('//') && !href.startsWith('/api/'))
    .map(href => href.split('#')[0]))];
  for (const href of hrefs) {
    const url = new URL(href, base);
    if (url.origin !== new URL(base).origin) throw new Error('External URL in capture');
    const res = await ctx.request.get(url.href, { maxRedirects: 0 });
    links.push({ href, status: res.status() });
  }
} finally {
  await browser.close();
  await writeFile(out, JSON.stringify({ results, links }, null, 1));
}
if (results.some(item => item.error) || links.some(item => item.status >= 400)) process.exitCode = 1;
