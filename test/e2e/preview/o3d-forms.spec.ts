import { expect, horizontalOverflow, isPreviewRun, json, test, unique } from './fixtures';
import type { FormDetail, FormSubmissionRow } from '../../../src/contracts/sites';

test.skip(!isPreviewRun, 'Developer preview only');

test('O3D-13 required multi-choice rules, step navigation and correction work at 390px', async ({ page, browser, baseURL, guard }) => {
  const form = await json<FormDetail>(await page.request.post('/api/console/sites/forms', {
    headers: { origin: baseURL! },
    data: {
      name: `O3D feedback ${unique()}`,
      fields: [
        { key: 'products', label: 'Products', type: 'checkboxes', required: true, options: ['Calendar', 'Forms'] },
        { key: 'feedback', label: 'Feedback', type: 'text', required: true, showIf: [{ field: 'products', operator: 'checked' }] },
        { key: 'email', label: 'Email', type: 'email', required: true, mapsTo: 'email', step: 1 },
      ],
      settings: { steps: [{ title: 'Experience' }, { title: 'About you' }], submitLabel: 'Share feedback' },
    },
  }));
  const guest = await browser.newPage({ baseURL, viewport: { width: 390, height: 844 } });
  try {
    await guest.goto(`/f/${form.id}`);
    const next = guest.getByRole('button', { name: 'Next' });
    const product = guest.getByRole('checkbox', { name: 'Forms' });
    const notes = guest.getByLabel('Feedback', { exact: false }).and(guest.locator('input'));
    await next.click();
    await expect(guest.getByText('Choose at least one option.')).toBeVisible();
    await expect(guest.getByRole('checkbox', { name: 'Calendar' })).toBeFocused();
    await expect(notes).toBeHidden();
    await product.check();
    await expect(notes).toBeVisible();
    await next.click();
    await expect(notes).toBeFocused();
    await notes.fill('Easier scheduling');
    await next.click();
    const email = guest.getByRole('textbox', { name: 'Email' });
    await expect(email).toBeFocused();
    await guest.getByRole('button', { name: 'Back' }).click();
    await expect(notes).toHaveValue('Easier scheduling');
    expect(await horizontalOverflow(guest)).toEqual([]);
    await next.click();
    await email.fill(`o3d.${unique()}@example.test`);
    await guest.getByRole('button', { name: 'Share feedback' }).click();
    await expect(guest.getByRole('status')).toContainText('Thank you');
  } finally {
    await guest.close();
  }
  const { items } = await json<{ items: FormSubmissionRow[] }>(await page.request.get(`/api/console/sites/forms/${form.id}/submissions`));
  expect(items).toHaveLength(1);
  expect(items[0].values.products).toEqual(['Forms']);
  expect(items[0].values.feedback).toBe('Easier scheduling');
  expect(items[0].contactId).toBeTruthy();
  expect(guard.problems()).toEqual([]);
});
