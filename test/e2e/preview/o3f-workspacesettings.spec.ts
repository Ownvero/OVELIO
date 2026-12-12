import { evidence, expect, horizontalOverflow, isPreviewRun, test } from './fixtures';

test.skip(!isPreviewRun, 'Isolated preview only');
test('F02 F07 client links carry no session and pipeline transfer requires review', async ({ page, guard }, info) => {
  await page.goto('/settings/workspaces');
  await page.getByLabel('Client name').fill('Studio North');
  await page.getByLabel('Workspace address').fill('https://studio-north.example.test');
  await page.getByRole('button', { name: 'Save link' }).click();
  const client = page.getByRole('link', { name: 'Studio North' });
  await expect(client).toHaveAttribute('href', 'https://studio-north.example.test/login');
  await expect(client).toHaveAttribute('rel', 'noopener noreferrer');
  await page.getByText('Pipeline snapshots', { exact: true }).first().click();
  await page.getByLabel('Pipeline JSON').fill(JSON.stringify({
    version: 1, name: 'North regional sales', currency: 'GBP',
    stages: [{ name: 'Discovery', probability: 15, outcome: 'open', rottingDays: 10, requiredFields: ['contact'] }],
  }));
  await page.getByRole('button', { name: 'Review snapshot' }).click();
  await expect(page.getByText(/stages to create/)).toBeVisible();
  await page.getByRole('button', { name: 'Create pipeline' }).click();
  await expect(page.getByText(/Pipeline created/).first()).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await horizontalOverflow(page)).toEqual([]);
  await evidence(page, info, '/settings/workspaces');
  expect(guard.problems()).toEqual([]);
});
