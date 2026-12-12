import type { CrmTask, DealPage, MyWork } from '../../../src/contracts/crm';
import { expect, horizontalOverflow, isPreviewRun, json, settle, test } from './fixtures';

test.skip(!isPreviewRun, 'Isolated embedded preview only');

test('O3A-12 the compact sidebar survives reload, search opens Contacts and phone overflow links work', async ({ page, guard }) => {
  await page.goto('/my-work');
  await settle(page);
  const cutTabs = () => page.locator('.ov-subnav ul').evaluate(list => {
    const box = list.getBoundingClientRect();
    return [...list.querySelectorAll('a')].filter(link => {
      const tab = link.getBoundingClientRect();
      const overlap = Math.min(box.right, tab.right) - Math.max(box.left, tab.left);
      return overlap > 1 && overlap < tab.width - 1;
    }).map(link => link.innerText);
  });
  const width = () => page.locator('.ov-sidebar').evaluate(element => element.getBoundingClientRect().width);
  const full = await width();
  await page.getByRole('button', { name: 'Collapse sidebar' }).press('Enter');
  await expect.poll(width).toBeLessThan(full / 2);
  await page.reload();
  await expect(page.getByRole('button', { name: 'Expand sidebar' })).toBeVisible();
  await expect.poll(width).toBeLessThan(full / 2);
  await page.keyboard.press('Control+k');
  const search = page.getByRole('dialog', { name: 'Search records, pages and actions' });
  await expect(search).toBeVisible();
  await page.keyboard.type('people');
  await search.getByRole('option', { name: /CRM.*Contacts/ }).click();
  await expect(page).toHaveURL(/\/crm$/);
  await settle(page);
  await expect.poll(cutTabs).toEqual([]);
  await page.setViewportSize({ width: 390, height: 844 });
  await settle(page);
  await expect(page.getByRole('button', { name: 'Expand sidebar' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Create', exact: true })).toBeInViewport();
  await expect(page.getByRole('banner').locator('.ov-wordmark')).toBeVisible();
  const wordmark = await page.getByRole('banner').locator('.ov-wordmark').boundingBox();
  const actions = await page.getByRole('banner').locator('.ov-topbar-actions').boundingBox();
  expect(wordmark!.x + wordmark!.width).toBeLessThanOrEqual(actions!.x);
  await page.getByRole('button', { name: 'All CRM pages' }).press('Enter');
  await page.getByRole('menuitem', { name: 'Invoices' }).click();
  await expect(page).toHaveURL(/\/sales\/invoices$/);
  await expect(page.locator('.ov-subnav [aria-current="page"]')).toBeInViewport({ ratio: .99 });
  await expect.poll(cutTabs).toEqual([]);
  expect(await horizontalOverflow(page)).toEqual([]);
  expect(guard.problems()).toEqual([]);
});

test('O3A-13 pipeline details match the stage and currency and a scheduled task stays attached', async ({ page, guard, baseURL }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/my-work');
  const work = await json<MyWork>(await page.request.get('/api/console/crm/my-work'));
  const first = work.pipeline!.stages.find(stage => stage.count > 0)!;
  const drawer = page.getByRole('dialog');
  await page.getByRole('button', { name: /Open pipeline/ }).click();
  await expect(drawer).toContainText(work.kpis.currencyDeals + ' deal');
  await page.keyboard.press('Escape');
  await expect(drawer).toBeHidden();
  const fetchDeals = page.waitForResponse(response => response.url().includes('/sales/deals?') && response.url().includes(first.stageId));
  await page.getByRole('button', { name: /Show records/ }).filter({ hasText: first.name }).first().press('Enter');
  const list: DealPage = await (await fetchDeals).json();
  expect(list.total).toBe(first.count);
  for (const deal of list.items) {
    expect(deal).toMatchObject({ stageId: first.stageId, ownerId: work.user.id, currency: work.currency, status: 'open' });
    await expect(drawer.locator(`a[href="/sales/deals/${deal.id}"]`)).toBeVisible();
  }
  expect(await horizontalOverflow(page)).toEqual([]);
  const deal = list.items[0];
  await drawer.getByRole('button', { name: 'Plan a task for ' + deal.name, exact: true }).click();
  const save = page.waitForResponse(response => response.request().method() === 'POST' && response.url().endsWith('/api/console/sales/tasks'));
  await drawer.getByRole('button', { name: 'Create task' }).click();
  const task: CrmTask = await (await save).json();
  expect(task).toMatchObject({ type: 'follow_up', contactId: deal.contactId, dealId: deal.id, assigneeId: work.user.id });
  await expect(drawer).toBeHidden();
  await page.reload();
  const record = await json<CrmTask>(await page.request.get('/api/console/sales/tasks/' + task.id));
  expect(record).toMatchObject({ id: task.id, dealId: deal.id, contactId: deal.contactId });
  await page.getByText('Next 7 days', { exact: true }).click();
  await expect(page.locator('.ov-day-agenda')).toContainText(task.title);
  await page.request.delete('/api/console/sales/tasks/' + task.id, { headers: { origin: new URL(baseURL!).origin } });
  expect(guard.problems()).toEqual([]);
});

test('O3A-13 failing to load My work offers a retry instead of empty counts', async ({ page }) => {
  await page.route('**/api/console/crm/my-work', route => route.fulfill({ status: 503, json: { error: 'Temporary test outage' } }), { times: 1 });
  await page.goto('/my-work');
  await expect(page.getByRole('heading', { name: 'My work could not load' })).toBeVisible();
  await expect(page.getByRole('region', { name: 'My numbers' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(page.getByRole('region', { name: 'My numbers' })).toBeVisible();
  const fetchLeads = page.waitForResponse(response => response.url().includes('/api/console/crm/leads?'));
  await page.getByRole('link', { name: /New leads/ }).click();
  const query = new URL((await fetchLeads).url()).searchParams;
  expect(query.get('status')).toBe('new');
  expect(query.get('ownerId')).toBe('me');
});

test('O3A-14 company details preview edits and discard without changing saved branding', async ({ page, guard }) => {
  await page.goto('/settings');
  const name = page.getByRole('textbox', { name: /^Company name/ });
  const original = await name.inputValue();
  await name.fill('Preview only');
  const footer = page.locator('.ov-brand-example');
  await expect(footer).toContainText('Preview only');
  await page.getByRole('button', { name: 'Discard changes' }).click();
  await expect(name).toHaveValue(original);
  await expect(footer).toContainText(original);
  await expect(footer).not.toContainText('Preview only');
  expect(guard.problems()).toEqual([]);
});

test('O3E-19 executive report keeps its filters through reload and opens underlying records', async ({ page, guard }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/analytics');
  const region = page.getByRole('region', { name: 'Report filters' });
  await region.getByRole('button', { name: 'Filters', exact: true }).click();
  await region.getByRole('combobox', { name: 'Owner' }).click();
  await page.getByRole('option', { name: 'Developer Test' }).click();
  await expect(page).toHaveURL(/owner=/);
  await page.reload();
  await expect(region.getByRole('combobox', { name: 'Owner' })).toContainText('Developer Test');
  await region.getByRole('button', { name: 'Clear filters' }).click();
  await expect(page).toHaveURL(/\/analytics$/);
  await page.getByRole('button', { name: 'View records for Won revenue' }).click();
  await expect(page.getByRole('dialog').getByRole('link', { name: 'Export these records' })).toBeVisible();
  expect(await horizontalOverflow(page)).toEqual([]);
  expect(guard.problems()).toEqual([]);
});

test('O3E-20 a phone workflow links to its own run history and restores the list on Back', async ({ page, guard }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/automations');
  const search = page.getByRole('textbox', { name: /^Search/ });
  await search.fill('Webinar');
  const run = page.getByRole('link', { name: /^Run history for Webinar/ }).first();
  const target = await run.getAttribute('href');
  expect(target).toMatch(/^\/automations\/runs\?flow=[0-9a-f-]{36}$/);
  await expect(page.getByRole('list', { name: 'Workflows and journeys' })).toContainText('In progress');
  await run.click();
  await expect(page).toHaveURL(target!);
  await page.goBack();
  await expect(search).toHaveValue('Webinar');
  await page.getByRole('button', { name: 'Clear filters' }).click();
  await expect(search).toHaveValue('');
  expect(await horizontalOverflow(page)).toEqual([]);
  expect(guard.problems()).toEqual([]);
});

test('O3A-15 tasks due opens the same scoped set and the unread URL opens filtered threads', async ({ page, guard }) => {
  await page.goto('/my-work');
  const work = await json<MyWork>(await page.request.get('/api/console/crm/my-work'));
  const due = page.waitForResponse(response => response.url().includes('/api/console/sales/tasks?view=due'));
  await page.getByRole('link', { name: /^Tasks due/ }).click();
  const payload = await (await due).json();
  expect(payload.counts.due).toBe(work.kpis.tasksOverdue + work.kpis.tasksToday);
  expect(payload.items.every((task: CrmTask) => task.assigneeId === work.user.id)).toBe(true);
  await expect(page.getByText('Your overdue tasks and everything else due today.')).toBeVisible();
  await page.reload();
  await expect(page.getByText('Your overdue tasks and everything else due today.')).toBeVisible();
  const threads = page.waitForResponse(response => response.url().includes('/api/console/sales/inbox/threads?unread=true'));
  await page.goto('/sales/inbox?unread=true');
  expect((await threads).ok()).toBe(true);
  expect(guard.problems()).toEqual([]);
});

test('O3E-21 overflow tables in Sales reports can be scrolled by keyboard on a phone', async ({ page, guard }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/analytics/sales');
  await settle(page);
  const region = page.getByRole('region', { name: /^Scroll table by/ }).first();
  await expect(region).toBeVisible();
  await region.focus();
  await expect(region).toBeFocused();
  await page.keyboard.press('ArrowRight');
  await expect.poll(() => region.evaluate(element => element.scrollLeft)).toBeGreaterThan(0);
  expect(await horizontalOverflow(page)).toEqual([]);
  expect(guard.problems()).toEqual([]);
});
