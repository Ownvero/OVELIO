import type { Page } from '@playwright/test';
import { expect, horizontalOverflow, isPreviewRun, json, test, unique } from './fixtures';

test.skip(!isPreviewRun, 'Developer preview only');

async function choose(page: Page, field: RegExp, option: string) {
  const tools = page.getByRole('search', { name: /^Filter / });
  await tools.getByRole('combobox', { name: field }).or(tools.getByRole('button', { name: field })).first().click();
  await page.getByRole('option', { name: option, exact: true }).click();
}

test('O3D-22 page views keep their search, order and layout across reloads and handle empty filters', async ({ page, baseURL, guard }) => {
  const name = 'Page ' + unique();
  for (const suffix of ['A', 'Z']) {
    await json(await page.request.post('/api/console/sites/pages', {
      headers: { origin: baseURL! }, data: { name: name + ' ' + suffix, templateKey: 'blank' },
    }));
  }
  await page.goto('/sites');
  await page.getByRole('textbox', { name: 'Search pages' }).fill(name);
  await choose(page, /^Status/, 'Drafts');
  await choose(page, /^Sort by/, 'Name A–Z');
  await page.getByRole('button', { name: 'List view' }).click();
  await expect(page.getByRole('button', { name: 'Grid view' })).toBeVisible();
  const query = new URL(page.url()).searchParams;
  expect(Object.fromEntries(query)).toMatchObject({ q: name, status: 'draft', sort: 'name', view: 'list' });
  await page.reload();
  const pages = page.getByRole('article').filter({ hasText: name });
  await expect(pages).toHaveCount(2);
  await expect(pages.first()).toHaveAccessibleName(name + ' A');
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(pages.first().getByRole('button', { name: 'Stats' })).toBeVisible();
  expect(await horizontalOverflow(page)).toEqual([]);
  await choose(page, /^Status/, 'Unpublished edits');
  await expect(page.getByRole('heading', { name: 'No pages match your filters', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Clear filters' }).click();
  await expect(pages).toHaveCount(2);
  await page.getByRole('button', { name: 'Grid view' }).click();
  await expect(pages.first().getByRole('img', { name: /Preview of/ })).toBeVisible();
  expect(await horizontalOverflow(page)).toEqual([]);
  expect(guard.problems()).toEqual([]);
});

test('O3D-23 mobile form rows link to submissions and keep filtered results on Back', async ({ page, baseURL, guard }) => {
  const name = 'Feedback ' + unique();
  const form = await json<{ id: string }>(await page.request.post('/api/console/sites/forms', {
    headers: { origin: baseURL! }, data: { name, fields: [{ type: 'email', key: 'email', label: 'Email', required: true, mapsTo: 'email' }] },
  }));
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/sites/forms');
  await page.getByRole('textbox', { name: 'Search forms' }).fill(name);
  const row = page.getByRole('row').filter({ hasText: name });
  await expect(row.getByRole('link', { name: 'Open' })).toBeInViewport();
  const results = row.getByRole('link', { name: 'Submissions 0 for ' + name, exact: true });
  await expect(results).toBeInViewport();
  await results.click();
  await expect(page).toHaveURL(new RegExp('/sites/forms/' + form.id + '\\?tab=Submissions$'));
  await expect(page.getByRole('heading', { name: 'Submissions', exact: true })).toBeVisible();
  await page.goBack();
  await expect(page.getByRole('textbox', { name: 'Search forms' })).toHaveValue(name);
  await expect(row).toBeVisible();
  expect(await horizontalOverflow(page)).toEqual([]);
  expect(guard.problems()).toEqual([]);
});

test('O3D-24 mobile funnels retain labelled conversion data when filtered', async ({ page, baseURL, guard }) => {
  const name = 'Journey ' + unique();
  await json(await page.request.post('/api/console/sites/funnels', { headers: { origin: baseURL! }, data: { name } }));
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/sites/funnels');
  await page.getByRole('textbox', { name: 'Search funnels' }).fill(name);
  await choose(page, /^Status/, 'Drafts');
  const row = page.getByRole('row').filter({ hasText: name });
  await expect(row.getByText('Completion rate')).toBeInViewport();
  await expect(row.getByText('Updated')).toBeInViewport();
  expect(await horizontalOverflow(page)).toEqual([]);
  expect(guard.problems()).toEqual([]);
});
