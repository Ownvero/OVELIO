// Local verification of legacy internal links and the lifecycle records panel at all three audit sizes.
// node --import tsx test/audit/funnel-state.mjs http://127.0.0.1:3216 test-results/funnel-states.json
import { chromium } from 'playwright';
import { AxeBuilder } from '@axe-core/playwright';
import { writeFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
import { signInForAudit, visitForAudit } from '../../scripts/preview-audit';

const [base, out] = process.argv.slice(2);
if (!out || !['127.0.0.1', 'localhost'].includes(new URL(base).hostname)) throw new Error('Use an embedded local preview.');
const browser = await chromium.launch({ executablePath: process.env.OWNVERO_CRM_TEST_CHROMIUM });
const redirects = [];
const states = [];
try {
  const context = await browser.newContext({ reducedMotion: 'reduce' });
  await signInForAudit(context, base);
  const page = await context.newPage();
  for (const [href, dest] of [['/campaigns/1', '/marketing/emails/1'], ['/audience/5','/crm/contacts/5'], ['/audience','/crm']]) {
    const res = await context.request.get(base + href, { maxRedirects: 0 });
    assert.equal(res.status(), 307);
    const target = new URL(res.headers().location, base);
    assert.equal(target.href, base + dest);
    const end = await visitForAudit(page, base, dest);
    redirects.push({ href, status: res.status(), dest, final: end.status() });
  }
  for (const [width, height] of [[1440,900],[768,1024],[390,844]]) {
    await page.setViewportSize({ width, height });
    await visitForAudit(page, base, '/analytics/funnels');
    for (const state of ['Overview', 'Became a lead', 'Deal created', 'Deal won']) {
      const drawer = page.getByRole('dialog');
      if (state !== 'Overview') {
        const bar = page.getByRole('button', { name: new RegExp(state + '.*Show records') });
        await bar.press('Enter');
        await drawer.getByText(/\d+ records/).first().waitFor();
      }
      const run = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
        .setLegacyMode(true).exclude('iframe').analyze();
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth > innerWidth);
      const issues = run.violations.map(v => ({ id: v.id, impact: v.impact, targets: v.nodes.map(n => n.target) }));
      states.push({ width, height, state, overflow, issues });
      if (overflow || issues.length) process.exitCode = 1;
      if (state !== 'Overview') {
        await page.keyboard.press('Escape');
        await drawer.waitFor({ state: 'hidden' });
      }
    }
  }
} finally {
  await browser.close();
  await writeFile(out, JSON.stringify({ redirects, states }, null, 1));
  console.log(redirects.length, 'redirects and', states.length, 'states visited');
}
