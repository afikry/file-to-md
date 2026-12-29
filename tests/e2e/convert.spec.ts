/** Every fixture, converted through the file input of the production build. */
import { readdirSync } from 'node:fs';
import { FIXTURES, unzip } from './app';
import { expect, test } from './test';

interface Expected {
  /** Text the Markdown must contain: titles, table rows, footnotes. */
  has: (string | RegExp)[];
  lacks?: (string | RegExp)[];
  pictures?: number;
  note?: RegExp;
}

const MATH_CODE = ['Math: $E=mc^{2}$ inline.', '$$\\sum', '```\ndef f(x):\n    return x\n\n\nf(1)\n```'];
const DECK = ['## Slide 2: Harvest plan', '  - Check sugar levels daily', '| Perry \\| dry | 5.00 | 5.20 |', '**Speaker notes:** Remind members about ladder safety.', '| 2025 | 44 | 23 |'];
const HANDBOOK = ['# Cellar Handbook', '**immediately**', '[safety leaflet](https://example.org/safety)', '| Citric acid | 2% | 10 min |', '![The press house](images/handbook-01.png)', '[^1]: Lock-off keys are held by the duty manager.'];
const ORDERS = ['## Orders', '| 00017 | Fernhill Stores | Deliver \\| rear door | 2025-10-03 | £1,234.50 | 25.0% |', 'Line one<br>Line two', '&lt;b>not bold&lt;/b>', '**Chart: Bottles filled**', '| Oct | 1850 |'];
const STOCK = ['| 007 | Crème de Pomme | 12345678901234567 | 2025-03-04 | 4.50 |', '| 100 | Perry \\| medium | 9007199254740993 | 3-4 | =1+1 | padded |', 'two<br>lines'];
const REPORT = ['# Annual Review 2025', '## Harvest summary', '- Recruit two seasonal press operators', '| Kingston Black | 12.0 | 7,900 | A |', '*Figure 2. Cases sold per year (hundreds).*'];
const JSON_TEXT = ['"batch_id":12345678901234567890', '"ratio":1.50', '"dup":1,"dup":2'];
const LEGACY_NOTE = /Legacy Office formats only give their text here/;

const CONVERTS: Record<string, Expected> = {
  'briefing-legacy.ppt': { has: ['## Slide 2: Harvest plan', 'Finish by November', '## Slide 3: Prices', 'Still 75cl'], lacks: ['Click to edit'], note: LEGACY_NOTE },
  'briefing.odp': { has: DECK, lacks: ['<number>'], pictures: 1 },
  'briefing.pptx': { has: ['# Season Briefing', ...DECK], pictures: 1 },
  'bundle.zip': { has: ['# docs/handbook.docx', '# Cellar Handbook', '| Citric acid | 2% | 10 min |', /\[\^f\d+-1\]: Lock-off keys/, '*This file is empty.*', '> Could not convert this file: This file looks damaged', 'password-protected', ...JSON_TEXT], pictures: 2 },
  'delivery.eml': { has: ['# Récolte 2025 – delivery times 🍏', '**From:** Renée Exemple', 'The **crème** batch', 'dépôt-note.pdf (application/pdf', 'manifest.csv (text/csv'], pictures: 1 },
  'handbook-legacy.doc': { has: ['Cellar Handbook', '| Peracetic acid | 0.15% | 5 min |', '[^1]: Lock-off keys'], lacks: ['HYPERLINK'], note: LEGACY_NOTE },
  'handbook.docx': { has: HANDBOOK, pictures: 1 },
  'handbook.odt': { has: HANDBOOK, pictures: 1 },
  'handbook.rtf': { has: HANDBOOK, pictures: 1 },
  'hostile.html': { has: ['# Visitor guide', '| Saturday | 10\\|16 |', '[Real link](https://example.org/visit)', '&lt;script>alert'], lacks: [/<script/i, /javascript:/i, /<iframe/i, /onerror=['"]/i, 'secret-field'], pictures: 2 },
  'inventory_tool.py': { has: ['````python', 'BANNER = "**** stock ****"', 'return sum(cases.values())\n\n\nBANNER'] },
  'logo.svg': { has: ['![logo](images/logo-01.svg)'], pictures: 1 },
  'math-code.docx': { has: MATH_CODE },
  'math-code.odt': { has: MATH_CODE },
  'notes-unicode.txt': { has: ['Crème brûlée', '👨\u200d🌾', '<div>angle brackets</div>', '    indented line'] },
  'orchard-map.png': { has: ['![orchard-map](images/orchard-map-01.jpg)'], pictures: 1 },
  'orchard-year.epub': { has: ['# A Small Orchard Year', '# Winter', '| Grafting | March |', 'Graft in March.[^1]', '[^1]: Seal each graft with wax.'], pictures: 1 },
  'orders.ods': { has: ORDERS },
  'orders.xlsx': { has: ORDERS },
  'readings.ipynb': { has: ['# Sugar readings', '```python', '11.833333333333334', '| week | brix |', 'ZeroDivisionError: division by zero'], lacks: ['\u001b'], pictures: 1 },
  'report-4pages.pdf': { has: ['# Orchard notes', '# Delivery notes'], lacks: ['Internal draft', 'Brindlewood', 'Page 1 of'] },
  'report-footer-first.pdf': { has: [...REPORT, /# Annual Review[\s\S]*\| Dabinett[\s\S]*## Sales[\s\S]*report-footer-first-02/], pictures: 2 },
  'report.pdf': { has: REPORT, lacks: ['Page 1 of'], pictures: 2 },
  'scanned.pdf': { has: ['![Scanned page 1](images/scanned-01.jpg)'], pictures: 1, note: /scans without a text layer/ },
  'settings.json': { has: ['```json', ...JSON_TEXT] },
  'stock.csv': { has: STOCK },
  'stock.tsv': { has: STOCK },
  'two-column.pdf': { has: ["# Members' Newsletter", /LEFT-1[\s\S]*LEFT-7[\s\S]*RIGHT-1[\s\S]*RIGHT-7/] },
};

const FAILS: Record<string, string> = {
  'corrupt.docx': 'This file looks damaged, or it is not really a DOCX file.',
  'empty.txt': 'This file is empty (0 bytes), so there is nothing to convert.',
  'protected.pdf': 'This PDF is password-protected. Remove the password (or print it to a new PDF) and add it again.',
};

test('every fixture has an expectation', () => {
  const files = readdirSync(FIXTURES).filter((f) => f !== 'generate.py' && !f.startsWith('__'));
  expect([...Object.keys(CONVERTS), ...Object.keys(FAILS)].sort()).toEqual(files.sort());
});

for (const [name, expected] of Object.entries(CONVERTS)) {
  test(`converts ${name}`, async ({ app, page }) => {
    await app.open();
    await app.add(name);
    await app.expectDone(name);
    await expect(app.preview.locator(':scope > *').first()).toBeVisible();

    const count = expected.pictures ?? 0;
    await expect(app.tab('Pictures')).toHaveText(count ? `Pictures (${count})` : 'Pictures');
    if (expected.note) {
      await expect(page.getByRole('list', { name: 'Notes about this file' })).toContainText(expected.note);
    }
    if (count) {
      await app.tab('Pictures').click();
      const images = page.locator('.gallery img');
      await expect(images).toHaveCount(count);
      for (const image of await images.all()) {
        await image.scrollIntoViewIfNeeded();
        await expect(image).not.toHaveJSProperty('naturalWidth', 0);
      }
    }

    const markdown = await app.markdown();
    for (const part of expected.has) {
      if (typeof part === 'string') expect(markdown).toContain(part);
      else expect(markdown).toMatch(part);
    }
    for (const part of expected.lacks ?? []) {
      if (typeof part === 'string') expect(markdown).not.toContain(part);
      else expect(markdown).not.toMatch(part);
    }
  });
}

for (const [name, message] of Object.entries(FAILS)) {
  test(`explains why ${name} fails`, async ({ app, page }) => {
    await app.open();
    await app.add(name);
    await app.expectStatus(name, 'Failed');
    const output = page.getByRole('region', { name: 'Markdown output' });
    await expect(output.getByRole('heading', { name: 'Could not convert this file' })).toBeVisible();
    await expect(output.getByText(message, { exact: true })).toBeVisible();
    await expect(output.getByRole('button', { name: 'Try again' })).toBeVisible();
  });
}

test('hostile documents stay inert in the preview and in the downloaded pictures', async ({ app }) => {
  await app.open();
  await app.add('hostile.html', 'logo.svg');
  await app.expectDone('logo.svg');
  await app.expectDone('hostile.html');
  await app.select('hostile.html');
  await expect(app.preview.getByRole('heading', { name: 'Visitor guide' })).toBeVisible();
  const unsafe = await app.preview.evaluate((root) =>
    [...root.querySelectorAll('*')].flatMap((el) => [
      ...(/^(script|iframe|form|object|embed|style)$/i.test(el.localName) ? [el.localName] : []),
      ...[...el.attributes]
        .filter((a) => a.name.startsWith('on') || /^\s*(javascript|vbscript):/i.test(a.value))
        .map((a) => `${el.localName}[${a.name}]`),
    ]),
  );
  expect(unsafe).toEqual([]);

  const zip = await unzip(await app.download(app.page.getByRole('button', { name: /Download all/ })));
  const pictures = zip.names.filter((n) => n.endsWith('.svg'));
  expect(pictures).toHaveLength(2);
  for (const picture of pictures) {
    expect(await zip.text(picture)).not.toMatch(/<script|\son\w+=|javascript:/i);
  }
});
