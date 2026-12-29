import { unzip } from './app';
import { expect, test } from './test';

test.beforeEach(async ({ app }) => {
  await app.open();
});

test('downloads the .md and a .zip with its pictures', async ({ app }) => {
  await app.add('report.pdf');
  await app.expectDone('report.pdf');

  const md = await app.download(app.button('Download .md'));
  expect(md.name).toBe('report.md');
  expect(md.text).toContain('# Annual Review 2025');
  expect(md.text).toContain('](images/report-01.png)');

  const saved = await app.download(app.button('Download .zip'));
  expect(saved.name).toBe('report-markdown.zip');
  const zip = await unzip(saved);
  expect(zip.names).toEqual(['images/report-01.png', 'images/report-02.png', 'report.md']);
  expect(await zip.text('report.md')).toBe(md.text);
});

test('the picture setting changes preview, .md and .zip at once', async ({ app }) => {
  await app.add('handbook.docx');
  await app.expectDone('handbook.docx');
  const image = app.preview.getByRole('img', { name: 'The press house' });
  await expect(image).toHaveAttribute('src', /^blob:/);

  await app.pictureMode('Inside the .md');
  const embedded = await app.download(app.button('Download .md'));
  expect(embedded.text).toContain('![The press house](data:image/png;base64,');
  expect(embedded.text).not.toContain('](images/');
  await expect(image).toBeVisible();

  await app.pictureMode('Leave out');
  await expect(app.preview.getByRole('img')).toHaveCount(0);
  await expect(app.preview).toContainText('[Picture: The press house]');
  const stripped = await app.download(app.button('Download .md'));
  expect(stripped.text).not.toMatch(/!\[|data:image/);
  expect((await unzip(await app.download(app.button('Download .zip')))).names).toEqual(['handbook.md']);

  await app.pictureMode('Separate files');
  const files = await unzip(await app.download(app.button('Download .zip')));
  expect(files.names).toEqual(['handbook.md', 'images/handbook-01.png']);
});

test('zips every converted file, keeping names unique', async ({ app }) => {
  await app.add('stock.csv', 'stock.tsv', 'handbook.docx', 'empty.txt');
  await app.expectStatus('empty.txt', 'Failed');
  const saved = await app.download(app.button('Download all as .zip (3 files)'));
  expect(saved.name).toBe('markdown-files.zip');
  const zip = await unzip(saved);
  expect(zip.names).toEqual(['handbook.md', 'images/handbook-01.png', 'stock-2.md', 'stock.md']);
  expect(await zip.text('stock-2.md')).toContain('| 007 |');
  expect(await zip.text('handbook.md')).toContain('# Cellar Handbook');
});

test('edits reach the preview and every download', async ({ app }) => {
  await app.add('stock.csv', 'two-column.pdf');
  await app.expectDone('two-column.pdf');
  await app.tab('Markdown').click();
  await app.source.fill('# Edited by hand\n\nOnly this line.\n');

  await app.tab('Preview').click();
  await expect(app.preview.getByRole('heading', { name: 'Edited by hand' })).toBeVisible();
  expect((await app.download(app.button('Download .md'))).text).toBe('# Edited by hand\n\nOnly this line.\n');
  const one = await unzip(await app.download(app.button('Download .zip')));
  expect(await one.text('stock.md')).toContain('Only this line.');
  const all = await unzip(await app.download(app.page.getByRole('button', { name: /Download all/ })));
  expect(await all.text('stock.md')).toContain('Only this line.');
});

test('copies the Markdown', async ({ app, context, page }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await app.add('stock.csv');
  await app.expectDone('stock.csv');
  await app.button('Copy').click();
  await expect(page.getByRole('status').filter({ hasText: 'Markdown copied.' })).toBeVisible();
  const copied = await page.evaluate(() => navigator.clipboard.readText());
  expect(copied).toBe(await app.markdown());
});
