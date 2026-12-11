import type { FlowDetail } from '../../../src/contracts/journeys';
import { expect, isPreviewRun, json, test, unique } from './fixtures';

test.skip(!isPreviewRun, 'Preview harness only');

test('the email reply exit rule survives draft save, reload and publication', async ({ page, baseURL, guard }) => {
  const headers = { origin: new URL(baseURL!).origin };
  const flow = await json<FlowDetail>(await page.request.post('/api/console/journeys/flows', { headers, data: {
    name: 'Reply exit ' + unique(),
    graph: { nodes: [
      { id: 'start', type: 'start', position: { x: 0, y: 0 }, config: {} },
      { id: 'tag', type: 'add_tag', position: { x: 0, y: 160 }, config: { tags: ['reply-test'] } },
    ], edges: [{ id: 'a', source: 'start', target: 'tag', sourceHandle: 'next' }] },
  } }));
  await page.goto('/automations/flows/' + flow.id);
  const start = page.locator('.react-flow__node[data-id="start"]');
  const rule = page.getByRole('switch', { name: 'Stop on email reply' });
  await start.click();
  await expect(rule).not.toBeChecked();
  await rule.click();
  await expect(rule).toBeChecked();
  const save = page.getByRole('button', { name: 'Save draft' });
  await save.click();
  await expect(page.getByText('Draft saved.', { exact: true }).first()).toBeVisible();
  await page.reload();
  await start.click();
  await expect(rule).toBeChecked();
  await page.getByRole('button', { name: 'Publish', exact: true }).click();
  await page.getByRole('navigation', { name: 'Workflow view' }).getByRole('button', { name: 'Versions (1)' }).click();
  await page.getByRole('button', { name: 'View', exact: true }).click();
  await expect(page.getByRole('dialog').getByText('Stop on email reply')).toBeVisible();
  expect(guard.problems()).toEqual([]);
  await json(await page.request.post('/api/console/journeys/flows/' + flow.id + '/archive', { headers }));
});
