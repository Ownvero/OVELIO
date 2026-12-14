import { evidence, expect, horizontalOverflow, isPreviewRun, test } from './fixtures';

test.skip(!isPreviewRun, 'Isolated preview only');

test('F02-34 agency delivery persists after reload and completion on a phone', async ({ page, guard }, info) => {
  await page.goto('/agency');
  await page.getByRole('button', { name: 'Add client', exact: true }).click();
  await page.getByLabel('Client name').fill('Winter studio');
  await page.getByRole('button', { name: 'Create client', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Winter studio', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Add work', exact: true }).click();
  await page.getByLabel('Project name').fill('Site handover');
  await page.getByLabel('Work title').fill('Review final copy');
  await page.getByRole('dialog').getByRole('button', { name: 'Add work', exact: true }).click();
  await expect(page.getByText('Review final copy', { exact: true })).toBeVisible();
  await page.reload();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole('button', { name: 'Finish', exact: true }).click();
  await page.getByRole('button', { name: 'Finish work', exact: true }).click();
  await expect(page.getByText('Complete', { exact: true }).first()).toBeVisible();
  expect(await horizontalOverflow(page)).toEqual([]);
  await evidence(page, info, '/agency');
  await page.goto('/agency');
  await expect(page.getByRole('link', { name: 'Winter studio' })).toBeVisible();
  expect(await horizontalOverflow(page)).toEqual([]);
  expect(guard.problems()).toEqual([]);
});
