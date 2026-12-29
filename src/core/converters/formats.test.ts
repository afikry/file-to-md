/** Fixture and crafted-input tests for every converter that runs without a canvas. */
import { describe, expect, it } from 'vitest';
import { convert, fixture, md, textFile, zipFile } from '../test-utils';
import { parseDelimited } from './sheet';

const of = async (name: string) => md(await fixture(name));

describe('html', () => {
  it('lets no active content or live markup into the text', async () => {
    const out = await of('hostile.html');
    expect(out).not.toMatch(/<script|<img|<iframe|javascript:|onerror="|secret-field/i);
    expect(out).toContain('&lt;script>alert("x")&lt;/script>');
    expect(out).toContain('[Image: Broken map]');
    expect(out).toContain('[Real link](https://example.org/visit)');
    expect(out).toContain('```bash\necho "bring boots"\n```');
  });
  it('keeps columns aligned across row and column spans', async () => {
    const out = await md(
      textFile('t.html', '<table><tr><td rowspan="2">a</td><td>b</td></tr><tr><td>c</td></tr><tr><td colspan="999">d</td></tr></table>'),
    );
    expect(out).toContain('| a | b |');
    expect(out).toContain('|  | c |');
    expect(out.split('\n')[0]!.split('|').length).toBeLessThan(60);
  });
  it('escapes markers split across spans and pre blocks without code', async () => {
    const out = await md(
      textFile('t.html', '<p><span>[x]</span><span>(javascript:a)</span> <span>&lt;</span><span>b&gt;</span></p><pre>&lt;script&gt;</pre><p>- dash</p>'),
    );
    expect(out).toContain('[x\\](javascript:a) &lt;b>');
    expect(out).toContain('```\n<script>\n```');
    expect(out).toContain('\\- dash');
  });
  it('treats old Office names holding HTML or RTF as what they are', async () => {
    expect(await md(textFile('a.doc', '<html><body><h1>Hi</h1></body></html>'))).toBe('# Hi\n');
    expect(await md(textFile('a.doc', '{\\rtf1 Hello}'))).toBe('Hello\n');
  });
});

describe('spreadsheets and delimited text', () => {
  it.each(['stock.csv', 'stock.tsv'])('keeps %s values exactly', async (name) => {
    const out = await of(name);
    for (const value of ['2025-03-04', '| 1/2 |', '| 3-4 |', '=1+1', '00000000000000042', '| padded']) {
      expect(out).toContain(value);
    }
  });
  it('parses quotes, newlines and other delimiters', () => {
    expect(parseDelimited('a;"b ""c""\nd"\r\ne', ';')).toEqual([['a', 'b "c"\nd'], ['e']]);
  });
  it('limits long sheets with a note', async () => {
    const result = await convert(textFile('big.csv', 'n\n' + '1\n'.repeat(3000)));
    expect(result.markdown.split('\n').filter((l) => l === '| 1 |')).toHaveLength(2000);
    expect(result.notes[0]).toMatch(/3,001 rows/);
    expect(await md(textFile('none.csv', ' \n'))).toContain('*Empty sheet*');
  });
  it.each(['orders.xlsx', 'orders.ods'])('escapes cells and keeps the chart of %s', async (name) => {
    const out = await of(name);
    expect(out).toContain('&lt;b>not bold&lt;/b> \\*not italic\\*');
    expect(out).toContain('£1,234.50');
    expect(out).toContain('**Chart: Bottles filled** (bar chart)');
    expect(out).toContain('| Oct | 1850 |');
  });
});

describe('text, code and data', () => {
  it('keeps JSON source exactly', async () => {
    const out = await of('settings.json');
    expect(out).toContain('12345678901234567890');
    expect(out).toContain('1.50');
    expect(out).toContain('"dup":1,"dup":2');
  });
  it('leaves code and plain text untouched', async () => {
    expect(await of('inventory_tool.py')).toContain('"**** stock ****"');
    expect(await of('notes-unicode.txt')).toContain('👨‍🌾');
    expect(await md(textFile('a.md', 'x[^1]\r\n\r\n\r\n\r\n****'))).toBe('x[^1]\n\n\n\n****');
  });
  it('describes pictures, media and unknown files', async () => {
    expect((await convert(await fixture('logo.svg'))).markdown).toContain('![logo](images/doc-01.svg)');
    expect((await convert(textFile('a.tif', 'II*'))).notes[0]).toMatch(/cannot display/);
    expect(await md(textFile('a.mp3', 'ID3'))).toContain('audio or video');
    expect(await md(textFile('a.bin', new Uint8Array(64)))).toContain('(.bin)');
  });
});

describe('office and OpenDocument', () => {
  it.each(['handbook.docx', 'handbook.odt', 'handbook.rtf'])('keeps the structure of %s', async (name) => {
    const out = await of(name);
    for (const part of [
      '# Cleaning the press',
      '**immediately**',
      '*any*',
      '[safety leaflet](https://example.org/safety)',
      'maintenance.[^1]',
      '[^1]: Lock-off keys are held by the duty manager.',
      '1. Isolate the power',
      '- Switch off at the wall',
      '2. Remove the cloths',
      '| Agent | Strength | Contact time |\n| --- | --- | --- |',
      '![The press house](images/doc-01.png)',
      '2 * 3 * 4',
    ]) {
      expect(out).toContain(part);
    }
  });
  it('writes a readable RTF picture', async () => {
    const [picture] = (await convert(await fixture('handbook.rtf'))).assets;
    const head = await new Promise<ArrayBuffer>((resolve) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result as ArrayBuffer);
      reader.readAsArrayBuffer(picture!.blob.slice(0, 4));
    });
    expect([...new Uint8Array(head)]).toEqual([0x89, 0x50, 0x4e, 0x47]);
  });
  it('honours the RTF code page and unicode escapes', async () => {
    const out = await md(textFile('a.rtf', "{\\rtf1\\ansi\\ansicpg1251 \\'cf\\'f0 \\u8364? <b>\\par\\bin3 }}}end}"));
    expect(out).toBe('Пр € &lt;b>\n\nend\n');
  });
  it.each(['briefing.pptx', 'briefing.odp'])('lays out the slides of %s', async (name) => {
    const out = await of(name);
    expect(out.match(/Harvest plan/g)).toHaveLength(1);
    expect(out).toContain('## Slide 2: Harvest plan\n\n- Start with early varieties\n  - Check sugar levels daily\n    - Record every load');
    expect(out).toContain('> **Speaker notes:** Remind members about ladder safety.');
    expect(out).toContain('Perry \\| dry');
    expect(out).toContain('![Front of the orchard shop](images/doc-01.png)');
    expect(out).toContain('| 2025 | 44 | 23 |');
    expect(out).not.toContain('<number>');
  });
  it('reads legacy Word tables and drops field codes', async () => {
    const out = await of('handbook-legacy.doc');
    expect(out).toContain('| Citric acid | 2% | 10 min |');
    expect(out).toContain('safety leaflet');
    expect(out).not.toMatch(/HYPERLINK|Default Paragraph Font/);
    expect(out).toContain('[^1]: Lock-off keys');
  });
  it('reads legacy slides without master placeholders', async () => {
    const out = await of('briefing-legacy.ppt');
    expect(out).toContain('## Slide 3: Prices');
    expect(out).toContain('Still 75cl');
    expect(out).toContain('## Slide 4: The shop');
    expect(out).not.toContain('Click to edit');
  });
  it('falls back to scanning broken legacy files', async () => {
    const broken = new Uint8Array(2048);
    broken.set([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]);
    broken.set(new TextEncoder().encode('This sentence survives a damaged header.'), 600);
    expect(await md(textFile('b.doc', broken))).toContain('This sentence survives a damaged header.');
  });
  it('recognises a password-protected Office file', async () => {
    const data = new Uint8Array(600);
    data.set([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]);
    data.set(Array.from('EncryptedPackage').flatMap((c) => [c.charCodeAt(0), 0]), 520);
    await expect(convert(textFile('a.docx', data))).rejects.toMatchObject({ code: 'password' });
  });
});

describe('books, mail, notebooks', () => {
  it('keeps one title and links EPUB footnotes', async () => {
    const out = await of('orchard-year.epub');
    expect(out.match(/# A Small Orchard Year/g)).toHaveLength(1);
    expect(out).toContain('Graft in March.[^1]');
    expect(out).toContain('[^1]: Seal each graft with wax.');
    expect(out).toContain('![A winter view](images/doc-01.png)');
  });
  it('survives XHTML self-closing tags and malformed hrefs', async () => {
    const book = await zipFile('b.epub', {
      mimetype: 'application/epub+zip',
      'META-INF/container.xml': '<container><rootfiles><rootfile full-path="c.opf"/></rootfiles></container>',
      'c.opf': '<package><manifest><item id="a" href="100%.xhtml"/></manifest><spine><itemref idref="a"/></spine></package>',
      '100%.xhtml': '<html xmlns="http://www.w3.org/1999/xhtml"><head><title/></head><body><script/><p>Chapter text</p></body></html>',
    });
    expect(await md(book)).toBe('Chapter text\n');
    await expect(convert(await zipFile('c.epub', { mimetype: 'x', 'META-INF/container.xml': '<c/>' }))).rejects.toMatchObject({ code: 'damaged' });
  });
  it('decodes mail names and prefers HTML', async () => {
    const out = await of('delivery.eml');
    expect(out).toContain('- dépôt-note.pdf (application/pdf, 32 B)');
    expect(out).toContain('The **crème** batch');
    expect(out).toContain('![Loading plan](images/doc-01.png)');
  });
  it('joins adjacent encoded words, continuations and escapes plain text', async () => {
    const mail = [
      'Subject: =?utf-8?Q?Hel?= =?utf-8?Q?lo?=',
      'Content-Type: multipart/mixed; boundary="b"',
      '',
      '--b',
      'Content-Type: text/plain',
      '',
      '> quoted <script>',
      '--b',
      'Content-Type: application/x',
      "Content-Disposition: attachment; filename*0*=utf-8''%C3%A9; filename*1=.bin",
      '',
      'x',
      '--b--',
    ].join('\r\n');
    const out = await md(textFile('m.eml', mail));
    expect(out).toContain('# Hello');
    expect(out).toContain('> quoted &lt;script>');
    expect(out).toContain('- é.bin (application/x, 1 B)');
  });
  it('renders notebook tables, attachments and errors', async () => {
    expect(await of('readings.ipynb')).toContain('| week | brix |');
    const nb = {
      cells: [
        { cell_type: 'markdown', source: '![p](attachment:a.png) ![q](attachment:constructor)', attachments: { 'a.png': { 'image/png': 'QUJD' } } },
        { cell_type: 'raw', source: 'raw' },
        { cell_type: 'code', source: '', outputs: [{ output_type: 'execute_result', data: { 'image/svg+xml': '<svg xmlns="http://www.w3.org/2000/svg"/>' } }, { output_type: 'display_data', data: { 'text/markdown': '**m**' } }] },
      ],
    };
    const out = await md(textFile('n.ipynb', JSON.stringify(nb)));
    expect(out).toContain('![p](images/doc-01.png) ![q](attachment:constructor)');
    expect(out).toContain('**m**');
    await expect(convert(textFile('n.ipynb', '{'))).rejects.toMatchObject({ code: 'invalid-json' });
    await expect(convert(textFile('n.ipynb', '1'))).rejects.toMatchObject({ code: 'invalid-json' });
  });
});

describe('archives', () => {
  it('keeps document titles, explains empty and broken entries', async () => {
    const out = await of('bundle.zip');
    expect(out).toContain('# docs/handbook.docx\n\n# Cellar Handbook');
    expect(out).toContain('# empty.txt\n\n*This file is empty.*');
    expect(out).toContain('looks damaged, or it is not really a DOCX file');
  });
  it('scopes footnotes, skips system files and limits files and depth', async () => {
    const note = '<p>a<a href="#footnote-1">1</a></p><ol><li id="footnote-1">n</li></ol>';
    const file = await zipFile('z.zip', { 'a.html': note, 'b.html': note, '__MACOSX/._a': 'junk' });
    const out = await md(file);
    expect(out).toContain('[^f1-1]: n');
    expect(out).toContain('[^f2-1]: n');
    expect(out).not.toContain('MACOSX');
    const many = Object.fromEntries(Array.from({ length: 85 }, (_, i) => [`f${i}.txt`, 'x']));
    expect((await convert(await zipFile('m.zip', many))).notes[0]).toMatch(/first 80/);
  }, 20_000);
  it('stops at the nesting limit', async () => {
    let data: Uint8Array = new TextEncoder().encode('deep');
    let name = 'x.txt';
    for (let i = 0; i < 5; i++) {
      const file = await zipFile('n.zip', { [name]: data });
      data = new Uint8Array(await new Promise<ArrayBuffer>((resolve) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result as ArrayBuffer);
        reader.readAsArrayBuffer(file);
      }));
      name = `level${i}.zip`;
    }
    const out = await md(textFile(name, data as Uint8Array<ArrayBuffer>));
    expect(out).toContain('nested too deeply');
    expect(out).not.toMatch(/^deep$/m);
  });
});
