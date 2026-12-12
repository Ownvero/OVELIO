import { clippedControls, expect, horizontalOverflow, isPreviewRun, json, settle, test, unique } from './fixtures';

test.skip(!isPreviewRun, 'Preview harness only: npm run build && npm run test:e2e:preview');

test('O3B-19 contacts retain the directory search and selected columns, never bulk selections', async ({ page, baseURL, guard }) => {
  const id = unique();
  const name = 'Jess Directory' + id;
  const email = 'directory.' + id + '@example.test';
  const headers = { origin: new URL(baseURL!).origin };
  const contact = await json<{ id: number }>(await page.request.post('/api/console/contacts', {
    headers, data: { firstName: 'Jess', lastName: 'Directory' + id, email, company: 'Nearshore Studio' },
  }));
  await page.goto('/crm');
  await settle(page);
  const search = page.getByLabel('Search contacts', { exact: true });
  await search.fill(email);
  const rows = page.locator('table tbody tr');
  await expect(rows).toHaveCount(1);
  await expect(rows.first()).toContainText(email);
  await expect(page.getByRole('button', { name: 'Filters (1)' })).toBeVisible();
  await page.getByRole('button', { name: 'Columns', exact: true }).click();
  const chooser = page.getByRole('dialog', { name: 'Choose columns' });
  await chooser.getByRole('checkbox', { name: 'Score', exact: true }).check();
  await chooser.getByRole('button', { name: 'Done' }).click();
  await rows.getByRole('checkbox').check();
  await expect(page.getByRole('region', { name: 'Bulk contact actions' })).toBeVisible();
  await page.reload();
  await settle(page);
  await expect(search).toHaveValue(email);
  await expect(rows).toHaveCount(1);
  await expect(rows.getByRole('checkbox')).not.toBeChecked();
  await expect(page.getByRole('columnheader', { name: 'Score' })).toBeVisible();
  await expect(rows.getByRole('link', { name })).toHaveAttribute('href', '/crm/contacts/' + contact.id);
  await rows.getByRole('button', { name: 'Actions for ' + name }).press('Enter');
  await page.getByRole('menuitem', { name: 'Schedule follow-up' }).click();
  const drawer = page.getByRole('dialog', { name: 'New task' });
  await expect(drawer.getByLabel('Title')).toHaveValue('Follow up with ' + name);
  await drawer.getByRole('button', { name: 'Cancel' }).click();
  await page.getByRole('button', { name: 'Clear all', exact: true }).click();
  await expect(search).toHaveValue('');
  await expect(page.getByRole('region', { name: 'Active filters' })).toHaveCount(0);
  await expect(rows.nth(1)).toBeVisible();
  expect(guard.problems()).toEqual([]);
});

test('O3B-20 phone records show open amounts and O3B-21 follow-ups stay linked to the deal and contact', async ({ page, baseURL, guard }) => {
  const id = unique();
  const email = 'mobile.' + id + '@example.test';
  const name = 'Ari Mobile' + id;
  const headers = { origin: new URL(baseURL!).origin };
  const contact = await json<{ id: number }>(await page.request.post('/api/console/contacts', {
    headers, data: { firstName: 'Ari', lastName: 'Mobile' + id, email, company: 'Nearshore Studio' },
  }));
  const deal = await json<{ id: string; name: string }>(await page.request.post('/api/console/sales/deals', {
    headers, data: { name: 'Directory renewal ' + id, amount: 3250, contactId: contact.id },
  }));
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/crm');
  await settle(page);
  const list = page.locator('.ov-crm-phone-list');
  await expect(list.getByRole('link').first()).toBeInViewport();
  const search = page.getByLabel('Search contacts', { exact: true });
  await search.fill(email);
  await search.press('Enter');
  await expect(list.getByRole('link')).toHaveCount(1);
  await expect(list.getByRole('link', { name })).toBeVisible();
  await expect(list.locator('summary')).toContainText('£3,250');
  await list.locator('summary').press('Enter');
  await expect(list.locator('dd').filter({ hasText: '1 deal' })).toBeVisible();
  await page.getByRole('button', { name: 'Filters (1)' }).click();
  await expect(page.getByText('Last active before', { exact: true })).toBeVisible();
  expect(await horizontalOverflow(page)).toEqual([]);
  expect(await clippedControls(page)).toEqual([]);

  await page.goto('/sales');
  await settle(page);
  await expect(page.locator('.ov-crm-stage-jump')).toBeVisible();
  const card = page.locator('.ov-crm-card').filter({ hasText: deal.name });
  await card.getByRole('button', { name: 'Schedule follow-up' }).click();
  const drawer = page.getByRole('dialog', { name: 'New task' });
  await expect(drawer.getByLabel('Title')).toHaveValue('Follow up: ' + deal.name);
  const saved = page.waitForResponse(response => response.url().endsWith('/api/console/sales/tasks') && response.request().method() === 'POST');
  await drawer.getByRole('button', { name: 'Create task' }).click();
  const result = await saved;
  expect(result.status()).toBe(201);
  const task = await result.json();
  expect(task).toMatchObject({ contactId: contact.id, dealId: deal.id, type: 'follow_up' });
  await expect(card).toContainText(task.title);
  expect(await horizontalOverflow(page)).toEqual([]);
  expect(guard.problems()).toEqual([]);
  await page.request.delete('/api/console/sales/tasks/' + task.id, { headers });
  expect((await page.request.post('/api/console/sales/deals/' + deal.id + '/archive', { headers, data: { archived: true } })).ok()).toBe(true);
});
