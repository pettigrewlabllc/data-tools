import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

/** Fails the test if the page asks anything of another origin. With the model off, nothing should leave. */
function guardNetwork(page: Page) {
  const off: string[] = [];
  page.on('request', (r) => { const u = new URL(r.url()); if (!['localhost', '127.0.0.1'].includes(u.hostname) && u.protocol.startsWith('http')) off.push(r.url()); });
  return off;
}

test('sample flow: a question, an answer, a passing transform, downloads', async ({ page }) => {
  const off = guardNetwork(page);
  await page.goto('/');
  await page.getByRole('button', { name: 'Try the vendor orders' }).click();
  await expect(page.locator('.overview-head')).toHaveText('8 of 9 fields mapped on their own.');
  await page.getByRole('button', { name: 'Approve the 8 mapped fields' }).click();
  await page.getByRole('radio', { name: /^sale_price/ }).check();
  await page.locator('li', { hasText: 'Which one is price?' }).getByRole('button', { name: 'Approve', exact: true }).click();
  await expect(page.getByText('24 of 24 mapped records pass the target schema.')).toBeVisible();
  const [yml] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'fieldmap.yml' }).click()]);
  expect(yml.suggestedFilename()).toBe('fieldmap.yml');
  const [js] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'transform.jsonata' }).click()]);
  expect(js.suggestedFilename()).toBe('transform.jsonata');
  expect(off).toEqual([]);
});

test('a bad file is named with the reason, and the good one still loads', async ({ page }) => {
  await page.goto('/');
  await page.locator('input[type=file]').setInputFiles([
    { name: 'good.json', mimeType: 'application/json', buffer: Buffer.from('[{"a":1},{"a":2},{"a":3}]') },
    { name: 'broken.json', mimeType: 'application/json', buffer: Buffer.from('{"a": ') },
  ]);
  await expect(page.getByText('3 records from 1 file.')).toBeVisible();
  await expect(page.locator('.errors')).toContainText('broken.json');
});

test('keyboard only: load a sample, answer a question, approve', async ({ page, browserName }) => {
  test.skip(browserName === 'webkit', 'Safari skips buttons on Tab unless the user turns that on');
  await page.goto('/');
  await page.getByRole('button', { name: 'Try the vendor orders' }).focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('.overview-head')).toBeVisible();
  await page.getByRole('radio', { name: /^list_price/ }).focus();
  await page.keyboard.press('Space');
  await expect(page.getByRole('radio', { name: /^list_price/ })).toBeChecked();
  await page.locator('li', { hasText: 'Which one is price?' }).getByRole('button', { name: 'Approve', exact: true }).focus();
  await page.keyboard.press('Enter');
  await expect(page.getByText(/mapped records pass the target schema/)).toBeVisible();
});

for (const scheme of ['light', 'dark'] as const) {
  for (const width of [1280, 390]) {
    test(`axe: no violations, ${scheme}, ${width}px`, async ({ page, browserName }) => {
      test.skip(browserName !== 'chromium', 'one engine is enough for the axe scan');
      await page.emulateMedia({ colorScheme: scheme });
      await page.setViewportSize({ width, height: 900 });
      await page.goto('/');
      await page.getByRole('button', { name: 'Try the vendor orders' }).click();
      await expect(page.locator('.overview-head')).toBeVisible();
      const r = await new AxeBuilder({ page }).analyze();
      expect(r.violations.map((v) => `${v.id}: ${v.nodes.length}`)).toEqual([]);
      const wide = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
      expect(wide).toBe(false);
      await page.screenshot({ path: `test-results/shots/${scheme}-${width}.png`, fullPage: false });
    });
  }
}

test('review flow: show only what needs you, answer it, and the list empties', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Try the vendor orders' }).click();
  await page.getByRole('button', { name: 'Approve the 8 mapped fields' }).click();
  await page.getByRole('button', { name: 'Show only the 1 left for you' }).click();
  await expect(page.locator('.fields > li')).toHaveCount(1);
  await expect(page.locator('.fields > li')).toContainText('Your call: two close matches');
  await page.getByRole('radio', { name: /^sale_price/ }).check();
  await page.locator('.fields > li').getByRole('button', { name: 'Approve', exact: true }).click();
  await expect(page.getByText("That's all of them.")).toBeVisible();
  await expect(page.getByText('24 of 24 mapped records pass the target schema.')).toBeVisible();
});

test('a TypeScript type works as the target, and one record gets best guesses', async ({ page }) => {
  await page.goto('/');
  await page.locator('#paste').fill('{"id": 7, "state": "open", "user": {"login": "ada"}, "title": "Crash on save"}');
  await page.getByRole('button', { name: 'Use the pasted text' }).click();
  await page.getByRole('radio', { name: 'A TypeScript type' }).check();
  await page.locator('#target').fill("interface Issue {\n  id: number;\n  title: string;\n  state: 'open' | 'closed';\n}");
  await page.getByRole('button', { name: 'Recommend a mapping' }).click();
  await expect(page.locator('.overview-head')).toHaveText('0 of 3 fields mapped on their own.');
  await expect(page.getByRole('button', { name: 'Use the best guess' })).toHaveCount(3);
  await page.getByRole('button', { name: 'Use the best guess' }).first().click();
  await expect(page.getByRole('button', { name: 'Use the best guess' })).toHaveCount(2);
});
