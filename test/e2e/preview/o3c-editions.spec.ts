import { expect, isPreviewRun, test } from './fixtures';

test.skip(!isPreviewRun, 'Developer preview only');

test('O3C-17 keyboard editing persists exclusions and recurrence while public sharing stays opt-in at 390 px', async ({ page, guard }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/marketing/emails/new?template=announce-update');
  await page.waitForURL(/\/marketing\/emails\/drafts\//);
  const include = page.getByRole('checkbox', { name: /^Product & marketing dispatch/ });
  const exclude = page.getByRole('checkbox', { name: /^Exclude Release changelog/ });
  const archive = page.getByRole('checkbox', { name: /^Make this edition public after sending/ });
  await expect(archive).not.toBeChecked();
  await include.check();
  await exclude.press('Space');
  await expect(exclude).toBeChecked();
  await expect(page.getByText(/on excluded lists\./).first()).toBeVisible();
  await archive.check();
  await page.getByRole('checkbox', { name: /^Run an A\/B test/ }).check();
  await page.getByLabel('Subject B').fill('Alternative headline for readers');
  await expect(page.getByRole('status').filter({ hasText: /Saved/ })).toBeVisible();
  await page.reload();
  await expect(include).toBeChecked();
  await expect(exclude).toBeChecked();
  await expect(archive).toBeChecked();
  await expect(page.getByLabel('Subject B')).toHaveValue('Alternative headline for readers');
  await page.getByRole('button', { name: /Continue: Review/ }).click();
  await page.getByRole('button', { name: 'Preview B', exact: true }).click();
  await expect(page.locator('.ov-studio-inbox strong')).toHaveText('Alternative headline for readers');
  await page.getByRole('button', { name: /Schedule & send/ }).first().click();
  await page.getByText('One edition only', { exact: true }).first().click();
  await page.getByRole('option', { name: 'Weekly' }).click();
  await expect(page.getByRole('status').filter({ hasText: /Saved/ })).toBeVisible();
  await page.reload();
  await expect(page.getByText(/Launching prepares a draft/)).toBeVisible();
  await expect(page.getByText('Public sharing simulated in preview')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Schedule', exact: true })).toBeDisabled();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
  expect(guard.problems()).toEqual([]);
});
