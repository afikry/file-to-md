/** Tables, ruled or not, turned into Markdown. */
import { escapeText, mdTable } from '../markdown';
import type { Box, Line, Piece } from './model';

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

function cellsOfRow(pieces: Piece[]): Cell[] {
  const cells: { text: string; x: number; x1: number }[] = [];
  for (const p of pieces.sort((a, b) => a.x - b.x)) {
    const last = cells.at(-1);
    if (last && p.x - last.x1 < p.size * 1.1) {
      last.text += (p.x - last.x1 > p.size * 0.12 ? ' ' : '') + p.text;
      last.x1 = Math.max(last.x1, p.x + p.width);
    } else cells.push({ text: p.text, x: p.x, x1: p.x + p.width });
  }
  return cells;
}

/** Reads the text inside a ruled area as a table. */
export function regionTable(pieces: readonly Piece[], r: Box): string | null {
  const inside = pieces
    .filter((p) => p.text.trim())
    .filter((p) => p.x >= r[0] - 3 && p.x <= r[2] + 3 && p.y >= r[1] - 3 && p.y <= r[3] + 3)
    .sort((a, b) => b.y - a.y);
  const rows: { y: number; pieces: Piece[] }[] = [];
  for (const p of inside) {
    const row = rows.at(-1);
    if (row && row.y - p.y < p.size * 0.5) row.pieces.push(p);
    else rows.push({ y: p.y, pieces: [p] });
  }
  return rows.length < 2 ? null : gridOf(rows.map((row) => cellsOfRow(row.pieces)));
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
