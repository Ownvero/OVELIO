import { expect, horizontalOverflow, isPreviewRun, test } from './fixtures';
test.skip(!isPreviewRun, 'Preview harness only');

test('G08-31 switch operating modes, save a department and retain navigation after reload', async ({page,guard}) => {
  await page.goto('/my-work');
  const mode = page.getByRole('combobox', {name: 'Operating mode'});
  await mode.selectOption('enterprise');
  await expect(page.getByRole('heading',{name:'Enterprise governance'})).toBeVisible();
  const name = 'Customer success ' + Date.now();
  await page.getByLabel('Department name').fill(name);
  await page.getByRole('button',{name:'Add department'}).click();
  await expect(page.getByText(name,{exact:true}).first()).toBeVisible();
  await page.reload();
  await expect(mode).toHaveValue('enterprise');
  await expect(page.getByText(name,{exact:true}).first()).toBeVisible();
  await page.setViewportSize({width:390,height:844});
  expect(await horizontalOverflow(page)).toEqual([]);
  await page.setViewportSize({width:1440,height:900});
  await mode.selectOption('agency');
  await expect(page).toHaveURL(/\/agency$/);
  await mode.selectOption('business');
  await expect(page).toHaveURL(/\/my-work$/);
  expect(guard.problems()).toEqual([]);
});
