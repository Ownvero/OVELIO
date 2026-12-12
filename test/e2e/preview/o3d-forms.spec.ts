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
    await guest.getByRole('button', { name: 'Back', exact: true }).click();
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

test('O3D-17 publish a scored quiz, submit as a guest and inspect the saved result', async ({ page, browser, baseURL, guard }) => {
  await page.goto('/sites/forms?create=form');
  const dialog = page.getByRole('dialog');
  const name = `O3D time quiz ${unique()}`;
  await dialog.getByRole('textbox', { name: /Form name/ }).fill(name);
  await dialog.getByRole('combobox', { name: /Start with/ }).or(dialog.getByRole('button', { name: /^Start with / })).first().click();
  await page.getByRole('option', { name: /Scored quiz/ }).click();
  await dialog.getByRole('button', { name: 'Create and edit' }).click();
  await page.waitForURL(/\/sites\/forms\/[a-f\d-]{36}$/);
  const id = new URL(page.url()).pathname.split('/').at(-1);
  await page.getByRole('button', { name: /Edit How many minutes/ }).click();
  await expect(page.getByText('Correct answer', { exact: true }).first()).toBeVisible();
  await page.getByRole('button', { name: 'Publish form' }).click();
  await expect(page.getByText(/Published\. Pages using this form/)).toBeVisible();
  const guest = await browser.newPage({ baseURL, viewport: { width: 390, height: 844 } });
  try {
    await guest.goto(`/f/${id}`);
    await guest.getByRole('radio', { name: '15', exact: true }).check();
    await guest.getByRole('button', { name: 'Next' }).click();
    await guest.getByRole('textbox', { name: /Email address/ }).fill(`o3d.score.${unique()}@example.test`);
    await guest.getByRole('button', { name: 'Get my score' }).click();
    await expect(guest.getByRole('status')).toContainText('You scored 1 out of 1.');
  } finally {
    await guest.close();
  }
  await page.reload();
  await page.getByRole('button', { name: 'Results', exact: true }).click();
  await expect(page.getByRole('progressbar', { name: '15', exact: true })).toHaveAttribute('value', '1');
  await expect(page.getByRole('progressbar', { name: '20', exact: true })).toHaveAttribute('value', '0');
  await page.getByRole('button', { name: 'Submissions', exact: true }).click();
  await expect(page.getByText('Quiz score 1 / 1')).toBeVisible();
  await page.getByText('View answers').click();
  await expect(page.locator('.ov-sites-answers')).toContainText('15');
  expect(guard.problems()).toEqual([]);
});
