import { test, expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { readFileSync } from 'node:fs';
import Ajv2019 from 'ajv/dist/2019.js';
import { parse as parseYaml } from 'yaml';

const XLSX = readFileSync(new URL('../packages/core/test/data/laus_style.xlsx', import.meta.url));

/** Fail the test if the page ever talks to anything but itself. */
function noExternalRequests(page: Page) {
  const external: string[] = [];
  page.on('request', (r) => { const h = new URL(r.url()).hostname; if (h !== 'localhost' && h !== '127.0.0.1') external.push(r.url()); });
  return () => expect(external, 'requests that left the page').toEqual([]);
}
const settled = (page: Page, cards: number) =>
  page.waitForFunction((n) => document.querySelectorAll('.card:not(.example) .paper').length >= n && !document.querySelector('[aria-busy="true"]'), cards, { timeout: 60_000 });
const card = (page: Page, text: string) => page.locator('.card', { has: page.locator('.on', { hasText: text }) });

test('sample data: receipts, the Alaska pattern, fan-out fixed by a roll-up, and the export matches', async ({ page }) => {
  const check = noExternalRequests(page);
  await page.goto('/');
  await page.getByRole('button', { name: 'Try the sample data' }).click();
  await settled(page, 3);

  const ak = card(page, 'counties.csv.fips = unemployment_2024.csv.county_fips');
  await expect(ak.locator('.paper')).toContainText('208 of 216 counties.csv rows');
  await expect(ak.locator('.paper')).toContainText('All 8 unmatched rows have state = AK');
  await expect(ak.locator('.paper')).toContainText('Zero-padding to 5 took the match rate from 81.9% to 96.3%.');

  const daily = card(page, 'counties.csv.fips = store_visits_daily.csv.county_fips');
  await expect(daily.locator('.fanout')).toContainText('This join multiplies rows.');
  await daily.getByRole('button', { name: /^Roll store_visits_daily\.csv up/ }).click();
  await settled(page, 3);
  await expect(daily.locator('.fanout')).toHaveCount(0);
  await expect(daily.locator('.paper')).toContainText('Rolled up');

  await ak.getByRole('button', { name: 'Approve' }).click();
  await expect(ak).toContainText('Approved. It goes in your downloads.');
  const [dl] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: /^Download the joined data:/ }).click()]);
  const rows = readFileSync(await dl.path(), 'utf8').trim().split('\n');
  expect(rows.length - 1).toBe(216);
  await expect(page.locator('.code pre')).toContainText('assert len(');
  check();
});

test('an edit sends an approved join back for approval', async ({ page }) => {
  await page.goto('/?sample=1');
  await settled(page, 3);
  const ak = card(page, 'counties.csv.fips = unemployment_2024.csv.county_fips');
  await ak.getByRole('button', { name: 'Approve' }).click();
  await ak.locator('details.edit summary').click();
  await ak.getByRole('button', { name: /^Remove zero-pad/ }).click();
  await settled(page, 3);
  await expect(ak.getByRole('button', { name: 'Approve' })).toBeVisible();
  await expect(ak.locator('.paper')).toContainText('177 of 216');
});

test('Excel plus CSV: two-column key proposed, CSV copy offered with the scripts', async ({ page }) => {
  const check = noExternalRequests(page);
  await page.goto('/');
  await page.locator('input[type=file]').setInputFiles([
    { name: 'counties.csv', mimeType: 'text/csv', buffer: Buffer.from('state_fips,county_fips,name\n01,001,Autauga\n01,003,Baldwin\n06,001,Alameda\n06,037,Los Angeles\n48,201,Harris\n48,001,Anderson\n') },
    { name: 'laus_style.xlsx', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', buffer: XLSX },
  ]);
  await settled(page, 1);
  await expect(page.locator('.file', { hasText: 'laus_style.xlsx' })).toContainText('From sheet "Data", header on row 4');
  const c = page.locator('.card').first();
  await expect(c.locator('.on')).toContainText('and');
  await expect(c.locator('.paper')).toContainText('5 of 6 counties.csv rows');
  await c.getByRole('button', { name: 'Approve' }).click();
  await expect(page.getByRole('button', { name: 'Download laus_style.xlsx.csv' })).toBeVisible();
  check();
});

test('bad files fail with a reason and the rest still load', async ({ page }) => {
  await page.goto('/');
  await page.locator('input[type=file]').setInputFiles([
    { name: 'empty.csv', mimeType: 'text/csv', buffer: Buffer.from('') },
    { name: 'ragged.csv', mimeType: 'text/csv', buffer: Buffer.from('id,v\n1,2\n2\n3,4,5\n') },
    { name: 'short.csv', mimeType: 'text/csv', buffer: Buffer.from('id,v\n1,2\n2\n3,4\n') },
    { name: 'ok.csv', mimeType: 'text/csv', buffer: Buffer.from('id,w\n1,9\n2,8\n3,7\n') },
  ]);
  const errors = page.getByRole('alert').filter({ hasText: "didn't load" });
  // Four files load one after another; on a busy CI runner that takes longer than the default 5 seconds.
  await expect(errors).toContainText('empty.csv', { timeout: 30_000 });
  await expect(errors).toContainText('the file is empty');
  await expect(errors).toContainText('ragged.csv');
  await expect(errors).toContainText('but the header has 2');
  await expect(page.locator('.file', { hasText: 'short.csv' }).getByRole('note')).toContainText('Line 3 has 1 field', { timeout: 30_000 });
  await settled(page, 1);
});

test('keyboard only: the sample loads from Enter', async ({ page, browserName }) => {
  await page.goto('/');
  // Safari on a Mac skips buttons on Tab unless the user turns that on; Option+Tab is its keyboard path.
  await page.keyboard.press(browserName === 'webkit' ? 'Alt+Tab' : 'Tab');
  await expect(page.getByRole('button', { name: 'Try the sample data' })).toBeFocused();
  await page.keyboard.press('Enter');
  await settled(page, 3);
});

for (const scheme of ['light', 'dark'] as const) {
  test(`no serious accessibility problems, ${scheme}`, async ({ page }, info) => {
    await page.emulateMedia({ colorScheme: scheme });
    await page.goto('/?sample=1');
    await settled(page, 3);
    await page.locator('.card details.edit summary').first().click();
    const results = await new AxeBuilder({ page }).analyze();
    const bad = results.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical');
    expect(bad.map((v) => `${v.id}: ${v.help} (${v.nodes.length}) ${v.nodes[0]?.target}`)).toEqual([]);
    const wide = await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth ? [] :
      Array.from(document.querySelectorAll('body *')).filter((e) => (e as HTMLElement).scrollWidth > innerWidth || e.getBoundingClientRect().right > innerWidth + 0.5)
        .slice(-5).map((e) => `${e.tagName.toLowerCase()}.${e.className} sw=${(e as HTMLElement).scrollWidth} right=${Math.round(e.getBoundingClientRect().right)}`));
    expect(wide, 'no sideways scroll (these are the widest elements)').toEqual([]);
    await info.attach(`${scheme}`, { body: await page.screenshot({ fullPage: true }), contentType: 'image/png' });
  });
}

test('the empty page shows an example receipt, and it gives way to the real ones', async ({ page }) => {
  await page.goto('/');
  const example = page.locator('.card.example');
  await expect(example).toContainText('208 of 216 counties');
  await expect(page.getByRole('link', { name: 'The code is on GitHub' })).toHaveAttribute('href', 'https://github.com/pettigrewlabllc/data-tools');
  await page.getByRole('button', { name: 'Try the sample data' }).click();
  await settled(page, 3);
  await expect(example).toHaveCount(0);
});

test('you can join on columns the search did not propose', async ({ page }) => {
  await page.goto('/');
  const left = 'id,team\n1,Hawks\n2,Bulls\n3,Suns\n4,Heat\n';
  const right = 'code,nickname,wins\n10,Hawks,40\n20,Bulls,38\n30,Suns,51\n';
  await page.locator('input[type=file]').setInputFiles([
    { name: 'teams.csv', mimeType: 'text/csv', buffer: Buffer.from(left) },
    { name: 'records.csv', mimeType: 'text/csv', buffer: Buffer.from(right) },
  ]);
  const c = page.locator('.card.receipt').first();
  await expect(c).toBeVisible({ timeout: 60_000 });
  if (await c.locator('details.edit').count()) await c.locator('details.edit summary').click();
  await c.getByLabel('Key column in teams.csv').selectOption('team');
  await c.getByLabel('Key column in records.csv').selectOption('nickname');
  await c.getByRole('button', { name: 'Use these' }).click();
  await expect(c.locator('.paper')).toContainText('3 of 4 teams.csv rows');
  await expect(c.locator('.paper')).toContainText('For example: Heat');
});

test('a case cleanup that merges different keys is called out on the receipt', async ({ page }) => {
  await page.goto('/');
  const left = 'sku,price\nAB-100,5\nab-100,7\nCD-200,9\nEF-300,4\nGH-400,3\n';
  const right = 'sku,stock\nab-100,1\ncd-200,2\nef-300,3\ngh-400,4\n';
  await page.locator('input[type=file]').setInputFiles([
    { name: 'prices.csv', mimeType: 'text/csv', buffer: Buffer.from(left) },
    { name: 'stock.csv', mimeType: 'text/csv', buffer: Buffer.from(right) },
  ]);
  const c = page.locator('.card.receipt').first();
  await expect(c.locator('.paper')).toBeVisible({ timeout: 60_000 });
  await expect(c.locator('.collision')).toContainText('The cleanup turned 2 different prices.csv sku values into 1 key');
  await expect(c.locator('.collision')).toContainText('"AB-100" and "ab-100" both became "ab-100"');
});

test('values a cast cannot convert are counted on the receipt', async ({ page }) => {
  await page.goto('/');
  const left = 'zip,orders\n02134,5\n10001,7\nn/a,9\nunknown,4\n94105,3\n60601,2\n';
  const right = 'zip,stores\n2134,1\n10001,2\n94105,3\n60601,4\n';
  await page.locator('input[type=file]').setInputFiles([
    { name: 'orders.csv', mimeType: 'text/csv', buffer: Buffer.from(left) },
    { name: 'stores.csv', mimeType: 'text/csv', buffer: Buffer.from(right) },
  ]);
  const c = page.locator('.card.receipt').first();
  await expect(c.locator('.paper')).toBeVisible({ timeout: 60_000 });
  await c.locator('details.edit summary').click();
  for (const chip of await c.getByRole('button', { name: /^Remove / }).all()) await chip.click();
  await c.getByLabel(/^Add a cleanup step to orders/).selectOption({ label: 'read as a number' });
  await c.getByLabel(/^Add a cleanup step to stores/).selectOption({ label: 'read as a number' });
  await expect(c.locator('.collision')).toContainText('2 orders.csv zip values didn\'t convert to a whole number, like "n/a"');
  await expect(c.locator('.paper')).toContainText('4 of 6 orders.csv rows');
  await expect(c.locator('.samples')).toContainText("(didn't convert)");
  await expect(c.locator('.samples')).not.toContainText('lookup');
});

test('the score opens into its parts, and they add up to it', async ({ page }) => {
  await page.goto('/?sample=1');
  await settled(page, 3);
  const ak = card(page, 'counties.csv.fips = unemployment_2024.csv.county_fips');
  await ak.getByText('How 91 adds up').click();
  const parts = ak.locator('.score-parts');
  await expect(parts).toContainText('Keys found in the other file');
  await expect(parts).toContainText('One cleanup step needed');
  await expect(parts.locator('.minus .sp-n')).toHaveText(['−2']);
  const nums = (await parts.locator('.sp-n').allTextContents()).map((t) => Number(t.replace('−', '-')));
  expect(nums.reduce((a, b) => a + b, 0)).toBe(91);
  await expect(parts.locator('.sp-total')).toHaveText(/Total\s*91/);
});

test('contract.yml downloads beside mapping.yml, as ODCS 3.2.0 with the join as a relationship', async ({ page }) => {
  await page.goto('/?sample=1');
  await settled(page, 3);
  const ak = card(page, 'counties.csv.fips = unemployment_2024.csv.county_fips');
  await ak.getByRole('button', { name: 'Approve' }).click();
  const [dl] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Download contract.yml' }).click()]);
  expect(dl.suggestedFilename()).toBe('contract.yml');
  const text = readFileSync(await dl.path(), 'utf8');
  expect(text).toContain('apiVersion: v3.2.0');
  expect(text).toContain('type: foreignKey');
  expect(text).toContain('from: schema/counties/properties/fips');
  expect(text).toContain('mustBeGreaterOrEqualTo: 96.2');
  const schema = JSON.parse(readFileSync(new URL('../packages/core/src/odcs/odcs-3.2.0.schema.json', import.meta.url), 'utf8'));
  const validate = new Ajv2019({ strict: false, allErrors: true }).compile(schema);
  expect(validate(parseYaml(text)), JSON.stringify(validate.errors)).toBe(true);
  await page.getByRole('tab', { name: 'contract.yml' }).click();
  await expect(page.locator('.code pre')).toContainText('kind: DataContract');
});

test('each receipt opens with the story in one line, and float IDs join to integer IDs', async ({ page }) => {
  await page.goto('/?sample=1');
  await settled(page, 3);
  const ak = card(page, 'counties.csv.fips = unemployment_2024.csv.county_fips');
  await expect(ak.locator('.headline')).toHaveText('Without cleanup, 177 of 216 counties.csv rows match. After zero-padding to 5, 208 do. The other 8 are all Alaska rows (state = AK).');
  await expect(page.locator('.card.receipt').first()).toContainText('counties.csv.fips = unemployment_2024.csv.county_fips');
  await expect(ak.locator('.next-step')).toHaveText("After a left join, these 8 rows keep empty unemployment_2024.csv columns. If you don't need the Alaska rows, filter them out of counties.csv first.");

  await page.goto('/');
  const left = 'id,amount\n' + Array.from({ length: 60 }, (_, i) => `${5000 + i * 7}.0,${i}`).join('\n') + '\n';
  const right = 'cust_id,name\n' + Array.from({ length: 50 }, (_, i) => `${5000 + i * 7},n${i}`).join('\n') + '\n';
  await page.locator('input[type=file]').setInputFiles([
    { name: 'payments.csv', mimeType: 'text/csv', buffer: Buffer.from(left) },
    { name: 'customers.csv', mimeType: 'text/csv', buffer: Buffer.from(right) },
  ]);
  const c = page.locator('.card.receipt').first();
  await expect(c.locator('.headline')).toHaveText('Without cleanup, 0 of 60 payments.csv rows match. After reading as integer, 50 do.', { timeout: 60_000 });
  // The page moves to the receipts once they're drawn, so a phone user isn't left looking at the buttons.
  await expect(page.locator('#joins-h')).toBeFocused();
});
