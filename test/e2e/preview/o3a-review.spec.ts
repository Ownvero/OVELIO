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

test('O3A-20 keyboard saves reuse the confirmed batch, recover from a conflicting task and recheck completion', async ({ page, guard, baseURL }) => {
  const path = '/api/console/crm/my-work/follow-ups';
  const headers = { origin: new URL(baseURL!).origin };
  const before = await json<FollowUpPage>(await page.request.get(path));
  expect(before.items.length).toBeGreaterThan(1);
  const ids: string[] = [];
  let reads = 0;
  page.on('request', request => {
    if (new URL(request.url()).pathname === path && request.method() === 'GET') reads++;
  });
  await page.goto('/my-work?review=follow-ups');
  const drawer = page.getByRole('dialog');
  const title = drawer.getByLabel('Task title');
  const submit = () => page.waitForResponse(res => res.url().endsWith(path) && res.request().method() === 'POST');
  try {
    await expect(drawer).toContainText(before.items[0].name);
    const opened = reads;
    await title.fill('Review the proposed scope');
    const first = submit();
    await title.press('Control+Enter');
    const result = await first;
    expect(result.status()).toBe(201);
    ids.push((await result.json()).id);
    await expect(drawer.locator('.ov-review-record h2')).toHaveText(before.items[1].name);
    await expect(drawer).toContainText('1 of ' + (before.total - 1));
    expect(reads).toBe(opened);

    // Another client finished the next record while our first batch was open.
    const competing = await page.request.post(path, { headers, data: {
      dealId: before.items[1].id, title: 'Follow up from another tab', type: 'call', dueAt: new Date(Date.now() + 3_600_000).toISOString(),
    } });
    expect(competing.status()).toBe(201);
    ids.push((await competing.json()).id);
    const second = submit();
    await title.press('Meta+Enter');
    expect((await second).status()).toBe(409);
    await expect(drawer).toContainText('already has an open task');
    await expect(drawer).toContainText('1 task saved');
    await drawer.getByRole('button', { name: 'Refresh queue' }).click();
    if (before.total === 2) await expect(drawer).toContainText('Every open deal has a next step');
    else await expect(drawer.locator('.ov-review-record h2')).toHaveText(before.items[2].name);
    expect(reads).toBe(opened + 1);
    if (before.total === 3) {
      const last = submit();
      await title.press('Control+Enter');
      const saved = await last;
      expect(saved.status()).toBe(201);
      ids.push((await saved.json()).id);
      await expect(drawer).toContainText('Every open deal has a next step');
      expect(reads).toBe(opened + 2);
    }
    expect((await json<FollowUpPage>(await page.request.get(path))).total).toBe(before.total - ids.length);
    // Chromium also reports the explicit conflict above as a resource error.
    expect(guard.problems().filter(problem => !/status of 409 \(Conflict\).*\/my-work\/follow-ups\)$/.test(problem))).toEqual([]);
  } finally {
    for (const id of ids) expect((await page.request.delete('/api/console/sales/tasks/' + id, { headers })).ok()).toBe(true);
  }
});
