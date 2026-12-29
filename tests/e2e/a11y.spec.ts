/** axe scans, narrow screens and a keyboard-only journey. */
import AxeBuilder from '@axe-core/playwright';
import type { Locator, Page } from '@playwright/test';
import { fixture } from './app';
import { expect, test } from './test';

async function scan(page: Page, state: string) {
  const { violations } = await new AxeBuilder({ page }).analyze();
  const found = violations.map((v) => `${v.id} (${v.impact}): ${v.nodes.map((n) => n.target).join(', ')}`);
  expect.soft(found, state).toEqual([]);
}

for (const scheme of ['light', 'dark'] as const) {
  test.describe(`axe, ${scheme}`, () => {
    test.use({ colorScheme: scheme, reducedMotion: 'reduce' });

    test('first visit and dialogs', async ({ app, page }) => {
      await app.open();
      await scan(page, 'sample preview');
      await app.button('Supported formats').click();
      await scan(page, 'formats dialog');
      await page.keyboard.press('Escape');
      await app.button('Clear all').click();
      await scan(page, 'confirm dialog');
      await page.getByRole('dialog').getByRole('button', { name: 'Clear all' }).click();
      await scan(page, 'empty');
    });

    test('results, errors and tabs', async ({ app, page }) => {
      await app.open();
      await app.add('scanned.pdf', 'corrupt.docx', 'stock.csv');
      await app.expectDone('stock.csv');
      await scan(page, 'result with notes');
      await app.tab('Markdown').click();
      await scan(page, 'markdown tab');
      await app.tab('Pictures').click();
      await scan(page, 'pictures tab');
      await app.button('Settings').click();
      await scan(page, 'settings open');
      await app.select('corrupt.docx');
      await scan(page, 'error');
    });
  });
}

async function noSidewaysScroll(page: Page, state: string) {
  const extra = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect.soft(extra, `horizontal overflow: ${state}`).toBeLessThanOrEqual(0);
}

test.describe('320px wide', () => {
  test.use({ viewport: { width: 320, height: 640 } });

  test('never scrolls the page sideways', async ({ app, page }) => {
    await app.open();
    await noSidewaysScroll(page, 'sample');
    await page.getByTestId('file-input').setInputFiles({
      name: `${'very-long-unbroken-file-name_'.repeat(5)}.txt`,
      mimeType: 'text/plain',
      buffer: Buffer.from('x'.repeat(400)),
    });
    await expect(page.locator('.status.done')).toHaveCount(1);
    await noSidewaysScroll(page, 'long name and unbroken text');
    await app.add('report.pdf', 'orders.xlsx', 'corrupt.docx', 'inventory_tool.py');
    await app.expectDone('inventory_tool.py');
    for (const name of ['report.pdf', 'orders.xlsx', 'inventory_tool.py', 'corrupt.docx']) {
      await app.select(name);
      await noSidewaysScroll(page, name);
    }
    await app.select('report.pdf');
    for (const tab of ['Markdown', 'Pictures'] as const) {
      await app.tab(tab).click();
      await noSidewaysScroll(page, `${tab} tab`);
    }
    await app.button('Settings').click();
    await noSidewaysScroll(page, 'settings');
    await app.button('Supported formats').click();
    await noSidewaysScroll(page, 'formats dialog');
    const overflow = await page.getByRole('dialog').evaluate((d) => d.getBoundingClientRect().right);
    expect(overflow).toBeLessThanOrEqual(320);
  });
});

async function tabTo(page: Page, target: Locator) {
  for (let presses = 0; presses < 40; presses++) {
    await page.keyboard.press('Tab');
    if (await target.evaluate((el) => el === document.activeElement)) return;
  }
  throw new Error(`Tab never reached ${target.toString()}`);
}

test('keyboard only: add a file, read it and download it', async ({ app, page }) => {
  await app.open();
  await tabTo(page, app.button('Choose files'));
  const chooser = page.waitForEvent('filechooser');
  await page.keyboard.press('Enter');
  await (await chooser).setFiles(fixture('handbook.docx'));
  await app.expectDone('handbook.docx');

  await tabTo(page, app.tab('Preview'));
  await page.keyboard.press('ArrowRight');
  await expect(app.tab('Markdown')).toBeFocused();
  await expect(app.source).toHaveValue(/# Cellar Handbook/);
  await tabTo(page, app.button('Download .zip'));
  const saved = await app.download(() => page.keyboard.press('Enter'));
  expect(saved.name).toBe('handbook-markdown.zip');
});
