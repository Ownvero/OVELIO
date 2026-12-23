// Synthetic preview only. The same routes and credentials are never used on a customer host.
import { mkdir, writeFile } from 'node:fs/promises';
import { chromium } from 'playwright';
import { scanConsole, signInForAudit, visitForAudit } from './preview-audit';
import { horizontalOverflow } from '../test/e2e/preview/fixtures';

const root = process.argv[2] || 'test-results/rc-ui';
const base = 'http://localhost:' + (process.env.OWNVERO_CRM_PREVIEW_PORT ?? '3206');
await mkdir(root, { recursive: true });
const results: object[] = [];
const browser = await chromium.launch({ executablePath: process.env.OWNVERO_CRM_TEST_CHROMIUM });
try {
  for (const [width, height, mode] of [[1440, 900, 'light'], [820, 1100, 'dark'], [390, 844, 'light']] as const) {
    const context = await browser.newContext({ viewport: { width, height }, reducedMotion: 'reduce', colorScheme: mode });
    await signInForAudit(context, base);
    await context.addCookies([{ name: 'ownvero_crm_theme', value: mode, url: base }]);
    const page = await context.newPage();
    for (const route of ['/settings/workspaces', '/sales/orders', '/sales/import', '/crm/companies', '/marketing/deliverability', '/portal/access']) {
      await visitForAudit(page, base, route);
      await page.evaluate(() => document.fonts.ready);
      const screenshot = route.split('/').at(-1) + '-' + width + '-' + mode + '.png';
      await page.screenshot({ path: root + '/' + screenshot });
      const overflow = await horizontalOverflow(page);
      const violations = await scanConsole(page);
      const theme = await page.locator('html').getAttribute('data-theme');
      results.push({ screenshot, route, width, height, theme, overflow, violations });
      console.log(screenshot, overflow.length, violations.map(item => item.id), theme);
      if (overflow.length || violations.length || (route !== '/portal/access' && theme !== mode)) process.exitCode = 1;
      await writeFile(root + '/results.json', JSON.stringify(results, null, 2));
    }
    await context.close();
  }
} finally { await browser.close(); }
