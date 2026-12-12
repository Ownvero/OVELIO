import { expect, horizontalOverflow, isPreviewRun, json, test, unique } from './fixtures';

test.skip(!isPreviewRun, 'Developer preview only');

test('O3D-27 a phone can page through a saved view, reset its page on search, and skip list previews', async ({ page, baseURL, guard }) => {
  const headers = { origin: baseURL! };
  const prefix = 'Library ' + unique();
  const ids: string[] = [];
  const previews: string[] = [];
  page.on('request', request => {
    if (/\/api\/console\/sites\/pages\/[^/]+\/preview$/.test(request.url())) previews.push(request.url());
  });
  try {
    for (let i = 1; i <= 13; i++) {
      const item = await json<{ id: string }>(await page.request.post('/api/console/sites/pages', {
        headers, data: { name: prefix + ' ' + String(i).padStart(2, '0'), templateKey: 'blank' },
      }));
      ids.push(item.id);
    }
    await page.setViewportSize({ width: 390, height: 844 });
    const query = new URLSearchParams({ q: prefix, sort: 'name', view: 'list', status: 'draft' });
    await page.goto('/sites?' + query);
    const rows = page.getByRole('article').filter({ hasText: prefix });
    const tools = page.getByRole('search', { name: 'Filter pages' });
    await expect(rows).toHaveCount(12);
    await expect(tools).toContainText('1–12 of 13 pages');
    await expect(rows.first()).toHaveAccessibleName(prefix + ' 01');
    const navigation = page.getByRole('navigation', { name: 'Landing page results' });
    await navigation.getByRole('button', { name: /next page/i }).click();
    await expect(rows).toHaveCount(1);
    await expect(tools).toContainText('13 of 13 pages');
    await expect(page).toHaveURL(/[?&]page=2/);
    await page.reload();
    await expect(rows.first()).toHaveAccessibleName(prefix + ' 13');
    await expect(rows.first()).toBeInViewport();
    expect(await horizontalOverflow(page)).toEqual([]);
    expect(previews).toEqual([]);
    await tools.getByRole('textbox', { name: 'Search pages' }).fill(prefix + ' 01');
    await expect(rows.first()).toHaveAccessibleName(prefix + ' 01');
    expect(new URL(page.url()).searchParams.has('page')).toBe(false);
    await tools.getByRole('button', { name: 'Grid view' }).click();
    await expect(rows.locator('iframe')).toHaveCount(1);
    expect(previews).toHaveLength(1);
    expect(guard.problems()).toEqual([]);
  } finally {
    for (const id of ids) await page.request.delete('/api/console/sites/pages/' + id, { headers });
  }
});
