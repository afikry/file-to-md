/** Old binary Office files: structured text where possible, else a scan for readable runs. */
/* eslint-disable no-control-regex -- Word marks cells, fields and footnotes with control characters. */
import { escapeLineStart, escapeText, heading, mdTable } from '../markdown';
import { stem } from '../text';
import type { Converter } from '../types';
import { slideText, wordText, type Slide, type WordText } from './binary-office';
import { openOle } from './ole';

const NOTE =
  'Legacy Office formats only give their text here. Save the file as .docx or .pptx to keep headings, tables and pictures.';

const literal = (text: string) => escapeLineStart(escapeText(text, false));

/** Keeps a field's visible result and drops its instruction. */
function stripFields(text: string): string {
  const hidden: boolean[] = [];
  let out = '';
  for (const c of text) {
    if (c === '\u0013') hidden.push(true);
    else if (c === '\u0014') hidden[hidden.length - 1] = false;
    else if (c === '\u0015') hidden.pop();
    else if (!hidden.includes(true)) out += c;
  }
  return out;
}

/** A paragraph with the control character that ended it. */
interface Piece {
  readonly text: string;
  readonly mark: string | undefined;
}

interface Table {
  readonly rows: string[][];
  /** Index of the first piece after the table. */
  readonly end: number;
  readonly blankRows: number;
}

/** Word allows 63 columns. */
const MAX_COLUMNS = 63;
/** Bounds the look-ahead for a cell mark that never comes. */
const MAX_CELL_PARAGRAPHS = 500;
const CELL = '\u0007';

/**
 * Reads a table from `start`. Each cell ends with BEL and each row with one more, empty, BEL.
 * With `columns`, a row ends only when it is that full, and null means the count does not fit.
 * With 0, any empty BEL after a cell ends the row, for rows of differing widths.
 */
function readTable(pieces: readonly Piece[], start: number, columns: number): Table | null {
  const rows: string[][] = [];
  let row: string[] = [];
  let pending: string[] = [];
  let blankRows = 0;
  const close = () => {
    if (row.every((c) => !c)) blankRows++;
    rows.push(row);
    row = [];
  };
  let i = start;
  for (; i < pieces.length; i++) {
    const { text, mark } = pieces[i]!;
    if (mark !== CELL) {
      // A paragraph without a cell mark after a complete row is outside the table.
      if (!row.length && rows.length) break;
      pending.push(text);
      if (pending.length > MAX_CELL_PARAGRAPHS) return null;
      continue;
    }
    const empty = !text && !pending.length;
    if (columns ? row.length === columns : empty && row.length) {
      if (!empty) return null;
      close();
    } else {
      row.push([...pending, text].filter(Boolean).join('<br>'));
      pending = [];
    }
  }
  if (row.length) {
    if (columns) return null;
    close();
  }
  return { rows, end: i, blankRows };
}

/** The column count that explains the marks with the fewest wholly blank rows. */
function findTable(pieces: readonly Piece[], start: number): Table {
  let best: Table | null = null;
  for (let columns = 1; columns <= MAX_COLUMNS && best?.blankRows !== 0; columns++) {
    const table = readTable(pieces, start, columns);
    if (table && (!best || table.blankRows < best.blankRows)) best = table;
  }
  if (best && best.rows.length > 1) return best;
  const loose = readTable(pieces, start, 0)!;
  return best && !mergedTitle(loose.rows) ? best : loose;
}

/** One narrow row above equal ones: a merged heading, not a single very wide row. */
function mergedTitle([first, ...rest]: readonly string[][]): boolean {
  const width = rest[0]?.length ?? 0;
  return rest.length > 1 && width > first!.length && rest.every((r) => r.length === width);
}

export function wordMarkdown(text: string): string {
  const clean = (s: string) =>
    literal(s.replace(/[\u0000-\u0008\u000e-\u001f]/g, '').replace(/[\t\u000b\u000c]+/g, ' ')).trim();
  const parts = stripFields(text).split(/([\r\u0007\u000c])/);
  const pieces: Piece[] = [];
  for (let i = 0; i < parts.length; i += 2) {
    pieces.push({ text: clean(parts[i] ?? ''), mark: parts[i + 1] });
  }
  // A table starts with the first paragraph of its first cell, which only PAPX could tell apart
  // from body text, so it starts at the first BEL.
  const out: string[] = [];
  for (let i = 0; i < pieces.length; ) {
    const piece = pieces[i]!;
    if (piece.mark === CELL) {
      const table = findTable(pieces, i);
      if (table.end > i) {
        out.push(mdTable(table.rows));
        i = table.end;
        continue;
      }
    }
    if (piece.text) out.push(piece.text);
    i++;
  }
  return out.join('\n\n');
}

function wordDocument({ body, footnotes }: WordText): string {
  const notes = footnotes.replace(/\u0002/g, '').split('\r').map((n) => n.trim()).filter(Boolean);
  let id = 0;
  // A footnote mark is the control character 2 in both the body and the note.
  const marked = body.replace(/\u0002/g, () => `\ue000${++id}\ue001`);
  const md = wordMarkdown(marked).replace(/\ue000(\d+)\ue001/g, '[^$1]');
  return [md, notes.map((n, i) => `[^${i + 1}]: ${literal(n)}`).join('\n')]
    .filter(Boolean)
    .join('\n\n');
}

function presentation(slides: readonly Slide[]): string {
  return slides
    .map((slide, i) => {
      const title = slide.title ? `: ${escapeText(slide.title, false)}` : '';
      const out = [`## Slide ${i + 1}${title}`];
      out.push(...slide.lines.map(literal));
      if (slide.notes.length) {
        out.push(`> **Speaker notes:** ${slide.notes.map(literal).join('  \n> ')}`);
      }
      return out.join('\n\n');
    })
    .join('\n\n');
}

/** Runs of characters that read like text, for files that cannot be parsed. */
function scan(data: Uint8Array): string {
  const runs = (step: 1 | 2, min: number) => {
    const out: string[] = [];
    let current = '';
    const end = () => {
      const s = current.trim();
      const letters = s.replace(/[^A-Za-z\u00C0-\u024F\u0400-\u04FF\u0600-\u06FF]/g, '').length;
      if (s.length >= min && /\s/.test(s) && letters > s.length * 0.55) out.push(s);
      current = '';
    };
    for (let i = 0; i + step - 1 < data.length; i += step) {
      const c = step === 2 ? data[i]! | (data[i + 1]! << 8) : data[i]!;
      const wide = step === 2 && ((c >= 160 && c < 0x530) || (c >= 0x600 && c < 0x700) || (c >= 0x2010 && c < 0x2070));
      if ((c >= 32 && c < 127) || wide || c === 9 || c === 10 || c === 13) {
        current += String.fromCharCode(c);
      } else end();
    }
    end();
    return out;
  };
  const wide = runs(2, 20);
  const narrow = runs(1, 20);
  const pick = wide.join('').length > narrow.join('').length ? wide : narrow;
  return pick.map((s) => literal(s.replace(/\s+/g, ' '))).join('\n\n');
}

function structured(data: Uint8Array): string {
  try {
    const stream = openOle(data);
    if (!stream) return '';
    const word = wordText(stream);
    if (word) return wordDocument(word);
    const slides = slideText(stream);
    return slides ? presentation(slides) : '';
  } catch (error) {
    // Truncated or inconsistent files fall back to the scan.
    if (error instanceof RangeError || error instanceof TypeError) return '';
    throw error;
  }
}

export const convertLegacy: Converter = async (source, ctx) => {
  const data = new Uint8Array(source.buffer);
  ctx.note(NOTE);
  return `${heading(1, stem(source.name))}\n\n${structured(data) || scan(data)}`;
};
