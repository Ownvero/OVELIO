import type { CrmTask, FollowUpPage } from '../../../src/contracts/crm';
import { expect, horizontalOverflow, isPreviewRun, json, settle, test } from './fixtures';

test.skip(!isPreviewRun, 'Isolated embedded preview only');

test('PERF-02 Contacts stays idle until keyboard focus or pointer intent, then opens the record', async ({ page, guard }) => {
  const fetched = new Set<string>();
  page.on('request', request => {
    const url = new URL(request.url());
    if (url.searchParams.has('_rsc') && url.pathname.startsWith('/crm/contacts/')) fetched.add(url.pathname);
  });
  await page.goto('/crm');
  const first = page.locator('table a[href^="/crm/contacts/"]').first();
  await expect(first).toBeVisible();
  await settle(page);
  expect(fetched.size).toBe(0);
  const href = (await first.getAttribute('href'))!;
  await first.focus();
  await expect.poll(() => fetched.has(href)).toBe(true);
  await first.press('Enter');
  await expect(page).toHaveURL(new RegExp(href + '$'));
  await settle(page);
  expect(guard.problems()).toEqual([]);
});

test('O3A-18 phone review skips without changes, saves one linked task and advances after reload', async ({ page, guard, baseURL }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const path = '/api/console/crm/my-work/follow-ups';
  const list = async () => json<FollowUpPage>(await page.request.get(path));
  const before = await list();
  expect(before.total).toBeGreaterThan(1);
  const [first, second] = before.items;
  await page.goto('/my-work');
  await page.getByRole('button', { name: 'Review deals' }).click();
  const drawer = page.getByRole('dialog');
  await expect(drawer).toContainText(first.name);
  await page.reload();
  await expect(drawer).toContainText(first.name);
  await drawer.getByRole('button', { name: 'Skip' }).click();
  await expect(drawer).toContainText(second.name);
  expect((await list()).total).toBe(before.total);
  await drawer.getByRole('button', { name: 'Previous deal' }).click();
  await expect(drawer).toContainText(first.name);
  await drawer.getByLabel('Task title').fill('Agree the next step');
  await drawer.getByRole('button', { name: 'In one hour' }).click();
  expect(await horizontalOverflow(page)).toEqual([]);
  let dashboardReads = 0;
  page.on('request', req => { if (new URL(req.url()).pathname === '/api/console/crm/my-work') dashboardReads++; });
  const posted = page.waitForResponse(res => res.url().endsWith(path) && res.request().method() === 'POST');
  await drawer.getByRole('button', { name: 'Save and next' }).click();
  const response = await posted;
  expect(response.status()).toBe(201);
  const { id } = await response.json();
  try {
    await expect(drawer).toContainText('1 task saved');
    await expect(drawer).toContainText(second.name);
    expect((await list()).total).toBe(before.total - 1);
    expect(dashboardReads).toBe(0);
    await page.keyboard.press('Escape');
    await expect.poll(() => dashboardReads).toBe(1);
    await page.getByRole('button', { name: 'Review deals' }).click();
    await expect(drawer).toContainText(second.name);
    await page.reload();
    await expect(drawer).toContainText(second.name);
    const task = await json<CrmTask>(await page.request.get('/api/console/sales/tasks/' + id));
    expect(task).toMatchObject({ title: 'Agree the next step', status: 'open', dealId: first.id, contactId: first.contactId, assigneeId: first.ownerId });
    await page.keyboard.press('Escape');
    await expect(drawer).toBeHidden();
    await expect(page).toHaveURL(/\/my-work$/);
    expect(guard.problems()).toEqual([]);
  } finally {
    const removed = await page.request.delete('/api/console/sales/tasks/' + id, { headers: { origin: new URL(baseURL!).origin } });
    expect(removed.ok()).toBe(true);
  }
});
