import { TextReader, Uint8ArrayWriter, ZipWriter } from '@zip.js/zip.js';
import { expect, horizontalOverflow, isPreviewRun, json, settle, test, unique } from './fixtures';

test.skip(!isPreviewRun, 'Preview harness only: npm run build && npm run test:e2e:preview');

test('O3B-12 My work quick add saves a contact, company and deal without leaving the page at 390 px', async ({ page, guard }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/my-work');
  await settle(page);
  const id = unique();
  const contact = 'qa-' + id + '@example.test';
  const company = 'O3B Company ' + id;
  const deal = 'O3B Opportunity ' + id;
  const quickAdd = page.getByRole('button', { name: 'Quick add', exact: true });
  await quickAdd.press('Enter');
  const chooser = page.getByRole('dialog', { name: 'Quick add' });
  await expect(chooser).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(chooser).toBeHidden();
  for (const [action, label, value, button] of [
    ['Add contact', 'Email address', contact, 'Add contact'],
    ['Add company', 'Company name', company, 'Add company'],
    ['New deal', 'Deal name', deal, 'Create deal'],
  ]) {
    await quickAdd.press('Enter');
    await chooser.getByRole('button', { name: action, exact: true }).press('Enter');
    const drawer = page.getByRole('dialog', { name: action, exact: true });
    await drawer.getByLabel(label).fill(value);
    expect(await horizontalOverflow(page)).toEqual([]);
    await drawer.getByRole('button', { name: button, exact: true }).click();
    await expect(drawer).toBeHidden();
    await expect(page).toHaveURL(/\/my-work$/);
  }
  await page.reload();
  for (const [path, field, value] of [['crm/contacts', 'email', contact], ['crm/companies', 'name', company], ['sales/deals', 'name', deal]]) {
    const result = await json<{ items: Record<string, unknown>[] }>(await page.request.get('/api/console/' + path + '?q=' + encodeURIComponent(value)));
    expect(result.items.filter(record => record[field] === value)).toHaveLength(1);
  }
  expect(guard.problems()).toEqual([]);
});

// A compact Open XML workbook with a non-default worksheet filename, shared and inline strings and a sparse row.
async function workbook(email: string, formula = false) {
  const writer = new ZipWriter(new Uint8ArrayWriter(), { useWebWorkers: false });
  const ns = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
  const rel = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
  const pkg = 'http://schemas.openxmlformats.org/package/2006/relationships';
  const add = (path: string, content: string) => writer.add(path, new TextReader(content));
  const type = 'application/vnd.openxmlformats-officedocument.spreadsheetml.';
  await add('[Content_Types].xml', `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
    <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
    <Override PartName="/xl/workbook.xml" ContentType="${type}sheet.main+xml"/>
    <Override PartName="/xl/worksheets/sheet3.xml" ContentType="${type}worksheet+xml"/>
    <Override PartName="/xl/sharedStrings.xml" ContentType="${type}sharedStrings+xml"/></Types>`);
  await add('_rels/.rels', `<Relationships xmlns="${pkg}"><Relationship Id="rId1" Target="xl/workbook.xml" Type="${rel}/officeDocument"/></Relationships>`);
  await add('xl/workbook.xml', `<workbook xmlns="${ns}" xmlns:r="${rel}"><sheets><sheet name="Contacts" sheetId="3" r:id="rId3"/></sheets></workbook>`);
  await add('xl/_rels/workbook.xml.rels', `<Relationships xmlns="${pkg}">
    <Relationship Id="rId3" Type="${rel}/worksheet" Target="worksheets/sheet3.xml"/>
    <Relationship Id="rId4" Type="${rel}/sharedStrings" Target="sharedStrings.xml"/></Relationships>`);
  await add('xl/sharedStrings.xml', `<sst xmlns="${ns}"><si><t>Email</t></si><si><t>Company</t></si><si><t>First name</t></si></sst>`);
  await add('xl/worksheets/sheet3.xml', `<worksheet xmlns="${ns}"><sheetData>
    <row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c><c r="C1" t="s"><v>2</v></c></row>
    <row r="2"><c r="A2" t="inlineStr"><is><t>${email}</t></is></c>
      <c r="C2" t="inlineStr"><is><t>Ada, QA</t></is></c></row>
    <row r="3"><c r="A3" t="inlineStr"><is><t>${email.toUpperCase()}</t></is></c>${formula ? '<c r="B3"><f>1+1</f><v>2</v></c>' : ''}</row>
  </sheetData></worksheet>`);
  return { name: 'people.xlsx', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', buffer: Buffer.from(await writer.close()) };
}

test('O3B-13 XLSX rejects formula cells, previews mapped values, skips duplicates and persists one contact', async ({ page, guard }) => {
  const email = 'book-' + unique() + '@example.test';
  const lookup = async () => json<{ items: { firstName: string; email: string; company: string }[] }>(await page.request.get('/api/console/crm/contacts?q=' + encodeURIComponent(email)));
  await page.goto('/crm');
  await page.getByRole('button', { name: 'Import CSV or XLSX', exact: true }).click();
  const form = page.getByRole('dialog');
  const file = form.getByLabel('CSV or XLSX file');
  await file.setInputFiles(await workbook(email, true));
  await form.getByRole('button', { name: 'Continue', exact: true }).click();
  await expect(form.getByText(/contains formulas/)).toBeVisible();
  await file.setInputFiles(await workbook(email));
  await form.getByRole('button', { name: 'Continue', exact: true }).click();
  await expect(form.getByText('Ada, QA')).toBeVisible();
  await form.getByRole('button', { name: 'Dry run', exact: true }).click();
  await expect(form.getByText(/Would create 1 .*skipped 1 .*errors 0/)).toBeVisible();
  expect((await lookup()).items).toHaveLength(0);
  await form.getByRole('button', { name: 'Import contacts', exact: true }).click();
  await expect(form.getByText(/Created 1 .*skipped 1 .*errors 0/)).toBeVisible();
  await expect(form.getByRole('button', { name: 'Import contacts', exact: true })).toBeDisabled();
  await form.getByRole('button', { name: 'Close', exact: true }).filter({ hasText: 'Close' }).click();
  await page.reload();
  await expect(page.getByText(email, { exact: true })).toBeVisible();
  expect((await lookup()).items).toMatchObject([{ email, firstName: 'Ada, QA', company: '' }]);
  expect(guard.problems()).toEqual([]);
});

test('A13 phone import history requires confirmation and keeps a later edit after reload', async ({ page, guard }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const email = 'restore-' + unique() + '@example.test';
  const fileName = 'undo-' + unique() + '.csv';
  const read = async () => (await json<{ items: { firstName: string; company: string; email: string }[] }>(
    await page.request.get('/api/console/crm/contacts?q=' + encodeURIComponent(email)),
  )).items.find(item => item.email === email);
  const upload = async (name: string, first: string, company: string) => {
    const headers = { origin: new URL(page.url()).origin };
    const response = await json<{ run: { id: string }; preview: { mapping: Record<string, string> } }>(
      await page.request.post('/api/console/crm/imports', { headers, data: { fileName: name, csv: 'email,first_name,company\n' + email + ',' + first + ',' + company } }),
    );
    const result = await page.request.post('/api/console/crm/imports/' + response.run.id + '/start',
      { headers, data: { dryRun: false, updateExisting: true, mapping: response.preview.mapping } });
    expect(result.ok()).toBe(true);
  };
  await page.goto('/crm');
  await upload('before.csv', 'Before', 'Original');
  await upload(fileName, 'Imported', 'Interim');
  await upload('after.csv', '', 'Later');
  await page.reload();
  await page.getByRole('button', { name: 'Import CSV or XLSX', exact: true }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Import history' }).press('Enter');
  const history = page.getByRole('dialog', { name: 'Contact import history' });
  await history.locator('.ov-actions').filter({ hasText: fileName }).getByRole('button', { name: 'Review' }).click();
  const review = page.getByRole('dialog', { name: 'Review contact import' });
  const undo = review.getByRole('button', { name: 'Undo eligible changes' });
  await expect(undo).toBeDisabled();
  await review.getByRole('checkbox', { name: /cannot be redone/ }).press('Space');
  await undo.press('Enter');
  await expect(review.getByText('Review finished')).toBeVisible();
  await expect(review.getByRole('button', { name: 'Download rows to check' })).toBeVisible();
  expect(await horizontalOverflow(page)).toEqual([]);
  await review.getByRole('button', { name: 'Done' }).click();
  await page.reload();
  expect(await read()).toMatchObject({ firstName: 'Before', company: 'Later' });
  expect(guard.problems()).toEqual([]);
});
