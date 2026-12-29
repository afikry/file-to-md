import type { Page } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { fixture } from './app';
import { expect, test } from './test';

/** Holds back one lazy chunk, so a conversion stays "working" until released. */
async function hold(page: Page, pattern: RegExp) {
  let release = () => {};
  const gate = new Promise<void>((resolve) => (release = resolve));
  let requested = () => {};
  const started = new Promise<void>((resolve) => (requested = resolve));
  await page.route(pattern, async (route) => {
    requested();
    await gate;
    await route.continue();
  });
  return { started, release };
}

const PDF_LIBRARY = /\/assets\/pdf-(?!.*worker)[^/]*\.js$/;

test.beforeEach(async ({ app }) => {
  await app.open();
});

test('Stop halts the queue, and files added afterwards still convert', async ({ app, page }) => {
  const chunk = await hold(page, PDF_LIBRARY);
  await app.add('report.pdf', 'stock.csv');
  await chunk.started;
  await app.expectStatus('stock.csv', 'Waiting');
  await expect(app.button('Clear all')).toBeDisabled();
  await expect(app.button('Remove report.pdf')).toHaveAttribute('aria-disabled', 'true');

  await app.button('Stop').click();
  await app.expectStatus('stock.csv', 'Stopped');
  await expect(app.row('report.pdf').locator('.status')).toContainText('Stopping');
  await app.add('settings.json');
  chunk.release();
  await app.expectStatus('report.pdf', 'Stopped');
  await app.expectDone('settings.json');

  await app.select('report.pdf');
  await expect(page.getByText('Conversion stopped.')).toBeVisible();
  await app.button('Try again').click();
  await app.expectDone('report.pdf');
  await expect(app.preview.getByRole('heading', { name: 'Annual Review 2025' })).toBeVisible();
});

test('Try again recovers once a failed library download works', async ({ app, page }) => {
  await page.route(PDF_LIBRARY, (route) => route.abort(), { times: 1 });
  await app.add('two-column.pdf');
  await app.expectStatus('two-column.pdf', 'Failed');
  await app.button('Try again').click();
  await app.expectDone('two-column.pdf');
});

test('removes files, asking first when there are edits', async ({ app, page }) => {
  await app.add('stock.csv', 'settings.json');
  await app.expectDone('settings.json');
  await app.button('Remove settings.json').click();
  await expect(app.row('settings.json')).toHaveCount(0);
  await expect(app.row('stock.csv').locator('.queue-select')).toBeFocused();

  await app.tab('Markdown').click();
  await app.source.fill('changed');
  await app.button('Remove stock.csv').click();
  const dialog = page.getByRole('dialog', { name: 'Remove this file?' });
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await expect(app.source).toHaveValue('changed');
  await app.button('Remove stock.csv').click();
  await dialog.getByRole('button', { name: 'Remove' }).click();
  await expect(page.locator('.queue-item')).toHaveCount(0);
  await expect(app.button('Add files').or(app.button('Choose files'))).toBeFocused();
});

test('Convert again asks before replacing edits', async ({ app, page }) => {
  await app.add('stock.csv');
  await app.expectDone('stock.csv');
  await app.tab('Markdown').click();
  await app.source.fill('changed');
  await app.button('Convert again').click();
  await page.getByRole('dialog').getByRole('button', { name: 'Convert again' }).click();
  await app.expectDone('stock.csv');
  await expect(app.source).toHaveValue(/\| 007 \|/);
});

test('Clear all asks, then empties the list', async ({ app, page }) => {
  await app.add('stock.csv', 'settings.json');
  await app.expectDone('settings.json');
  await app.button('Clear all').click();
  const dialog = page.getByRole('dialog', { name: 'Clear all files?' });
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await expect(page.locator('.queue-item')).toHaveCount(2);
  await app.button('Clear all').click();
  await dialog.getByRole('button', { name: 'Clear all' }).click();
  await expect(page.locator('.queue-item')).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'Drop files to convert' })).toBeVisible();
});

test('settings and theme survive a reload and apply to the next conversion', async ({ app, page }) => {
  await page.getByRole('radio', { name: /Leave out/ }).check();
  await page.getByRole('switch', { name: /Compress pictures/ }).uncheck();
  await page.getByRole('switch', { name: /Capture drawn charts/ }).uncheck();
  await page.getByRole('switch', { name: /PDF page markers/ }).check();
  await page.getByRole('combobox', { name: 'Theme' }).selectOption('dark');
  await page.reload();

  await expect(page.getByRole('radio', { name: /Leave out/ })).toBeChecked();
  await expect(page.getByRole('switch', { name: /Compress pictures/ })).not.toBeChecked();
  await expect(page.getByRole('switch', { name: /Capture drawn charts/ })).not.toBeChecked();
  await expect(page.getByRole('switch', { name: /PDF page markers/ })).toBeChecked();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');

  await app.add('report.pdf', 'orchard-map.png');
  await app.expectDone('orchard-map.png');
  await app.select('report.pdf');
  const markdown = await app.markdown();
  expect(markdown).toContain('<!-- Page 2 -->');
  expect(markdown).not.toContain('report-02');
  await app.select('orchard-map.png');
  await expect(app.source).toHaveValue(/orchard-map-01\.png/);
});

/** Synthetic events carrying real File objects; the OS clipboard cannot hold files. */
async function send(page: Page, kind: 'paste' | 'drop', name: string, as = name, type = '') {
  const data = (await readFile(fixture(name))).toString('base64');
  await page.evaluate(
    ({ kind, as, type, data }) => {
      const bytes = Uint8Array.from(atob(data), (c) => c.charCodeAt(0));
      const transfer = new DataTransfer();
      transfer.items.add(new File([bytes], as, { type }));
      const init = { bubbles: true, cancelable: true };
      if (kind === 'paste') {
        document.body.dispatchEvent(new ClipboardEvent('paste', { ...init, clipboardData: transfer }));
        return;
      }
      for (const event of ['dragenter', 'dragover', 'drop']) {
        document.body.dispatchEvent(new DragEvent(event, { ...init, dataTransfer: transfer }));
      }
    },
    { kind, as, type, data },
  );
}

test('accepts pasted files and names pasted screenshots', async ({ app, page }) => {
  await send(page, 'paste', 'stock.csv');
  await app.expectDone('stock.csv');
  await send(page, 'paste', 'orchard-map.png', 'image.png', 'image/png');
  await expect(page.locator('.queue-name').nth(1)).toHaveText(/^pasted-\d+-1\.png$/);
  await expect(page.locator('.queue-item').nth(1).locator('.status')).toContainText('Done');
});

test('accepts files dropped on the page', async ({ app, page }) => {
  await send(page, 'drop', 'handbook.docx');
  await app.expectDone('handbook.docx');
  await expect(app.preview.getByRole('heading', { name: 'Cellar Handbook' })).toBeVisible();
  await expect(page.locator('.drop-overlay')).toHaveCount(0);
});
