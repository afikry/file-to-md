/** Reading order from page layout: find column gutters, read each column in turn. */
import type { Box } from './model';

export interface Orderable {
  readonly box: Box;
  /** Font size of a text segment; 0 for pictures and tables. */
  readonly size: number;
}

const MIN_PROSE_EMS = 10;
const MIN_PROSE_SEGMENTS = 3;

const centreY = (e: Orderable) => (e.box[1] + e.box[3]) / 2;
const topDown = (a: Orderable, b: Orderable) => b.box[3] - a.box[3] || a.box[0] - b.box[0];

interface Split<T> {
  readonly left: T[];
  readonly right: T[];
  readonly spanners: T[];
  readonly gap: number;
}

/** Columns of prose have long lines; table cells do not. */
function isColumn(side: readonly Orderable[]): boolean {
  const prose = side.filter((e) => e.size && e.box[2] - e.box[0] >= MIN_PROSE_EMS * e.size);
  const text = side.filter((e) => e.size);
  return prose.length >= MIN_PROSE_SEGMENTS && prose.length * 2 >= text.length;
}

function sideBySide(left: readonly Orderable[], right: readonly Orderable[]): boolean {
  const top = (side: readonly Orderable[]) => side.reduce((m, e) => Math.max(m, e.box[3]), -Infinity);
  const bottom = (side: readonly Orderable[]) => side.reduce((m, e) => Math.min(m, e.box[1]), Infinity);
  return Math.min(top(left), top(right)) > Math.max(bottom(left), bottom(right));
}

function splitAt<T extends Orderable>(items: readonly T[], x: number): Split<T> {
  const left: T[] = [];
  const right: T[] = [];
  const spanners: T[] = [];
  let leftEdge = -Infinity;
  let rightEdge = Infinity;
  for (const item of items) {
    if (item.box[2] <= x) {
      left.push(item);
      leftEdge = Math.max(leftEdge, item.box[2]);
    } else if (item.box[0] >= x) {
      right.push(item);
      rightEdge = Math.min(rightEdge, item.box[0]);
    } else spanners.push(item);
  }
  return { left, right, spanners, gap: rightEdge - leftEdge };
}

/**
 * A centred title can start right of a short left column yet belong to neither.
 * Column text is left aligned, so anything well left of that edge spans both.
 */
function moveOverhangs<T extends Orderable>(split: Split<T>): Split<T> {
  const starts = split.right.filter((e) => e.size).map((e) => e.box[0]);
  starts.sort((a, b) => a - b);
  const edge = starts.find((x, i) => (starts[i + 2] ?? Infinity) - x <= 3);
  if (edge === undefined) return split;
  const overhangs = (e: T) => e.size > 0 && e.box[0] < edge - 8;
  return {
    ...split,
    right: split.right.filter((e) => !overhangs(e)),
    spanners: [...split.spanners, ...split.right.filter(overhangs)],
  };
}

function findGutter<T extends Orderable>(items: readonly T[]): Split<T> | null {
  const sizes = items.filter((e) => e.size).map((e) => e.size);
  if (sizes.length < MIN_PROSE_SEGMENTS * 2) return null;
  sizes.sort((a, b) => a - b);
  const minGap = (sizes[Math.floor(sizes.length / 2)] ?? 10) * 0.8;
  const candidates = new Set(items.map((e) => Math.ceil(e.box[2] + 0.5)));
  let best: Split<T> | null = null;
  for (const x of candidates) {
    const split = splitAt(items, x);
    if (split.gap < minGap || split.spanners.length > split.left.length + split.right.length) continue;
    const better =
      !best ||
      split.spanners.length < best.spanners.length ||
      (split.spanners.length === best.spanners.length && split.gap > best.gap);
    if (!better) continue;
    const { left, right } = split;
    if (isColumn(left) && isColumn(right) && sideBySide(left, right)) best = split;
  }
  return best && moveOverhangs(best);
}

/**
 * Returns column flows in reading order, each sorted top to bottom. Items that
 * cross a gutter (titles, wide pictures) divide the columns into bands.
 */
export function readingOrder<T extends Orderable>(items: readonly T[], depth = 0): T[][] {
  if (!items.length) return [];
  const gutter = depth < 4 ? findGutter(items) : null;
  if (!gutter) return [[...items].sort(topDown)];
  const out: T[][] = [];
  let left = [...gutter.left];
  let right = [...gutter.right];
  let wide: T[] = [];
  const flush = () => {
    if (wide.length) out.push(wide);
    wide = [];
  };
  for (const spanner of [...gutter.spanners].sort(topDown)) {
    const above = (e: T) => centreY(e) > centreY(spanner);
    const columns = [left.filter(above), right.filter(above)];
    if (columns.some((c) => c.length)) flush();
    for (const column of columns) out.push(...readingOrder(column, depth + 1));
    left = left.filter((e) => !above(e));
    right = right.filter((e) => !above(e));
    wide.push(spanner);
  }
  flush();
  out.push(...readingOrder(left, depth + 1), ...readingOrder(right, depth + 1));
  return out;
}
