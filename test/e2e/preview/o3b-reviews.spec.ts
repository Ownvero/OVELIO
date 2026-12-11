import { expect, horizontalOverflow, isPreviewRun, json, test, unique } from './fixtures';

test.skip(!isPreviewRun, 'Preview harness only: npm run build && npm run test:e2e:preview');

test('O3B-18 configure the review destination and keep an accurate request history at 390 px', async ({ page, guard, baseURL }) => {
  const origin = new URL(baseURL!).origin;
  const headers = { origin };
  const recipient = 'review-' + unique() + '@example.test';
  const { id } = await json<{ id: number }>(await page.request.post('/api/console/contacts', {
    headers, data: { email: recipient, firstName: 'Review', consent: 'opted_in', evidence: 'Preview acceptance test' },
  }));
  const previous = await json<{ url: string }>(await page.request.get('/api/console/crm/contacts/' + id + '/reviews'));
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/crm/contacts/' + id);
  await page.getByRole('button', { name: previous.url ? 'Edit review link' : 'Set review link', exact: true }).click();
  const dialog = page.getByRole('dialog');
  try {
    await dialog.getByLabel('Public review page').fill('https://reviews.ownvero.co.uk/write/' + unique());
    await dialog.getByRole('button', { name: 'Save review link' }).click();
    await expect(dialog).toBeHidden();
    await page.getByRole('button', { name: 'Request a review', exact: true }).click();
    await expect(dialog.getByText('Email ' + recipient)).toBeVisible();
    await dialog.getByRole('button', { name: 'Send review request', exact: true }).click();
    const history = page.getByRole('list', { name: 'Review request history' });
    await expect(history.getByText('Not sent', { exact: true })).toBeVisible();
    await page.reload();
    await expect(history.getByRole('listitem')).toHaveCount(1);
    await expect(history).toContainText('developer preview has no email relay');
    expect(await horizontalOverflow(page)).toEqual([]);
    expect(guard.problems()).toEqual([]);
  } finally {
    await json(await page.request.put('/api/console/crm/review-link', { headers, data: { url: previous.url } }));
  }
});
