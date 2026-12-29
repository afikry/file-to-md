/** Document-wide measures: body text size, running headers and heading levels. */
import { REF, type Box, type Segment } from './model';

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

/** Forms that can only be page numbers: "Page 3", "3 / 10", "- 3 -". */
const PAGE_NUMBER =
  /^(?:[-–—\s]*page\s*\d{1,4}(?:\s*(?:of|\/)\s*\d+)?[-–—\s]*|\d{1,4}\s*(?:of|\/)\s*\d{1,4}|[-–—]\s*\d{1,4}\s*[-–—])$/i;
const BARE_NUMBER = /^\d{1,4}$/;
const MARGIN = 0.12;

const normalise = (text: string) => text.replace(/\s+/g, ' ').trim().toLowerCase();

/**
 * One key per number in the text, with that number written as its distance from
 * the page index. Pages share a key only when the number follows the page.
 */
function trackingKeys(text: string, page: number): string[] {
  const plain = normalise(text);
  return [...plain.matchAll(/\d+/g)].map(
    (m) => `${plain.slice(0, m.index)}#${Number(m[0]) - page}#${plain.slice(m.index + m[0].length)}`,
  );
}

interface EdgeRow {
  readonly row: number;
  readonly y: number;
  readonly size: number;
  readonly text: string;
  /** The row starts a footnote, or continues one. */
  readonly footnote: 'start' | 'rest' | null;
  /** Set apart from the text by more than a line space. */
  readonly detached: boolean;
  /** The next row towards the middle of the page. */
  readonly inner: number | null;
}

interface PageRow {
  readonly row: number;
  readonly y: number;
  readonly size: number;
  readonly text: string;
  readonly segs: readonly Segment[];
}

function pageRows(page: PageText): PageRow[] {
  const rows = new Map<number, Segment[]>();
  for (const s of page.segments) rows.set(s.row, [...(rows.get(s.row) ?? []), s]);
  const list = [...rows].map(([row, segs]) => ({
    row,
    y: segs[0]?.y ?? 0,
    size: segs[0]?.size ?? 0,
    text: [...segs].sort((a, b) => a.x0 - b.x0).map((s) => s.text).join(' '),
    segs,
  }));
  return list.sort((a, b) => b.y - a.y);
}

/** Small rows that define a footnote the page refers to, and their wrapped lines. */
function footnoteRows(rows: readonly PageRow[], body: number): Map<number, 'start' | 'rest'> {
  const refs = new Set(rows.flatMap((r) => r.text.split(REF).filter((_, i) => i % 2)));
  const found = new Map<number, 'start' | 'rest'>();
  let last: PageRow | null = null;
  for (const row of rows) {
    const number = /^(\d{1,3})(?:[.)]?\s+\S|(?=\p{Lu}))/u.exec(row.text)?.[1];
    const starts = row.segs.some((s) => s.note) || (!!number && refs.has(number));
    if (row.size < body * 0.95 && starts) found.set(row.row, 'start');
    else if (last && Math.abs(last.size - row.size) < 0.6 && last.y - row.y <= row.size * 1.5) {
      found.set(row.row, 'rest');
    } else {
      last = null;
      continue;
    }
    last = row;
  }
  return found;
}

/** The first and last two rows of a page that also lie in its top or bottom margin. */
function edgeRows(page: PageText, body: number): EdgeRow[] {
  const list = pageRows(page);
  const notes = footnoteRows(list, body);
  const gaps = list.slice(1).map((r, i) => (list[i]?.y ?? r.y) - r.y).sort((a, b) => a - b);
  const usual = gaps[Math.floor(gaps.length * 0.3)] ?? 0;
  const [, bottom, , top] = page.box;
  const band = (top - bottom) * MARGIN;
  const edge = (i: number, towards: 1 | -1): EdgeRow[] => {
    const r = list[i];
    if (!r || (towards === 1 ? r.y < top - band : r.y > bottom + band)) return [];
    const inner = list[i + towards];
    const detached = !inner || Math.abs(inner.y - r.y) > Math.max(r.size * 1.8, usual * 1.5);
    const footnote = notes.get(r.row) ?? null;
    return [{ row: r.row, y: r.y, size: r.size, text: r.text, footnote, detached, inner: inner?.row ?? null }];
  };
  const last = list.length - 1;
  // Inner rows first, so that a two-line header is judged from the text outwards.
  return [...edge(1, 1), ...edge(0, 1), ...edge(last - 1, -1), ...edge(last, -1)];
}

/** Whether a key is found in the margins of enough pages to be a header or footer. */
function repeated(
  edges: readonly EdgeRow[][],
  keys: (row: EdgeRow, page: number) => string[],
  body: number,
): (row: EdgeRow, page: number) => boolean {
  const total = edges.length;
  const places = new Map<string, number[]>();
  edges.forEach((rows, page) => {
    const unique = new Map(rows.flatMap((r) => keys(r, page).map((key) => [key, r.y] as const)));
    for (const [key, y] of unique) places.set(key, [...(places.get(key) ?? []), y]);
  });
  return (row, page) =>
    keys(row, page).some((key) => {
      const ys = places.get(key) ?? [];
      if (total >= 3) return ys.length >= Math.max(3, Math.ceil(total * 0.4));
      // Two pages give little evidence: require the same place and no larger than body text.
      const samePlace = ys.every((y) => Math.abs(y - row.y) < 3);
      return total === 2 && ys.length === 2 && samePlace && row.size <= body * 1.05;
    });
}

/**
 * A numbered line such as "Day 1", "Day 2" may be a heading, so a changing number
 * alone is not enough: running heads are small, name a page or use a separator.
 */
function looksRunning(row: EdgeRow, body: number): boolean {
  return row.size < body * 0.95 || /\bpage\b|[|·•]|\s[-–—]\s/i.test(row.text);
}

/**
 * Returns each page's segments without running headers, footers and page numbers.
 * Text is kept when in doubt, and footnotes are never removed.
 */
export function withoutMargins(pages: readonly PageText[], body: number): Segment[][] {
  const edges = pages.map((page) => edgeRows(page, body));
  const identical = repeated(edges, (r) => [normalise(r.text)], body);
  const tracking = repeated(edges, (r, page) => trackingKeys(r.text, page), body);
  const bare = edges.map((rows, page) =>
    rows.filter((r) => BARE_NUMBER.test(r.text)).map((r) => Number(r.text) - page),
  );
  const isPageNumber = (r: EdgeRow, page: number) => {
    if (PAGE_NUMBER.test(r.text)) return true;
    if (!BARE_NUMBER.test(r.text)) return false;
    const offset = Number(r.text) - page;
    return offset === 1 || bare.some((other, i) => i !== page && other.includes(offset));
  };
  return pages.map((page, i) => {
    const drop = new Set<number>();
    const apart = new Set<number>();
    for (const r of edges[i] ?? []) {
      if (r.footnote === 'start') continue;
      const detached = r.detached || (r.inner !== null && drop.has(r.inner) && apart.has(r.inner));
      if (detached) apart.add(r.row);
      const running =
        !r.footnote && (identical(r, i) || (detached && looksRunning(r, body) && tracking(r, i)));
      if (isPageNumber(r, i) || running) drop.add(r.row);
    }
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
