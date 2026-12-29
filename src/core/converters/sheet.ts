/** Spreadsheets through SheetJS, and CSV or TSV read as plain text. */
import type { WorkBook, WorkSheet } from '@e965/xlsx';
import { rethrowIfAborted, yieldToUi } from '../context';
import { loadXlsx } from '../libs';
import { escapeText, heading, mdTable } from '../markdown';
import { odfChartMd, zipExtras, type ResolveRange } from '../ooxml';
import { decodeText, stem } from '../text';
import { ConversionError, type ConversionContext, type Converter } from '../types';
import { openZip, type Archive } from '../zip';

const MAX_ROWS = 2000;
const MAX_COLUMNS = 1000;
const MAX_RANGE_CELLS = 10_000;
/** The header and the data rows; SheetJS stops parsing there. */
const READ_ROWS = MAX_ROWS + 2;
/** Cells an OpenDocument sheet may create through repeat counts alone. */
const MAX_REPEATED_CELLS = 1_000_000;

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

/** Both patterns are SheetJS's own, so no repeat it would read is missed. */
const ODS_TAG = /<([/]?)([^\s?><!/:"]*:|)([^\s?<>:/"]+)(?:\s+[^<>=?"'\s]+="[^"]*?")*\s*[/]?>/g;
const ODS_ATTRIBUTE = /\s([^"\s?>/]+)\s*=\s*"([^"]*)"/g;

function attributes(tag: string): Map<string, string[]> {
  const out = new Map<string, string[]>();
  for (const [, name = '', value = ''] of tag.matchAll(ODS_ATTRIBUTE)) {
    const local = name.slice(name.indexOf(':') + 1);
    out.set(local, [...(out.get(local) ?? []), value]);
  }
  return out;
}

function withoutComments(text: string): string {
  const out: string[] = [];
  let at = 0;
  for (let start = text.indexOf('<!--'); start >= 0; start = text.indexOf('<!--', at)) {
    const end = text.indexOf('-->', start + 4);
    if (end < 0) break;
    out.push(text.slice(at, start));
    at = end + 3;
  }
  out.push(text.slice(at));
  return out.join('');
}

/**
 * SheetJS creates one cell for every repeat of a filled ODS cell, whatever
 * sheetRows says, so the counts are added up first. Returns the hidden sheets.
 */
function checkOds(content: string): string[] {
  let repeated = 0;
  let rows = 1;
  const hiddenStyles = new Set<string>();
  const tables: [string, string][] = [];
  let style = '';
  const largest = (values: string[] | undefined, read: (v: string) => number) =>
    (values ?? []).reduce((max, v) => Math.max(max, read(v) || 1), 1);
  for (const match of withoutComments(content).matchAll(ODS_TAG)) {
    const [tag, closing, , full = ''] = match;
    if (closing) continue;
    const name = full.replace(/_[\s\S]*$/, '');
    if (name === 'table-row' || name === '行') {
      rows = largest(attributes(tag).get('number-rows-repeated'), Number);
    } else if ((name === 'table-cell' || name === '数据') && !tag.endsWith('/>')) {
      const columns = largest(attributes(tag).get('number-columns-repeated'), (v) => parseInt(v, 10));
      repeated += rows * columns - 1;
      if (repeated > MAX_REPEATED_CELLS) {
        throw new ConversionError(
          'too-large',
          'This spreadsheet repeats cells too many times to convert in a browser.',
        );
      }
    } else if (name === 'style') style = attributes(tag).get('name')?.[0] ?? '';
    else if (name === 'table-properties' && attributes(tag).get('display')?.includes('false')) {
      hiddenStyles.add(style);
    } else if (name === 'table') {
      const found = attributes(tag);
      tables.push([found.get('name')?.[0] ?? '', found.get('style-name')?.[0] ?? '']);
    }
  }
  return tables.filter(([, s]) => hiddenStyles.has(s)).map(([name]) => name);
}

interface Cell {
  readonly w?: string;
  readonly v?: unknown;
  readonly t?: string;
  readonly f?: string;
  readonly z?: unknown;
}

/** What to show for a cell: its display text, except where that loses information. */
function cellValue(c: Cell, ctx: ConversionContext): string {
  if (c.f && (c.t === 'z' || c.v === undefined)) {
    ctx.note('Some formulas have no saved result, so the formula is shown instead.');
    return `=${c.f}`;
  }
  if (c.t === 'z') return '';
  const general = !c.z || c.z === 'General';
  if (c.t === 'n' && general && /^-?[\d.]+E[+-]\d+$/i.test(c.w ?? '')) return String(c.v);
  return c.w ?? (c.v === undefined ? '' : String(c.v));
}

/** Rows that hold something, read from the cells so a huge declared range costs nothing. */
function sheetRows(
  xlsx: Xlsx,
  name: string,
  sheet: WorkSheet,
  ctx: ConversionContext,
): string[][] {
  const found = new Map<number, Map<number, string>>();
  let first = Infinity;
  let last = 0;
  let deepest = 0;
  for (const key of Object.keys(sheet)) {
    if (key.startsWith('!')) continue;
    const at = xlsx.utils.decode_cell(key);
    // Repeated OpenDocument rows can reach past the limit.
    if (at.r >= READ_ROWS) continue;
    const value = cellValue(sheet[key] as Cell, ctx);
    if (!value.trim()) continue;
    deepest = Math.max(deepest, at.r);
    let row = found.get(at.r);
    if (!row) found.set(at.r, (row = new Map()));
    row.set(at.c, value);
    first = Math.min(first, at.c);
    last = Math.max(last, at.c);
  }
  const full = sheet['!fullref'] as string | undefined;
  if (full || deepest >= READ_ROWS - 1) {
    const total = full ? xlsx.utils.decode_range(full).e.r + 1 : 0;
    const size = total ? `spans ${total.toLocaleString('en-US')} rows` : 'has more than 2,000 rows';
    ctx.note(`Sheet "${name}" ${size}; only the first 2,000 rows are included.`);
  }
  if (!found.size) return [];
  if (last - first >= MAX_COLUMNS) {
    ctx.note(`Only the first ${MAX_COLUMNS} columns of a very wide sheet are included.`);
    last = first + MAX_COLUMNS - 1;
  }
  const order = [...found.keys()].sort((a, b) => a - b);
  return order.slice(0, MAX_ROWS + 1).map((r) => {
    const row = found.get(r);
    return Array.from({ length: last - first + 1 }, (_, i) => cell(row?.get(first + i) ?? ''));
  });
}

/** Looks up chart data ranges such as 'Sales'!$A$2:$A$5 in the workbook. */
function rangeResolver(xlsx: Xlsx, book: WorkBook, ctx: ConversionContext): ResolveRange {
  return (formula) => {
    const match = /^'?(.+?)'?!\$?([A-Z]+)\$?(\d+)(?::\$?([A-Z]+)\$?(\d+))?$/.exec(formula.trim());
    if (!match) return null;
    const [, sheetName = '', col, row, endCol = col, endRow = row] = match;
    const sheet = book.Sheets[sheetName.replace(/''/g, "'")];
    if (!sheet) return null;
    const range = xlsx.utils.decode_range(`${col}${row}:${endCol}${endRow}`);
    const out: string[] = [];
    let end = range.e.r;
    if (sheet['!fullref'] && end >= READ_ROWS) {
      ctx.note('Some chart data beyond the first 2,000 rows is not included.');
      end = READ_ROWS - 1;
    }
    for (let r = range.s.r; r <= end; r++) {
      for (let c = range.s.c; c <= range.e.c; c++) {
        if (out.length >= MAX_RANGE_CELLS) return out;
        const found = sheet[xlsx.utils.encode_cell({ r, c })] as Cell | undefined;
        out.push(found ? cellValue(found, ctx) : '');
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
    resolve: rangeResolver(xlsx, book, ctx),
  });
}

export const convertSheet: Converter = async (source, ctx) => {
  const bytes = new Uint8Array(source.buffer);
  let zip: Archive | null = null;
  const hidden = new Set<string>();
  if (bytes[0] === 0x50 && bytes[1] === 0x4b) {
    zip = await openZip(source.buffer, ctx);
    // SheetJS unzips by itself, so the size limits are checked first.
    await zip.preflight();
    // SheetJS finds these parts whatever their capitals.
    for (const name of zip.names.filter((n) => /^(content|uof)\.xml$/i.test(n))) {
      const data = await zip.bytes(name);
      if (data) checkOds(decodeText(data)).forEach((s) => hidden.add(s));
    }
  } else if (bytes[0] !== 0xd0) {
    // Flat OpenDocument files are read by the same parser.
    checkOds(decodeText(bytes)).forEach((s) => hidden.add(s));
  }
  const xlsx = await loadXlsx();
  // Stubs keep XLSX formulas that have no saved value; for ODS they would expand repeats.
  const book = xlsx.read(bytes, {
    type: 'array',
    cellDates: true,
    cellNF: true,
    sheetRows: READ_ROWS,
    sheetStubs: zip?.has('xl/workbook.xml') ?? false,
  });
  book.Workbook?.Sheets?.forEach((s, i) => {
    if (s.Hidden) hidden.add(book.SheetNames[i] ?? '');
  });
  const out = [heading(1, stem(source.name))];
  for (const [i, name] of book.SheetNames.entries()) {
    ctx.progress(i / book.SheetNames.length, `Sheet ${name}`);
    await yieldToUi();
    rethrowIfAborted(ctx);
    if (hidden.has(name)) ctx.note(`Sheet "${name}" is hidden in the workbook; it is included.`);
    const sheet = book.Sheets[name];
    out.push(heading(2, name), tableSection(name, sheet ? sheetRows(xlsx, name, sheet, ctx) : [], ctx));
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
