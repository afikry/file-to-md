/** Tables, ruled or not, turned into Markdown. */
import { escapeText, mdTable } from '../markdown';
import type { Box, Line, Piece } from './model';
import { joinWrapped } from './text';

export interface Cell {
  readonly text: string;
  readonly x: number;
  readonly x1: number;
}

interface Span {
  a: number;
  b: number;
}

const touches = (p: Span, q: Span) => p.a <= q.b + 4 && p.b >= q.a - 4;

function columnsOf(rows: readonly (readonly Cell[])[]): Span[] {
  const spans = rows
    .flat()
    .map((c) => ({ a: c.x, b: Math.max(c.x1, c.x + 4) }))
    .sort((p, q) => p.a - q.a);
  const columns: Span[] = [];
  for (const span of spans) {
    const last = columns.at(-1);
    if (last && touches(last, span)) last.b = Math.max(last.b, span.b);
    else columns.push({ ...span });
  }
  return columns;
}

function columnIndex(columns: readonly Span[], cell: Cell): number {
  let best = -Infinity;
  let index = 0;
  columns.forEach((col, i) => {
    const shared = Math.min(col.b, Math.max(cell.x1, cell.x + 4)) - Math.max(col.a, cell.x);
    if (shared > best) [best, index] = [shared, i];
  });
  return index;
}

/** Aligns cells into columns. Returns null when they do not form a table. */
export function gridOf(rows: readonly (readonly Cell[])[]): string | null {
  const columns = columnsOf(rows);
  if (columns.length < 2 || columns.length > 14) return null;
  const grid = rows.map((row) => {
    const out = Array<string>(columns.length).fill('');
    for (const cell of row) {
      const i = columnIndex(columns, cell);
      out[i] = `${out[i] ? `${out[i]} ` : ''}${cell.text.trim()}`;
    }
    return out;
  });
  if (grid.filter((r) => r.filter(Boolean).length >= 2).length < 2) return null;
  return mdTable(grid.map((r) => r.map((c) => escapeText(c, false))));
}

interface Rule {
  /** y of a horizontal rule, x of a vertical one. */
  readonly at: number;
  readonly from: number;
  readonly to: number;
}

interface Rules {
  readonly across: Rule[];
  readonly down: Rule[];
}

/** Drawn lines and rectangle edges. */
function rulesOf(paths: readonly Box[]): Rules {
  const across: Rule[] = [];
  const down: Rule[] = [];
  for (const [x0, y0, x1, y1] of paths) {
    const flat = y1 - y0 <= 2;
    const thin = x1 - x0 <= 2;
    if (!thin) for (const at of flat ? [y0] : [y0, y1]) across.push({ at, from: x0, to: x1 });
    if (!flat) for (const at of thin ? [x0] : [x0, x1]) down.push({ at, from: y0, to: y1 });
  }
  return { across, down };
}

/** Heights of the rules that cross most of a table's inside, top first. */
function rowBreaks(across: readonly Rule[], r: Box): number[] {
  const levels: Rule[][] = [];
  const inside = across.filter((l) => l.at > r[1] + 3 && l.at < r[3] - 3).sort((a, b) => b.at - a.at);
  for (const rule of inside) {
    const level = levels.at(-1);
    if (level && (level[0]?.at ?? 0) - rule.at < 2) level.push(rule);
    else levels.push([rule]);
  }
  return levels
    .filter((level) => {
      let covered = 0;
      let end = r[0];
      for (const { from, to } of level.sort((a, b) => a.from - b.from)) {
        covered += Math.max(0, Math.min(to, r[2]) - Math.max(from, end));
        end = Math.max(end, to);
      }
      return covered >= (r[2] - r[0]) * 0.8;
    })
    .map((level) => level[0]?.at ?? 0);
}

function cellsOfRow(pieces: Piece[], down: readonly Rule[]): Cell[] {
  const cells: { text: string; x: number; x1: number }[] = [];
  for (const p of pieces.sort((a, b) => a.x - b.x)) {
    const last = cells.at(-1);
    const ruled = (end: number) =>
      down.some((l) => l.at >= end - 1 && l.at <= p.x + 1 && p.y >= l.from - 2 && p.y <= l.to + 2);
    if (last && p.x - last.x1 < p.size * 1.1 && !ruled(last.x1)) {
      last.text += (p.x - last.x1 > p.size * 0.12 ? ' ' : '') + p.text;
      last.x1 = Math.max(last.x1, p.x + p.width);
    } else cells.push({ text: p.text, x: p.x, x1: p.x + p.width });
  }
  return cells;
}

interface Baseline {
  readonly y: number;
  readonly pieces: Piece[];
}

/** Groups pieces, given top first, by baseline. */
function baselines(pieces: readonly Piece[]): Baseline[] {
  const rows: Baseline[] = [];
  for (const p of pieces) {
    const row = rows.at(-1);
    if (row && row.y - p.y < p.size * 0.5) row.pieces.push(p);
    else rows.push({ y: p.y, pieces: [p] });
  }
  return rows;
}

/**
 * Whether the lines between two rules are separate rows, as where only some rules
 * are drawn: they fill every column and none starts like a continued sentence.
 */
function areRows(lines: readonly (readonly Cell[])[], columns: readonly Span[]): boolean {
  const rows = lines.slice(1).filter(
    (cells) =>
      new Set(cells.map((c) => columnIndex(columns, c))).size === columns.length &&
      !cells.some((c) => /^\p{Ll}/u.test(c.text.trim())),
  ).length;
  return rows === lines.length - 1 || (lines.length >= 4 && rows > (lines.length - 1) / 2);
}

/** Joins the wrapped lines of one table row, column by column. */
function mergeLines(lines: readonly (readonly Cell[])[], columns: readonly Span[]): Cell[] {
  const texts = columns.map(() => '');
  for (const cell of lines.flat()) {
    const i = columnIndex(columns, cell);
    const text = cell.text.trim();
    texts[i] = texts[i] ? joinWrapped(texts[i], text) : text;
  }
  return columns.flatMap(({ a, b }, i) => (texts[i] ? [{ text: texts[i], x: a, x1: b }] : []));
}

/** Reads the text inside a ruled area as a table. */
export function regionTable(pieces: readonly Piece[], r: Box, paths: readonly Box[] = []): string | null {
  const inside = pieces
    .filter((p) => p.text.trim())
    .filter((p) => p.x >= r[0] - 3 && p.x <= r[2] + 3 && p.y >= r[1] - 3 && p.y <= r[3] + 3)
    .sort((a, b) => b.y - a.y);
  const { across, down } = rulesOf(paths);
  const breaks = rowBreaks(across, r);
  const bandOf = (y: number) => breaks.filter((at) => at > y).length;
  const bands: Cell[][][] = Array.from({ length: breaks.length + 1 }, () => []);
  for (const line of baselines(inside)) bands[bandOf(line.y)]?.push(cellsOfRow(line.pieces, down));
  const columns = columnsOf(bands.flat());
  const rows = bands.flatMap((lines) => {
    if (!lines.length) return [];
    return !breaks.length || areRows(lines, columns) ? lines : [mergeLines(lines, columns)];
  });
  return rows.length < 2 ? null : gridOf(rows);
}

export interface TableRun {
  /** Index of the first line and one past the last. */
  readonly start: number;
  readonly end: number;
  readonly markdown: string;
}

function looksLikeRow(line: Line, isHeading: (line: Line) => boolean): boolean {
  if (line.segs.length >= 3) return true;
  const first = line.segs[0]?.text ?? '';
  return line.segs.length === 2 && !isHeading(line) && !/^\(?[\d.]+\)?$|^[•●▪◦■□➢►✓·–—*-]$/.test(first);
}

/** Finds runs of consecutive lines with aligned gaps (tables without borders). */
export function alignedRuns(lines: readonly Line[], isHeading: (line: Line) => boolean): TableRun[] {
  const runs: TableRun[] = [];
  for (let i = 0; i < lines.length; ) {
    const start = i++;
    if (!looksLikeRow(lines[start] as Line, isHeading)) continue;
    while (i < lines.length) {
      const next = lines[i] as Line;
      const step = (lines[i - 1] as Line).y - next.y;
      if (!looksLikeRow(next, isHeading) || step <= 0 || step >= next.size * 2.6) break;
      i++;
    }
    const run = lines.slice(start, i);
    const cells = run.flatMap((l) => l.segs);
    const mean = cells.reduce((n, c) => n + c.text.length, 0) / cells.length;
    if (run.length < 2 || mean > 32) continue;
    const markdown = gridOf(run.map((l) => l.segs));
    if (markdown) runs.push({ start, end: i, markdown });
  }
  return runs;
}
