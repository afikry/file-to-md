/** Focus is never dropped, and the whole app works from the keyboard. */
import type { Locator, Page } from '@playwright/test';
import { fixture } from './app';
import { expect, test } from './test';

async function tabTo(page: Page, target: Locator) {
  for (let presses = 0; presses < 60; presses++) {
    if (await target.evaluate((el) => el === document.activeElement)) return;
    await page.keyboard.press('Tab');
  }
  throw new Error(`Tab never reached ${target.toString()}`);
}

test('adding the first file moves focus to its row', async ({ app, page }) => {
  await app.open();
  await tabTo(page, app.button('Choose files'));
  const chooser = page.waitForEvent('filechooser');
  await page.keyboard.press('Enter');
  await (await chooser).setFiles(fixture('stock.csv'));
  await expect(app.row('stock.csv').locator('.queue-select')).toBeFocused();
});

test('keyboard only: add, select, tabs, edit, download, remove, dialogs, settings', async ({
  app,
  page,
}) => {
  const press = (key: string) => page.keyboard.press(key);
  const rowButton = (name: string) => app.row(name).locator('.queue-select');
  await app.open();

  await tabTo(page, app.button('Choose files'));
  const chooser = page.waitForEvent('filechooser');
  await press('Enter');
  await (await chooser).setFiles([fixture('handbook.docx'), fixture('stock.csv')]);
  await app.expectDone('stock.csv');
  await expect(rowButton('handbook.docx')).toBeFocused();

  await tabTo(page, rowButton('stock.csv'));
  await press('Enter');
  await expect(rowButton('stock.csv')).toHaveAttribute('aria-current', 'true');

  await tabTo(page, app.tab('Preview'));
  await press('ArrowRight');
  await expect(app.tab('Markdown')).toBeFocused();
  await tabTo(page, app.source);
  await press('Control+End');
  await page.keyboard.type('typed by keyboard');
  await expect(app.source).toHaveValue(/typed by keyboard/);

  await press('Shift+Tab');
  for (let i = 0; i < 20; i++) {
    if (await app.button('Download .md').evaluate((el) => el === document.activeElement)) break;
    await press('Shift+Tab');
  }
  const saved = await app.download(() => press('Enter'));
  expect(saved.text).toContain('typed by keyboard');
  await expect(app.button('Download .md')).toBeFocused();

  const remove = app.button('Remove stock.csv');
  for (let i = 0; i < 20; i++) {
    if (await remove.evaluate((el) => el === document.activeElement)) break;
    await press('Shift+Tab');
  }
  await press('Enter');
  const dialog = page.getByRole('dialog', { name: 'Remove this file?' });
  await expect(dialog.getByRole('button', { name: 'Cancel' })).toBeFocused();
  await press('Escape');
  await expect(remove).toBeFocused();
  await press('Enter');
  await press('Tab');
  await expect(dialog.getByRole('button', { name: 'Remove' })).toBeFocused();
  await press('Enter');
  await expect(rowButton('handbook.docx')).toBeFocused();

  const settings = app.button('Settings');
  for (let i = 0; i < 20; i++) {
    if (await settings.evaluate((el) => el === document.activeElement)) break;
    await press('Shift+Tab');
  }
  await press('Enter');
  await expect(settings).toHaveAttribute('aria-expanded', 'true');
  await tabTo(page, page.getByRole('radio', { name: /Separate files/ }));
  await press('ArrowRight');
  await expect(page.getByRole('radio', { name: /Inside the \.md/ })).toBeChecked();
  const markers = page.getByRole('switch', { name: /PDF page markers/ });
  await tabTo(page, markers);
  await press('Space');
  await expect(markers).toBeChecked();

  await tabTo(page, app.button('Supported formats'));
  await press('Enter');
  await expect(app.button('Close')).toBeFocused();
  await press('Enter');
  await expect(app.button('Supported formats')).toBeFocused();
});

test('text follows the browser text size, at 320px too', async ({ app, page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Page.enable');
  await cdp.send('Page.setFontSizes', { fontSizes: { standard: 32 } });
  await app.open();
  await app.add('report.pdf');
  await app.expectDone('report.pdf');
  expect(await page.evaluate(() => getComputedStyle(document.body).fontSize)).toBe('30px');

  const sideways = () =>
    page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect.soft(await sideways(), 'results').toBeLessThanOrEqual(0);
  await app.button('Settings').click();
  expect.soft(await sideways(), 'settings').toBeLessThanOrEqual(0);
  await app.button('Supported formats').click();
  expect.soft(await sideways(), 'formats').toBeLessThanOrEqual(0);
  await page.screenshot({ path: 'test-results/large-text-dialog.png' });
  await page.keyboard.press('Escape');
  await page.screenshot({ path: 'test-results/large-text.png', fullPage: true });
});

test('the output never runs under the footer', async ({ app, page }) => {
  await app.open();
  await app.add('stock.csv');
  await app.expectDone('stock.csv');
  await app.button('Settings').click();
  const output = await page.locator('.output').boundingBox();
  const footer = await page.locator('footer').boundingBox();
  expect(output!.y + output!.height).toBeLessThanOrEqual(footer!.y);
});

test('a wide table in the preview scrolls with the arrow keys', async ({ app, page }) => {
  await app.open();
  const cells = (prefix: string) => Array.from({ length: 30 }, (_, i) => `${prefix}_${i}`).join(',');
  await page.getByTestId('file-input').setInputFiles({
    name: 'wide.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from(`${cells('column')}\n${cells('value')}\n`),
  });
  await app.expectDone('wide.csv');
  const table = app.preview.locator('table');
  await tabTo(page, table);
  await page.keyboard.press('ArrowRight');
  await expect.poll(() => table.evaluate((t) => t.scrollLeft)).toBeGreaterThan(0);
});

test.describe('update banner', () => {
  test.use({ serviceWorkers: 'allow', viewport: { width: 320, height: 640 } });

  test('never covers a focused control', async ({ app, page }) => {
    await app.open();
    const banner = page.locator('.banner');
    await expect(banner).toBeVisible();
    for (let i = 0; i < 25; i++) {
      await page.keyboard.press('Tab');
      const covered = await page.evaluate(() => {
        const el = document.activeElement!;
        if (el === document.body || el.closest('.banner, .skip')) return false;
        const a = el.getBoundingClientRect();
        const b = document.querySelector('.banner')!.getBoundingClientRect();
        return a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
      });
      expect(covered, `tab ${i}`).toBe(false);
    }
  });
});
