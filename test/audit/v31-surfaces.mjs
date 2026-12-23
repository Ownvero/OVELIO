// Limited to the built developer preview and synthetic records.
import { chromium } from 'playwright';
import { writeFile, mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { signInForAudit, visitForAudit, scanConsole } from '../../scripts/preview-audit';

const [base, out] = process.argv.slice(2);
if (!out || !['localhost','127.0.0.1'].includes(new URL(base).hostname)) throw new Error('Use a local preview and a private output directory.');
await mkdir(out, { recursive: true });
const browser = await chromium.launch({ executablePath: process.env.OWNVERO_CRM_TEST_CHROMIUM });
const results = [];
try {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' });
  context.setDefaultTimeout(60000);
  await signInForAudit(context, base);
  const page = await context.newPage();
  const surfaces = {
    '/agency': 'Client portfolio',
    '/agency/media': 'No active clients',
    '/enterprise': 'Governance history',
    '/sales/inbox/providers': 'Choose a channel',
    '/settings/workspaces/snapshots': 'Choose reusable configuration',
  };
  for (const [route, ready] of Object.entries(surfaces)) {
    const issues = [];
    const report = { route, issues, layouts: [] };
    const error = err => issues.push(err.message.split('\n')[0].slice(0, 130));
    const response = res => { if (res.status() >= 400 && res.url().startsWith(base + '/api/console/')) issues.push(new URL(res.url()).pathname+' HTTP '+res.status()); };
    page.on('pageerror', error);
    page.on('response', response);
    try {
      await page.setViewportSize({ width: 1440, height: 900 });
      await visitForAudit(page, base, route);
      await page.locator('h1').first().waitFor();
      // Wait for route-specific data after hydration. The h1 is also present on the skeleton.
      await page.getByText(ready, { exact: true }).first().waitFor();
      report.heading = await page.locator('h1').first().innerText();
      for (const [width,height] of [[1440,900],[820,1100],[390,844]]) {
        await page.setViewportSize({ width, height });
        await page.evaluate(async () => { await document.fonts.ready; await new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))); });
        const overflow = await page.evaluate(() => Math.max(0, document.documentElement.scrollWidth - innerWidth));
        report.layouts.push({ width, height, overflow });
        if (overflow > 1) issues.push('Page overflow at '+width);
        await page.screenshot({ path: join(out, route.slice(1).replaceAll('/', '-')+'-'+width+'.png') });
        if (width === 820) {
          report.axe = await scanConsole(page);
          if (report.axe.length) issues.push('Review tablet accessibility results');
        }
      }
    } catch (err) { error(err); }
    page.off('pageerror', error);
    page.off('response', response);
    results.push(report);
    await writeFile(join(out, 'surfaces.json'), JSON.stringify(results, null, 2)+'\n');
    console.log(route, report.heading, issues.length);
  }
  if (results.some(r => r.issues.length)) process.exitCode = 1;
} finally {
  await browser.close();
}
