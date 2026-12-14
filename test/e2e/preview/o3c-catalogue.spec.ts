import { expect, horizontalOverflow, isPreviewRun, test } from './fixtures';

test.skip(!isPreviewRun, 'Developer preview only');

test('O3C-26 and O3C-27 keep only nearby email documents mounted and reuse the visible preview', async ({ page, guard }) => {
  const batches: string[][] = [];
  page.on('request', request => {
    const url = new URL(request.url());
    if (url.pathname === '/api/console/studio/templates/previews') batches.push(url.searchParams.getAll('key'));
  });
  await page.goto('/marketing/templates');
  const cards = page.locator('.ov-studio-card');
  const first = cards.first().locator('.ov-studio-thumb');
  const last = cards.last().locator('.ov-studio-thumb');
  await expect(cards).toHaveCount(36);
  await expect(first.locator('iframe')).toBeAttached();
  expect(batches.some(keys => keys.length > 1)).toBe(true);
  expect(batches.every(keys => keys.length <= 8)).toBe(true);
  expect(batches.flat()).toHaveLength(new Set(batches.flat()).size);
  expect(batches.flat().length).toBeLessThan(16);
  await first.click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.locator('iframe')).toHaveAttribute('title', 'Monthly digest preview');
  // The frame title can exist while the preview is still an empty document.
  // Send Escape only once the content is visible and the modal owns focus.
  await expect(dialog.frameLocator('iframe').locator('body')).not.toBeEmpty();
  await expect(dialog.locator(':focus')).toHaveCount(1);
  expect(batches.flat().filter(key => key === 'newsletter-digest')).toHaveLength(1);
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();

  await last.scrollIntoViewIfNeeded();
  await expect(last.locator('iframe')).toBeAttached();
  await expect(first.locator('iframe')).toHaveCount(0);
  await expect(first).toHaveAccessibleName('Preview Monthly digest');
  expect(await cards.locator('iframe').count()).toBeLessThan(16);
  await first.scrollIntoViewIfNeeded();
  await expect(first.locator('iframe')).toBeAttached();
  expect(batches.flat().filter(key => key === 'newsletter-digest')).toHaveLength(1);
  await page.setViewportSize({ width: 390, height: 844 });
  await first.scrollIntoViewIfNeeded();
  await expect.poll(() => cards.locator('iframe').count()).toBeLessThan(5);
  expect(await horizontalOverflow(page)).toEqual([]);
  expect(guard.problems()).toEqual([]);
});

test('O3C-28 choose a goal and industry on a phone, compare results and reuse a design in the same draft', async ({ page, guard }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/marketing/emails/new');
  await page.waitForURL(/\/drafts\/[\da-f-]+$/);
  const draft = page.url();
  const filters = page.getByRole('group', { name: 'Match a newsletter template' });
  await expect(page.locator('.ov-studio-choice-item')).toHaveCount(12);
  await filters.getByRole('combobox', { name: 'Campaign goal' }).click();
  await page.getByRole('option', { name: /Promote an event/ }).click();
  await filters.getByRole('combobox', { name: 'Industry' }).click();
  await page.getByRole('option', { name: /Retail & e-commerce/ }).click();
  const results = page.locator('.ov-studio-choice-item');
  await expect(results).toHaveCount(3);
  await expect(filters).toContainText('3 templates');
  expect(await horizontalOverflow(page)).toEqual([]);
  await results.first().getByRole('button', { name: /^Preview / }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: 'Next template' }).click();
  await expect(dialog).toContainText('2 of 3');
  await expect(dialog.locator('iframe')).toBeVisible();
  await dialog.getByRole('button', { name: /^Use / }).click();
  await expect(page.getByRole('button', { name: 'Change design' })).toBeVisible();
  await expect(page.getByRole('status').filter({ hasText: /Saved/ })).toBeVisible();
  await expect(page).toHaveURL(draft);
  await page.getByRole('button', { name: 'Change design' }).click();
  await expect(results).toHaveCount(3);
  await filters.getByRole('button', { name: 'Clear filters' }).click();
  await expect(results).toHaveCount(12);
  expect(guard.problems()).toEqual([]);
});
