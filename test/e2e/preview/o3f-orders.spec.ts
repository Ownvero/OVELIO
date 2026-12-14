import { randomUUID } from 'node:crypto';
import { evidence, expect, horizontalOverflow, isPreviewRun, json, test } from './fixtures';

test.skip(!isPreviewRun, 'Preview harness only');

test('ORD-06 customers access their own lessons after payment on a phone and lose access after a refund', async ({ page, browser, baseURL, guard }, testInfo) => {
  const origin = new URL(baseURL!).origin;
  const post = async <T>(path: string, data: unknown) => json<T>(await page.request.post('/api/console/revenue/' + path, { headers: { origin }, data }));
  const [customer] = await json<{ id: number }[]>(await page.request.get('/api/console/crm/lookup/contacts?q=claire'));
  const product = await post<{ id: string }>('products', { name: 'New team onboarding', currency: 'GBP', unitPrice: 25 });
  const course = await post<{ id: string }>('courses', { title: 'Working together', productId: product.id, days: 30, lessons: [{
    title: 'Weekly planning', module: 'Getting started', body: 'Set aside an hour on Monday morning.', day: 0, question: 'Which day?', answer: 'Monday',
  }] });
  const order = await post<{ id: string; number: string; invoiceId: string }>('orders', {
    requestId: randomUUID(), productId: product.id, courseId: course.id, contactId: customer.id, currency: 'GBP', total: 25,
  });
  await page.goto('/sales/orders');
  await page.getByRole('button', { name: new RegExp('^' + order.number + ' ·') }).click();
  await expect(page.getByRole('dialog').getByText('Awaiting payment')).toBeVisible();
  await evidence(page, testInfo, '/sales/orders');
  const { code } = await post<{ code: string }>('orders/' + order.id, { action: 'invite' });
  const phone = await browser.newPage({ viewport: { width: 390, height: 844 } });
  try {
    await phone.goto(origin + '/portal/access');
    await phone.getByLabel('One-time code').fill(code);
    await phone.getByRole('button', { name: 'Sign in' }).click();
    await expect(phone.getByText('Orders and invoices')).toBeVisible();
    await expect(phone.getByText('Which day?')).toHaveCount(0);
    const paid = await post<{ payments: { id: string }[] }>('invoices/' + order.invoiceId + '/payments', { amount: 25 });
    await phone.reload();
    await phone.getByLabel('Which day?').fill('Monday');
    await phone.getByRole('button', { name: 'Check answer' }).click();
    await expect(phone.getByText('Certificate of completion')).toBeVisible();
    expect(await horizontalOverflow(phone)).toEqual([]);
    await evidence(phone, testInfo, '/portal/access');
    await post('payments/' + paid.payments[0].id + '/refund', { amount: 25 });
    await phone.reload();
    await expect(phone.getByText('Certificate of completion')).toHaveCount(0);
  } finally {
    await phone.close();
  }
  expect(guard.problems()).toEqual([]);
});

test('ORD-15 create a two-product order on a phone and fulfil only its second item', async ({ page, baseURL, guard }) => {
  const origin = new URL(baseURL!).origin;
  const post = async <T>(path: string, data: unknown) => json<T>(await page.request.post('/api/console/' + path, { headers: { origin }, data }));
  const token = randomUUID().slice(0, 8);
  const email = `cart-${token}@example.test`;
  await post('contacts', { firstName: 'Harper', lastName: 'Learner', email });
  const names = [`Field guide ${token}`, `Workbook ${token}`];
  for (const name of names) await post('revenue/products', { name, unitPrice: 12.50, currency: 'GBP' });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/sales/orders');
  await page.getByRole('button', { name: 'New order' }).click();
  const drawer = page.getByRole('dialog');
  await drawer.getByPlaceholder('Search people by name or email').fill(email);
  await page.getByRole('option').filter({ hasText: email }).first().click();
  for (const [i, name] of names.entries()) {
    if (i) await drawer.getByRole('button', { name: 'Add product' }).click();
    const label = i ? 'One-time product 2' : 'One-time product';
    await drawer.getByRole('combobox', { name: label }).or(drawer.getByRole('button', { name: new RegExp('^' + label) })).last().click();
    await page.getByRole('option').filter({ hasText: name }).click();
  }
  await expect(drawer).toContainText('£25.00');
  expect(await horizontalOverflow(page)).toEqual([]);
  const created = page.waitForResponse(r => r.url().endsWith('/api/console/revenue/orders') && r.request().method() === 'POST');
  await drawer.getByRole('button', { name: 'Create order and invoice' }).click();
  const { invoiceId, number } = await (await created).json() as { invoiceId: string; number: string };
  await expect(drawer).toContainText(number);
  await post('revenue/invoices/' + invoiceId + '/payments', { amount: 25 });
  const reopen = async () => {
    await page.reload();
    await page.getByRole('button', { name: new RegExp('^' + number + ' ·') }).click();
  };
  await reopen();
  await drawer.getByRole('button', { name: 'Mark fulfilled' }).nth(1).click();
  await expect(page.getByRole('alertdialog')).toContainText(names[1]);
  await page.getByRole('alertdialog').getByRole('button', { name: 'Mark fulfilled' }).click();
  await expect(drawer).toHaveCount(0);
  await reopen();
  await expect(drawer.getByText('Fulfilled', { exact: true })).toBeVisible();
  await expect(drawer.getByRole('button', { name: 'Mark fulfilled' })).toHaveCount(1);
  expect(guard.problems()).toEqual([]);
});
