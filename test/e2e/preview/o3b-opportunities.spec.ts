import { expect, horizontalOverflow, isPreviewRun, json, settle, test, unique } from './fixtures';

test.skip(!isPreviewRun, 'Preview harness only: npm run build && npm run test:e2e:preview');

test('A14-06 map, preview and import deals, then undo the batch on a phone after reload', async ({ page, guard, baseURL }) => {
  const token = unique();
  const fileName = 'pipeline-' + token + '.csv';
  const email = 'deal-' + token + '@example.test';
  const name = 'Studio renewal ' + token;
  const { id } = await json<{ id: number }>(await page.request.post('/api/console/contacts', {
    headers: { origin: new URL(baseURL!).origin }, data: { firstName: 'Ari', lastName: 'Studio', email },
  }));
  const find = () => page.request.get('/api/console/sales/deals?q=' + encodeURIComponent(name))
    .then(response => json<{ total: number; items: { name: string; contactId: number; stageName: string; amount: number }[] }>(response));
  await page.goto('/sales');
  await page.getByRole('link', { name: 'Import deals' }).click();
  await page.locator('input[type="file"]').setInputFiles({
    name: fileName, mimeType: 'text/csv', buffer: Buffer.from(`Project,Stage,Contact email,Value\n${name},Interested,${email},950.25\n`),
  });
  for (const [label, option] of [['Deal name', 'Project'], ['Interested', 'Qualified']]) {
    const trigger = page.getByRole('combobox', { name: label }).or(page.getByRole('button', { name: new RegExp('^' + label) }));
    await trigger.press('Enter');
    await page.getByRole('option', { name: option, exact: true }).click();
  }
  await page.getByRole('button', { name: 'Preview deals' }).click();
  const review = page.getByRole('group', { name: 'Deal preview' });
  await expect(review).toContainText(email);
  await expect(review).toContainText('Qualified');
  expect((await find()).total).toBe(0);
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await horizontalOverflow(page)).toEqual([]);
  await review.getByRole('button', { name: 'Import 1 deal' }).press('Enter');
  await expect(page.getByText(/Imported 1 deal into/).first()).toBeVisible();
  expect((await find()).items).toMatchObject([{ name, contactId: id, stageName: 'Qualified', amount: 950.25 }]);
  await page.reload();
  await settle(page);
  const receipt = page.getByRole('listitem').filter({ hasText: fileName });
  await receipt.getByRole('button', { name: 'Undo import' }).click();
  await page.getByRole('button', { name: 'Archive unchanged deals' }).click();
  await expect(receipt).toContainText('Archived 1 deal');
  expect((await find()).total).toBe(0);
  expect(await horizontalOverflow(page)).toEqual([]);
  expect(guard.problems()).toEqual([]);
});
