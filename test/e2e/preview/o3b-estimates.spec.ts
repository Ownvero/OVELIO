import { test, expect, horizontalOverflow, isPreviewRun } from './fixtures';

test.skip(!isPreviewRun,'Isolated preview only');

test('A25-03 save and revise an estimate before converting the selected price to a draft quotation', async ({ page, baseURL, guard }) => {
  const origin = new URL(baseURL!).origin;
  const response = await page.request.post('/api/console/sales/deals', { headers: { origin }, data: { name: 'Estimate design work', amount: 230 } });
  expect(response.ok()).toBeTruthy();
  const deal = await response.json();
  await page.goto('/sales/deals/' + deal.id);
  await page.getByRole('link', { name: 'Estimates and price revisions' }).click();
  await page.getByRole('button', { name: 'New estimate' }).click();
  await page.getByRole('button', { name: 'Save estimate' }).click();
  await page.getByRole('button', { name: 'Revise estimate' }).click();
  await page.getByLabel(/^Price \(/).last().fill('440');
  await page.getByLabel('Estimate title').fill('Delivery scope');
  await page.getByRole('button', { name: 'Save version' }).click();
  await expect(page.getByText(/Version 2 of 2/)).toBeVisible();
  await page.reload();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole('button', { name: /^Version 1 ·/ }).click();
  await expect(page.getByRole('button', { name: 'Convert to quotation' })).toHaveCount(0);
  await page.getByRole('button', { name: /^Version 2 ·/ }).click();
  expect(await horizontalOverflow(page)).toEqual([]);
  await page.getByRole('button', { name: 'Convert to quotation' }).click();
  await page.getByRole('button', { name: 'Create quotation' }).click();
  await expect(page.getByRole('link', { name: /Source estimate/ })).toBeVisible();
  await expect(page.getByText(/440\.00/).first()).toBeVisible();
  expect(guard.problems()).toEqual([]);
});
