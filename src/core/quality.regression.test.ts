/** Regressions for reviewed defects: fidelity of the result and the preview. */
import * as XLSX from '@e965/xlsx';
import JSZip from 'jszip';
import { describe, expect, it } from 'vitest';
import { countWords } from './export';
import { renderPreview } from './preview';
import { convert, md, textFile, zipFile } from './test-utils';

const html = (body: string) => md(textFile('a.html', body));

describe('HTML fidelity', () => {
  it('keeps superscripts and subscripts, but not around footnotes', async () => {
    const out = await html(
      '<p>10<sup>6</sup> H<sub>2</sub>O <sup><a href="#footnote-1">[1]</a></sup> <sup><a href="#footnote-1">x</a>,2</sup> <code>a<sup>2</sup></code></p><div id="footnote-1">n</div>',
    );
    expect(out).toContain('10<sup>6</sup> H<sub>2</sub>O [^1]');
    expect(out).toContain('`a2`');
    expect(out).not.toContain('<sup>[^');
    expect(countWords('10<sup>6</sup> m')).toBe(2);
  });

  it('writes block content before its link', async () => {
    const out = await html('<a href="https://e.org/x"><div>Title</div><p>Body</p></a>');
    expect(out).toBe('Title\n\nBody\n\n[Link](https://e.org/x)\n');
  });

  it('drops hidden elements but keeps what is shown', async () => {
    const out = await html(
      '<div style="display:none">preheader</div><p hidden>secret</p><div style="DISPLAY: none !important">gone</div>' +
        '<p hidden style="display:block">shown</p><p style="display:none;display:block">last wins</p>' +
        '<p hidden="until-found">findable</p><p style="max-height:0">kept</p>',
    );
    expect(out).not.toMatch(/preheader|secret|gone/);
    for (const text of ['shown', 'last wins', 'findable', 'kept']) expect(out).toContain(text);
  });

  it('drops hidden spans as well', async () => {
    const out = await html('<p>a <span style="display:none">gone</span><font hidden>too</font> b</p>');
    expect(out).toBe('a b\n');
  });

  it('keeps a page that would otherwise be empty, and hidden footnotes', async () => {
    expect(await html('<div style="display:none"><p>app</p></div>')).toContain('app');
    const out = await html('<p>t<a href="#footnote-1">1</a></p><aside id="footnote-1" hidden>note</aside>');
    expect(out).toContain('[^1]: note');
  });
});

async function workbook(patch?: (sheet: string) => string): Promise<File> {
  const book = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet([['n'], [12345678901234]]), 'Data');
  XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet([['secret']]), 'Back');
  book.Workbook = { Sheets: [{ Hidden: 0 }, { Hidden: 1 }] };
  const zip = await JSZip.loadAsync(XLSX.write(book, { type: 'array', bookType: 'xlsx' }));
  const path = 'xl/worksheets/sheet1.xml';
  if (patch) zip.file(path, patch(await zip.file(path)!.async('string')));
  return new File([await zip.generateAsync({ type: 'arraybuffer' })], 'w.xlsx');
}

describe('spreadsheet fidelity', () => {
  it('shows formulas without saved values and says so once', async () => {
    const file = await workbook((s) =>
      s.replace('</sheetData>', '<row r="3"><c r="A3"><f>C3*D3</f></c><c r="B3"><f>SUM(A1)</f></c></row></sheetData>')
        .replace(/<dimension ref="[^"]*"\/>/, '<dimension ref="A1:B3"/>'),
    );
    const result = await convert(file);
    expect(result.markdown).toContain('=C3*D3');
    expect(result.markdown).toContain('=SUM(A1)');
    expect(result.notes.filter((n) => /formula/i.test(n))).toHaveLength(1);
  });

  it('keeps every digit of a large General number', async () => {
    expect((await convert(await workbook())).markdown).toContain('12345678901234');
  });

  it('keeps hidden sheets and notes them', async () => {
    const result = await convert(await workbook());
    expect(result.markdown).toContain('secret');
    expect(result.notes.join()).toMatch(/"Back" is hidden/);
  });

  it('notes hidden OpenDocument sheets', async () => {
    const content = `<office:document-content><office:automatic-styles><style:style style:name="ta2" style:family="table"><style:table-properties table:display="false"/></style:style></office:automatic-styles>
      <office:body><office:spreadsheet><table:table table:name="Back" table:style-name="ta2"><table:table-row><table:table-cell office:value-type="string"><text:p>s</text:p></table:table-cell></table:table-row></table:table></office:spreadsheet></office:body></office:document-content>`;
    const result = await convert(
      await zipFile('h.ods', {
        mimetype: 'application/vnd.oasis.opendocument.spreadsheet',
        'META-INF/manifest.xml': '<manifest:manifest/>',
        'styles.xml': '<office:document-styles/>',
        'content.xml': content,
      }),
    );
    expect(result.notes.join()).toMatch(/"Back" is hidden/);
  });

  it('notes chart ranges that reach past the rows read', async () => {
    const book = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet(Array.from({ length: 3000 }, (_, i) => [i])), 'S');
    const zip = await JSZip.loadAsync(XLSX.write(book, { type: 'array', bookType: 'xlsx' }));
    zip.file('xl/charts/chart1.xml', '<c><plotArea><barChart><ser><val><f>S!$A$2500:$A$2502</f></val></ser></barChart></plotArea></c>');
    const result = await convert(new File([await zip.generateAsync({ type: 'arraybuffer' })], 'c.xlsx'));
    expect(result.notes.join()).toMatch(/chart/i);
  }, 20_000);
});

describe('long previews', () => {
  const long = `# t\n\n\`\`\`text\n${'0123456789\n'.repeat(60_000)}\`\`\`\n\nEND\n`;

  it('shows the start, closes the code block and says it is shortened', async () => {
    const out = await renderPreview(long, new Map(), 'files');
    expect(out.length).toBeLessThan(260_000);
    expect(out).not.toContain('END');
    const doc = new DOMParser().parseFromString(out, 'text/html');
    const note = doc.body.lastElementChild!;
    expect(note.textContent).toMatch(/preview is shortened.*download is complete/i);
    expect(note.closest('pre')).toBeNull();
  });

  it('does not count embedded picture data, and leaves short text alone', async () => {
    const source = `![p](data:image/png;base64,${'A'.repeat(500_000)})\n\nEND\n`;
    const out = await renderPreview(source, new Map(), 'embed');
    expect(out).toContain('END');
    expect(out).not.toContain('shortened');
  });

  it('cuts a single enormous line', async () => {
    const out = await renderPreview('word '.repeat(200_000), new Map(), 'none');
    expect(out.length).toBeLessThan(220_000);
    expect(out).toContain('shortened');
  });
});
