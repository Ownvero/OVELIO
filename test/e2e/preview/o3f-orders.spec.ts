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
