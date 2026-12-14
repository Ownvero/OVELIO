import { expect, isPreviewRun, json, test, unique } from './fixtures';
import type { PageDesign } from '../../../src/contracts/sites';

test.skip(!isPreviewRun, 'Developer preview only');

test('O3D-18 drag a section into the page canvas and reopen the autosaved design', async ({ page, baseURL, guard }) => {
  const { id } = await json<{ id: string }>(await page.request.post('/api/console/sites/pages', {
    headers: { origin: baseURL! }, data: { name: `O3D drag ${unique()}`, templateKey: 'blank' },
  }));
  await page.goto(`/studio/page/${id}`);
  await page.getByRole('textbox', { name: 'Find a section', exact: true }).fill('Two columns');
  const block = page.getByRole('button', { name: 'Add Two columns', exact: true });
  await expect(block).toBeEnabled();
  const frame = page.locator('iframe.gjs-frame');
  await expect(frame).toBeVisible();
  const columns = frame.contentFrame().getByText('Column one', { exact: true });
  await expect(columns).toHaveCount(0);
  // Move through the actual iframe so the GrapesJS canvas receives dragenter, dragover and drop.
  const start = (await block.boundingBox())!;
  const target = (await frame.boundingBox())!;
  await page.mouse.move(start.x + start.width / 2, start.y + start.height / 2);
  await page.mouse.down();
  await page.mouse.move(target.x + target.width / 2, target.y + target.height / 2, { steps: 18 });
  await page.mouse.move(target.x + target.width / 2, target.y + target.height / 2 + 12, { steps: 4 });
  await page.mouse.up();
  await expect(columns).toBeVisible();
  await expect.poll(async () => (await json<PageDesign>(await page.request.get(`/api/console/sites/pages/${id}/design`))).html, { timeout: 20_000 }).toContain('Column two');
  await page.reload();
  await expect(columns).toBeVisible();
  await expect(frame.contentFrame().getByText('Column two', { exact: true })).toBeVisible();
  expect(guard.problems()).toEqual([]);
});

test('C02 insert into a selected grid column and move to the adjacent column using the Style controls', async ({ page, baseURL, guard }) => {
  const { id } = await json<{ id: string }>(await page.request.post('/api/console/sites/pages', {
    headers: { origin: baseURL! }, data: { name: `C02 nested ${unique()}`, templateKey: 'blank' },
  }));
  await page.goto(`/studio/page/${id}`);
  const find = page.getByRole('textbox', { name: 'Find a section', exact: true });
  await find.fill('Two columns');
  await page.getByRole('button', { name: 'Add Two columns', exact: true }).click();
  const frame = page.locator('iframe.gjs-frame').contentFrame();
  await frame.getByText('Column one', { exact: true }).click();
  await find.fill('Heading');
  await page.getByRole('button', { name: 'Add Heading', exact: true }).click();
  const columns = frame.locator('.ovp-grid-2 > div');
  const heading = (index: number) => columns.nth(index).getByText('Your heading', { exact: true });
  await expect(heading(0)).toBeVisible();
  await page.getByRole('button', { name: 'Move block to next column' }).click();
  await expect(heading(1)).toBeVisible();
  await expect(heading(0)).toHaveCount(0);
  await expect.poll(async () => (await json<PageDesign>(await page.request.get(`/api/console/sites/pages/${id}/design`))).html,
    { timeout: 20_000 }).toMatch(/Column two[\s\S]*Your heading/);
  await page.reload();
  await expect(heading(1)).toBeVisible();
  expect(guard.problems()).toEqual([]);
});
