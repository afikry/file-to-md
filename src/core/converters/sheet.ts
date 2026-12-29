/** Spreadsheets through SheetJS, and CSV or TSV read as plain text. */
import type { WorkBook, WorkSheet } from '@e965/xlsx';
import { rethrowIfAborted, yieldToUi } from '../context';
import { loadXlsx } from '../libs';
import { escapeText, heading, mdTable } from '../markdown';
import { odfChartMd, zipExtras, type ResolveRange } from '../ooxml';
import { decodeText, stem } from '../text';
import type { ConversionContext, Converter } from '../types';
import { openZip, type Archive } from '../zip';

const MAX_ROWS = 2000;
const MAX_COLUMNS = 1000;
const MAX_RANGE_CELLS = 10_000;

type Xlsx = typeof import('@e965/xlsx');

/** RFC 4180 reader that keeps every field exactly as written. */
export function parseDelimited(text: string, delimiter: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text.charAt(i);
    if (quoted) {
      if (c !== '"') field += c;
      else if (text[i + 1] === '"') field += text[++i];
      else quoted = false;
    } else if (c === '"' && !field) quoted = true;
    else if (c === delimiter) {
      row.push(field);
      field = '';
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else field += c;
  }
  if (field || row.length) rows.push([...row, field]);
  return rows;
}

function delimiterOf(text: string, ext: string): string {
  if (ext === 'tsv') return '\t';
  const first = text.slice(0, text.search(/[\r\n]|$/)).replace(/"[^"]*"/g, '');
  const count = (d: string) => first.split(d).length - 1;
  return [',', ';', '\t', '|'].reduce((best, d) => (count(d) > count(best) ? d : best), ',');
}

const cell = (text: string) =>
  text
    .split(/\r\n?|\n/)
    .map((line) => escapeText(line, false))
    .join('\n');

/** Adds a header and at most 2,000 data rows, noting what was left out. */
function tableSection(name: string, rows: string[][], ctx: ConversionContext): string {
  if (!rows.length) return '*Empty sheet*';
  if (rows.length > MAX_ROWS + 1) {
    ctx.note(
      `Sheet "${name}" has ${rows.length.toLocaleString('en-US')} rows; the first 2,000 are included.`,
    );
  }
  return mdTable(rows.slice(0, MAX_ROWS + 1));
}

export const convertCsv: Converter = async (source, ctx) => {
  const text = decodeText(source.buffer);
  const rows = parseDelimited(text, delimiterOf(text, source.ext)).filter((r) =>
    r.some((v) => v.trim()),
  );
  rethrowIfAborted(ctx);
  const cells = rows.slice(0, MAX_ROWS + 2).map((r) =>
    r.slice(0, MAX_COLUMNS).map(cell),
  );
  cells.length = rows.length;
  const name = stem(source.name);
  return `${heading(1, name)}\n\n${tableSection(name, cells, ctx)}`;
};

/** Rows that hold something, read from the cells so a huge declared range costs nothing. */
function sheetRows(xlsx: Xlsx, sheet: WorkSheet, ctx: ConversionContext): string[][] {
  const found = new Map<number, Map<number, string>>();
  let first = Infinity;
  let last = 0;
  for (const key of Object.keys(sheet)) {
    if (key.startsWith('!')) continue;
    const c = sheet[key] as { w?: string; v?: unknown; t?: string };
    if (c.t === 'z') continue;
    const value = c.w ?? (c.v === undefined ? '' : String(c.v));
    if (!value.trim()) continue;
    const at = xlsx.utils.decode_cell(key);
    let row = found.get(at.r);
    if (!row) found.set(at.r, (row = new Map()));
    row.set(at.c, value);
    first = Math.min(first, at.c);
    last = Math.max(last, at.c);
  }
  if (!found.size) return [];
  if (last - first >= MAX_COLUMNS) {
    ctx.note(`Only the first ${MAX_COLUMNS} columns of a very wide sheet are included.`);
    last = first + MAX_COLUMNS - 1;
  }
  const order = [...found.keys()].sort((a, b) => a - b);
  const rows: string[][] = order.slice(0, MAX_ROWS + 2).map((r) => {
    const row = found.get(r);
    return Array.from({ length: last - first + 1 }, (_, i) => cell(row?.get(first + i) ?? ''));
  });
  rows.length = order.length;
  return rows;
}

/** Looks up chart data ranges such as 'Sales'!$A$2:$A$5 in the workbook. */
function rangeResolver(xlsx: Xlsx, book: WorkBook): ResolveRange {
  return (formula) => {
    const match = /^'?(.+?)'?!\$?([A-Z]+)\$?(\d+)(?::\$?([A-Z]+)\$?(\d+))?$/.exec(formula.trim());
    if (!match) return null;
    const [, sheetName = '', col, row, endCol = col, endRow = row] = match;
    const sheet = book.Sheets[sheetName.replace(/''/g, "'")];
    if (!sheet) return null;
    const range = xlsx.utils.decode_range(`${col}${row}:${endCol}${endRow}`);
    const out: string[] = [];
    for (let r = range.s.r; r <= range.e.r; r++) {
      for (let c = range.s.c; c <= range.e.c; c++) {
        if (out.length >= MAX_RANGE_CELLS) return out;
        const found = sheet[xlsx.utils.encode_cell({ r, c })] as { w?: string; v?: unknown };
        out.push(found ? (found.w ?? String(found.v ?? '')) : '');
      }
    }
    return out;
  };
}

function extrasFor(zip: Archive, xlsx: Xlsx, book: WorkBook, ctx: ConversionContext) {
  if (zip.has('content.xml')) {
    return zipExtras(zip, ctx, { charts: /^Object[^/]*\/content\.xml$/, toMarkdown: odfChartMd });
  }
  return zipExtras(zip, ctx, {
    charts: /^xl\/charts\/chart\d+\.xml$/,
    media: /^xl\/media\/[^/]+\.(png|jpe?g|gif|bmp|webp|svg|emf|wmf|tiff?)$/i,
    resolve: rangeResolver(xlsx, book),
  });
}

export const convertSheet: Converter = async (source, ctx) => {
  const bytes = new Uint8Array(source.buffer);
  let zip: Archive | null = null;
  if (bytes[0] === 0x50 && bytes[1] === 0x4b) {
    zip = await openZip(source.buffer, ctx);
    // SheetJS unzips by itself, so the size limits are checked first.
    await zip.preflight();
  }
  const xlsx = await loadXlsx();
  const book = xlsx.read(bytes, { type: 'array', cellDates: true });
  const out = [heading(1, stem(source.name))];
  for (const [i, name] of book.SheetNames.entries()) {
    await yieldToUi();
    rethrowIfAborted(ctx);
    ctx.progress(i / book.SheetNames.length, `Sheet ${name}`);
    const sheet = book.Sheets[name];
    out.push(heading(2, name), tableSection(name, sheet ? sheetRows(xlsx, sheet, ctx) : [], ctx));
  }
  if (zip) {
    try {
      const extras = await extrasFor(zip, xlsx, book, ctx);
      if (extras) out.push(extras);
    } catch {
      rethrowIfAborted(ctx);
      ctx.note('Some charts or pictures in this workbook could not be read.');
    }
  }
  return out.join('\n\n');
};
