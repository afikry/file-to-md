/** Regressions for reviewed defects: hostile input and unsafe output. */
import * as XLSX from '@e965/xlsx';
import JSZip from 'jszip';
import { marked } from 'marked';
import { describe, expect, it } from 'vitest';
import { createContext } from './context';
import { exportMarkdown, stripPictures, countWords } from './export';
import { htmlToMd } from './html';
import { cleanSvg } from './images';
import { emphasize, fence, mdTable, scopeFootnotes, tidy } from './markdown';
import { chartMd, odfChartMd } from './ooxml';
import { renderPreview } from './preview';
import { convert, md, textFile, zipFile } from './test-utils';
import { dataBlob, readBlobText } from './text';
import { createBudget, openZip } from './zip';

const signal = () => new AbortController().signal;

function timed<T>(run: () => T): T {
  const start = performance.now();
  const out = run();
  expect(performance.now() - start).toBeLessThan(1500);
  return out;
}

async function pack(entries: Record<string, string>): Promise<Uint8Array<ArrayBuffer>> {
  const zip = new JSZip();
  for (const [path, data] of Object.entries(entries)) {
    zip.file(path, data, { createFolders: false });
  }
  return zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' }) as Promise<
    Uint8Array<ArrayBuffer>
  >;
}

/** Rewrites an entry name of equal length in both headers, which JSZip cannot write itself. */
function rename(zip: Uint8Array<ArrayBuffer>, from: string, to: string) {
  const text = Array.from(zip, (b) => String.fromCharCode(b)).join('');
  return Uint8Array.from(text.replaceAll(from, to), (c) => c.charCodeAt(0));
}

const preflight = async (bytes: Uint8Array<ArrayBuffer>, maxEntryBytes?: number) =>
  (
    await openZip(bytes.buffer, {
      budget: createBudget(),
      signal: signal(),
      ...(maxEntryBytes ? { maxEntryBytes } : {}),
    })
  ).preflight();

const central = (zip: Uint8Array<ArrayBuffer>) => {
  const view = new DataView(zip.buffer);
  let at = zip.length - 22;
  while (view.getUint32(at, true) !== 0x06054b50) at--;
  return { view, eocd: at, start: view.getUint32(at + 16, true) };
};

describe('archive preflight', () => {
  it('accepts an ordinary archive with folders and stored entries', async () => {
    const zip = new JSZip();
    zip.file('mimetype', 'x', { compression: 'STORE' });
    zip.folder('empty');
    zip.file('a/b.xml', 'y'.repeat(1000));
    const bytes = await zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' });
    await expect(preflight(bytes as Uint8Array<ArrayBuffer>)).resolves.toBeUndefined();
  });

  it('rejects a duplicate entry name', async () => {
    const bytes = rename(await pack({ 'a.xml': 'x'.repeat(5000), 'b.xml': 'y' }), 'b.xml', 'a.xml');
    await expect(preflight(bytes)).rejects.toMatchObject({ code: 'damaged' });
  });

  it('rejects a directory entry that holds data', async () => {
    const bytes = rename(await pack({ padX: 'x'.repeat(5000), 'a.xml': 'y' }), 'padX', 'pad/');
    await expect(preflight(bytes)).rejects.toMatchObject({ code: 'damaged' });
  });

  it('rejects an entry count that disagrees with the records', async () => {
    const bytes = await pack({ 'a.xml': 'x', 'b.xml': 'y' });
    const { view, eocd } = central(bytes);
    view.setUint16(eocd + 8, 1, true);
    view.setUint16(eocd + 10, 1, true);
    await expect(preflight(bytes)).rejects.toMatchObject({ code: 'damaged' });
  });

  it('rejects a deflate stream that runs past its declared size', async () => {
    const bytes = await pack({ 'a.xml': 'abcdefgh'.repeat(50_000) });
    const { view, start } = central(bytes);
    for (const at of [start + 20, 18]) view.setUint32(at, 20, true);
    await expect(preflight(bytes)).rejects.toMatchObject({ code: 'damaged' });
  });

  it('counts the bytes each entry really inflates to', async () => {
    const bytes = await pack({ 'a.xml': 'x'.repeat(5000) });
    await expect(preflight(bytes, 1000)).rejects.toMatchObject({ code: 'archive-limit' });
  });
});

describe('spreadsheet repeats', () => {
  it('rejects an ODS that expands to millions of cells, quickly', async () => {
    const content = `<office:document-content><office:body><office:spreadsheet><table:table table:name="S">
      <table:table-row table:number-rows-repeated="100000"><table:table-cell office:value-type="float" office:value="1" table:number-columns-repeated="100"><text:p>1</text:p></table:table-cell></table:table-row>
      </table:table></office:spreadsheet></office:body></office:document-content>`;
    const file = await zipFile('a.ods', {
      mimetype: 'application/vnd.oasis.opendocument.spreadsheet',
      'content.xml': content,
    });
    const start = performance.now();
    await expect(convert(file)).rejects.toMatchObject({ code: 'too-large' });
    expect(performance.now() - start).toBeLessThan(5000);
  }, 20_000);

  it('reads only the first rows of a long XLSX and says how long it is', async () => {
    const book = XLSX.utils.book_new();
    const rows = Array.from({ length: 20_000 }, (_, i) => [`r${i}`, i]);
    XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet(rows), 'Long');
    const data = XLSX.write(book, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer;
    const start = performance.now();
    const result = await convert(new File([data], 'long.xlsx'));
    expect(performance.now() - start).toBeLessThan(10_000);
    expect(result.markdown).toContain('| r2000 | 2000 |');
    expect(result.markdown).not.toContain('r2001');
    expect(result.notes.join()).toContain('20,000');
    expect(result.notes.join()).toContain('2,000 rows');
  }, 30_000);
});

describe('EPUB repetition', () => {
  it('converts a repeated chapter once and stores a repeated picture once', async () => {
    const items = '<itemref idref="c"/>'.repeat(200);
    const file = await zipFile('b.epub', {
      mimetype: 'application/epub+zip',
      'META-INF/container.xml': '<container><rootfile full-path="o.opf"/></container>',
      'o.opf': `<package><manifest><item id="c" href="c.xhtml"/><item id="d" href="d.xhtml"/></manifest><spine>${items}<itemref idref="d"/></spine></package>`,
      'c.xhtml': '<html><body><p>one</p><img src="i.png"/><img src="i.png"/></body></html>',
      'd.xhtml': '<html><body><p>two</p><img src="./i.png"/></body></html>',
      'i.png': 'png',
    });
    const result = await convert(file);
    expect(result.markdown.match(/one/g)).toHaveLength(1);
    expect(result.assets).toHaveLength(1);
  });
});

const html = async (source: string) =>
  htmlToMd(
    source,
    createContext({
      options: { compress: false, vector: false, markers: false },
      signal: signal(),
      base: 'doc',
      dispatch: () => Promise.reject(new Error('unused')),
    }).ctx,
  );

describe('HTML output', () => {
  it('caps the grid built from huge spans', async () => {
    const row = '<tr><td rowspan="65534" colspan="50">x</td></tr>';
    const start = performance.now();
    const out = await html(`<table>${row.repeat(1000)}</table>`);
    expect(performance.now() - start).toBeLessThan(15_000);
    expect(out.length).toBeLessThan(3_000_000);
  }, 30_000);

  const inert = (markdown: string) => {
    const doc = new DOMParser().parseFromString(
      marked.parse(markdown, { async: false }),
      'text/html',
    );
    expect(doc.querySelector('img')).toBeNull();
  };

  it('keeps code inside a one-cell table inert', async () => {
    const out = await html(
      '<table><tr><td><code>&lt;br&gt;&lt;img src=x onerror=alert(1)&gt;</code></td></tr></table>',
    );
    inert(out);
    expect(out).toContain('`<br><img');
  });

  it.each([
    '<div id="footnote-1"><code>hi &lt;img src=x onerror=alert(1)&gt;</code></div>',
    '<code id="footnote-1">hi &lt;img src=x onerror=alert(1)&gt;</code>',
    '<pre><div id="footnote-1">&lt;img src=x onerror=alert(1)&gt;</div></pre>',
  ])('keeps footnote code inert: %s', async (note) => {
    inert(await html(`<a href="#footnote-1">1</a>${note}`));
  });
});

describe('other unsafe output', () => {
  it('escapes chart kinds', () => {
    const odf = `<d xmlns:chart="c" xmlns:table="t"><chart:chart chart:class="chart:&lt;img src=x>"/>
      <table:table><table:table-row><table:table-cell/></table:table-row></table:table></d>`;
    expect(odfChartMd(odf)).not.toContain('<img');
    expect(chartMd('<c><plotArea><_aChart/><ser/></plotArea></c>')).toContain('\\_a chart');
  });

  it.each(['image/svg+xml ;x=1', ' IMAGE/SVG+XML;charset=utf-8', 'image/svg+xml '])(
    'cleans an SVG typed "%s"',
    async (type) => {
      const source = '<svg xmlns="http://www.w3.org/2000/svg"><script>x()</script></svg>';
      const url = `data:${type},${encodeURIComponent(source)}`;
      expect(dataBlob(url)?.type).toBe('image/svg+xml');
      const nb = {
        cells: [{ cell_type: 'markdown', source: '![a](attachment:a)', attachments: { a: { [type]: btoa(source) } } }],
      };
      const result = await convert(textFile('n.ipynb', JSON.stringify(nb)));
      expect(result.assets[0]?.ext).toBe('svg');
      expect(await readBlobText(result.assets[0]!.blob)).not.toContain('script');
    },
  );

  it.each(['style="fill:u\\72l(https://evil.example/t)"', 'fill="u\\72l(https://evil.example/t)"'])(
    'removes CSS escapes: %s',
    async (attribute) => {
      const blob = new Blob([`<svg xmlns="http://www.w3.org/2000/svg"><rect ${attribute}/></svg>`]);
      expect(await readBlobText(await cleanSvg(blob))).not.toContain('evil');
    },
  );

  it('drops classes written by the document but keeps the placeholder class', async () => {
    const out = await renderPreview('<div class="toast">x</div>\n\n![r](https://e.org/a.png)', new Map(), 'files');
    expect(out).not.toContain('toast');
    expect(out).toContain('class="picture-placeholder"');
  });
});

describe('linear-time text handling', () => {
  const n = 80_000;
  // <pre> is left out: Turndown's own trimming is slow there.
  const spaced = `a${' '.repeat(n)}b`;

  it('handles long runs of spaces, newlines, pipes and brackets', () => {
    timed(() => tidy(spaced));
    timed(() => tidy(`${'\n'.repeat(n)}${spaced}`));
    timed(() => tidy('[^'.repeat(n)));
    timed(() => scopeFootnotes(`[^1]: x\n${'[^'.repeat(n)}`, 'f1'));
    timed(() => emphasize(spaced, true, false));
    timed(() => fence(`${'\n'.repeat(n)}x`));
    timed(() => mdTable([[`${'\\'.repeat(n)}x`]]));
    timed(() => stripPictures('!['.repeat(n)));
    timed(() => stripPictures('![a](images/'.repeat(n / 4)));
    timed(() => countWords('!['.repeat(n)));
    timed(() => countWords('![]('.repeat(n / 2)));
  });

  it('handles the same in HTML, notebooks and EPUB chapters', async () => {
    const start = performance.now();
    await html(`<figcaption>${'*'.repeat(n / 4)}x</figcaption>`);
    await md(textFile('n.ipynb', JSON.stringify({ cells: [{ cell_type: 'markdown', source: '](attachment:'.repeat(n / 4) }] })));
    const { parseChapter } = await import('./converters/epub');
    parseChapter('<title '.repeat(n / 4));
    expect(performance.now() - start).toBeLessThan(8000);
  }, 30_000);

  it('still embeds pictures', async () => {
    const asset = { name: 'a.png', ext: 'png', alt: 'a', blob: new Blob(['x'], { type: 'image/png' }) };
    expect(await exportMarkdown('![a](images/a.png)', [asset], 'embed')).toContain('data:image/png');
  });
});
