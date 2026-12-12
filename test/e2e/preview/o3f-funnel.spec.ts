import { expect, isPreviewRun, test } from './fixtures';

test.skip(!isPreviewRun, 'Preview harness only');

test('each lifecycle bar opens the matching contact list by keyboard', async ({ page, guard }) => {
  await page.goto('/analytics/funnels');
  for (const label of ['Became a lead', 'Deal created', 'Deal won']) {
    const bar = page.getByRole('button', { name: new RegExp(label + '.*Show records') });
    await expect(bar).toBeVisible();
    const count = (await bar.innerText()).match(/([\d,]+)\s*·/)![1];
    await bar.press('Enter');
    const drawer = page.getByRole('dialog');
    await expect(drawer).toContainText(count + ' records');
    const total = Number(count.replaceAll(',', ''));
    await expect(drawer.locator('a[href^="/crm/contacts/"]')).toHaveCount(Math.min(total, 25));
    if (!total) await expect(drawer.getByText('No records behind this number')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(drawer).toBeHidden();
  }
  expect(guard.problems()).toEqual([]);
});
