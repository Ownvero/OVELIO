import { expect, horizontalOverflow, isPreviewRun, settle, test, unique } from './fixtures';

test.skip(!isPreviewRun, 'Preview harness only: npm run build && npm run test:e2e:preview');

test('F18-05 company research needs permission, imports one CRM company and preserves it after suppression', async ({ page, guard }) => {
  const domain = 'studio-' + unique() + '.example';
  await page.goto('/crm/companies');
  await page.getByRole('link', { name: 'Prospects', exact: true }).click();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole('button', { name: 'Add prospect', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Company name').fill('Studio ' + unique());
  await dialog.getByLabel('Company domain').fill(domain);
  await dialog.getByLabel('Industry').fill('Design');
  await dialog.getByLabel('Source reference').fill('Partner agreement');
  await dialog.getByLabel('Permission to store and use this data').fill('Company approved CRM storage in writing.');
  const save = dialog.getByRole('button', { name: 'Add prospect' });
  await expect(save).toBeDisabled();
  await dialog.getByRole('checkbox').check();
  await save.click();
  await expect(dialog).toHaveCount(0);
  const company = page.getByRole('listitem').filter({ hasText: domain });
  await company.getByRole('button', { name: 'Add to CRM' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Add to CRM' }).click();
  const href = await company.getByRole('link', { name: 'Open company' }).getAttribute('href');
  expect(href).toMatch(/^\/crm\/companies\/\d+$/);
  await company.getByRole('button', { name: 'Suppress' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Suppress domain' }).click();
  await expect(company).toContainText('Suppressed');
  await page.reload();
  await settle(page);
  await expect(company).toContainText('Suppressed');
  await expect(company.getByRole('button', { name: 'Add to CRM' })).toHaveCount(0);
  expect(await horizontalOverflow(page)).toEqual([]);
  expect((await page.request.get('/api/console' + href + '/profile')).ok()).toBe(true);
  expect(guard.problems()).toEqual([]);
});
