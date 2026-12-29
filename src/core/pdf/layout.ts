/** Document-wide measures: body text size, running headers and heading levels. */
import type { Box, Segment } from './model';

/** What the document-wide measures need to know about one page. */
export interface PageText {
  readonly box: Box;
  readonly segments: readonly Segment[];
}

const halfPoint = (size: number) => Math.round(size * 2) / 2;

/** The font size that carries the most characters. */
export function bodySize(pages: readonly PageText[]): number {
  const counts = new Map<number, number>();
  for (const page of pages) {
    for (const s of page.segments) {
      const key = halfPoint(s.size);
      counts.set(key, (counts.get(key) ?? 0) + s.text.length);
    }
  }
  let best = 10;
  let most = 0;
  for (const [size, count] of counts) if (count > most) [best, most] = [size, count];
  return best;
}

const PAGE_NUMBER = /^[-–—\s]*(page\s*)?\d{1,4}(\s*(of|\/)\s*\d+)?[-–—\s]*$/i;
const MARGIN = 0.12;

const normalise = (text: string) => text.replace(/\d+/g, '#').replace(/\s+/g, ' ').trim().toLowerCase();

interface EdgeRow {
  readonly row: number;
  readonly y: number;
  readonly size: number;
  readonly text: string;
}

/** The first and last two rows of a page that also lie in its top or bottom margin. */
function edgeRows(page: PageText): EdgeRow[] {
  const rows = new Map<number, Segment[]>();
  for (const s of page.segments) rows.set(s.row, [...(rows.get(s.row) ?? []), s]);
  const list = [...rows].map(([row, segs]) => ({
    row,
    y: segs[0]?.y ?? 0,
    size: segs[0]?.size ?? 0,
    text: [...segs].sort((a, b) => a.x0 - b.x0).map((s) => s.text).join(' '),
  }));
  list.sort((a, b) => b.y - a.y);
  const [, bottom, , top] = page.box;
  const band = (top - bottom) * MARGIN;
  const edges = new Set([...list.slice(0, 2), ...list.slice(-2)]);
  return [...edges].filter((r) => r.y >= top - band || r.y <= bottom + band);
}

/** Text that repeats in the margins of enough pages to be a header or footer. */
function repeated(edges: readonly EdgeRow[][], body: number): (row: EdgeRow) => boolean {
  const total = edges.length;
  // Two pages give little evidence: require the same place and no larger than body text.
  const places = new Map<string, number[]>();
  for (const rows of edges) {
    const unique = new Map(rows.map((r) => [normalise(r.text), r.y]));
    for (const [key, y] of unique) places.set(key, [...(places.get(key) ?? []), y]);
  }
  return (row) => {
    const ys = places.get(normalise(row.text)) ?? [];
    if (total >= 3) return ys.length >= Math.max(3, Math.ceil(total * 0.4));
    const samePlace = ys.every((y) => Math.abs(y - row.y) < 3);
    return total === 2 && ys.length === 2 && samePlace && row.size <= body * 1.05;
  };
}

/** Returns each page's segments without running headers, footers and page numbers. */
export function withoutMargins(pages: readonly PageText[], body: number): Segment[][] {
  const edges = pages.map(edgeRows);
  const isRepeated = repeated(edges, body);
  return pages.map((page, i) => {
    const drop = new Set(
      (edges[i] ?? []).filter((r) => PAGE_NUMBER.test(r.text) || isRepeated(r)).map((r) => r.row),
    );
    return page.segments.filter((s) => !drop.has(s.row));
  });
}

export function isHeading(
  item: { readonly size: number; readonly text: string; readonly note: string | null },
  body: number,
): boolean {
  const { size, text, note } = item;
  return size >= body * 1.12 && text.length < 150 && /\p{L}/u.test(text) && !/[,;]$/.test(text) && !note;
}

export interface HeadingLevels {
  /** Level for a heading of this size. */
  readonly of: (size: number) => number;
  /** Level for a bold line at body size. */
  readonly sub: number;
}

export function headingLevels(pages: readonly PageText[], body: number): HeadingLevels {
  const sizes = new Set<number>();
  for (const page of pages) {
    for (const s of page.segments) if (isHeading(s, body)) sizes.add(halfPoint(s.size));
  }
  const ranked = [...sizes].sort((a, b) => b - a).slice(0, 4);
  const sub = Math.min(4, ranked.length + 1);
  return {
    sub,
    of: (size) => ranked.indexOf(halfPoint(size)) + 1 || sub,
  };
}
