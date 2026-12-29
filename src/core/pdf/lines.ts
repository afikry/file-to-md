/** Builds rows, segments and lines from placed text. Never depends on stream order. */
import { REF, SUP, type Line, type Piece, type Segment } from './model';

interface Row {
  readonly y: number;
  readonly size: number;
  readonly pieces: Piece[];
}

const BUCKET = 8;

/** Groups pieces that share a baseline; raised markers join the line they belong to. */
export function toRows(pieces: readonly Piece[]): Row[] {
  const rows: Row[] = [];
  const buckets = new Map<number, Row[]>();
  // Large text first, so superscripts attach to an existing row.
  const sorted = [...pieces].sort((a, b) => b.size - a.size || b.y - a.y || a.x - b.x);
  for (const piece of sorted) {
    const key = Math.floor(piece.y / BUCKET);
    const reach = Math.ceil((piece.size * 0.8) / BUCKET) + 1;
    let best: Row | undefined;
    for (let k = key - reach; k <= key + reach; k++) {
      for (const row of buckets.get(k) ?? []) {
        const dy = Math.abs(row.y - piece.y);
        // Superscripts may be raised by a little more than half their line.
        const limit = Math.max(row.size, piece.size) * (piece.size < row.size * 0.85 ? 0.55 : 0.5);
        if (dy < limit && (!best || dy < Math.abs(best.y - piece.y))) best = row;
      }
    }
    if (best) {
      best.pieces.push(piece);
      continue;
    }
    const row: Row = { y: piece.y, size: piece.size, pieces: [piece] };
    rows.push(row);
    buckets.set(key, [...(buckets.get(key) ?? []), row]);
  }
  return rows.sort((a, b) => b.y - a.y);
}

const isBlank = (p: Piece) => !p.text.trim();

/** Removes text drawn twice in the same place (a common way to fake bold). */
function withoutOverprint(sorted: readonly Piece[]): Piece[] {
  return sorted.filter((p, i) => {
    const prev = sorted[i - 1];
    return !prev || prev.text !== p.text || Math.abs(prev.x - p.x) > 1 || Math.abs(prev.y - p.y) > 1;
  });
}

interface Chunk {
  readonly pieces: Piece[];
  /** Indexes of pieces that had a space item before them. */
  readonly spaced: Set<Piece>;
}

const isMarker = (p: Piece) => /^\d{1,3}$/.test(p.text.trim());

/** Splits a row where the gap is wider than any normal word space. */
function splitRow(row: Row): Chunk[] {
  const sorted = withoutOverprint([...row.pieces].sort((a, b) => a.x - b.x));
  const chunks: Chunk[] = [];
  let right = 0;
  let space = false;
  for (const piece of sorted) {
    if (isBlank(piece)) {
      space = true;
      continue;
    }
    let chunk = chunks.at(-1);
    const first = chunk?.pieces[0];
    // A footnote number is often followed by a tab before its text.
    const afterMarker =
      !!chunk && chunk.pieces.length === 1 && !!first && isMarker(first) && first.size < row.size * 0.82;
    const gap = piece.x - right;
    if (!chunk || (gap > row.size * 0.9 && !(afterMarker && gap < row.size * 3))) {
      chunk = { pieces: [], spaced: new Set() };
      chunks.push(chunk);
    }
    if (space) chunk.spaced.add(piece);
    space = false;
    chunk.pieces.push(piece);
    right = chunk.pieces.length === 1 ? piece.x + piece.width : Math.max(right, piece.x + piece.width);
  }
  return chunks;
}

const REF_TEXT = /^[\d*†‡§][\d,\s*†‡§–-]{0,7}$/;

function weightedSize(pieces: readonly Piece[]): number {
  let chars = 0;
  let total = 0;
  for (const p of pieces) {
    chars += p.text.length;
    total += p.size * p.text.length;
  }
  return total / Math.max(1, chars);
}

/** Ends with a unit of length, so a raised 2 or 3 after it is an exponent. */
const UNIT = /(?:(?:^|[\s\d/(·×])(?:[µμn]m|mm|cm|dm|km|m|ft|yd|mi)|\d\s?in|\/s)$/;

function refs(raw: string, before: string): string {
  const mark = /^[23]$/.test(raw) && UNIT.test(before) ? SUP : REF;
  return raw.split(/[,\s]+/).filter(Boolean).map((id) => `${mark}${id}${mark}`).join('');
}

function toSegment(chunk: Chunk, row: number): Segment {
  const size = weightedSize(chunk.pieces);
  const main = chunk.pieces.filter((p) => p.size >= size * 0.85);
  const y = (main[0] ?? chunk.pieces[0])?.y ?? 0;
  const raised = (p: Piece) => p.size < size * 0.85 && p.y - y > size * 0.12 && REF_TEXT.test(p.text.trim());
  const rtl = chunk.pieces.filter((p) => p.rtl).length * 2 > chunk.pieces.length;
  const ordered = rtl ? [...chunk.pieces].reverse() : chunk.pieces;
  let text = '';
  let note: string | null = null;
  let previous: Piece | undefined;
  for (const [i, p] of ordered.entries()) {
    const sup = raised(p);
    if (sup && i === 0 && ordered.length > 1 && isMarker(p)) {
      note = p.text.trim();
      continue;
    }
    const part = sup ? refs(p.text.trim(), text) : p.text;
    const gap = previous
      ? rtl
        ? previous.x - (p.x + p.width)
        : p.x - (previous.x + previous.width)
      : 0;
    const wantsSpace = !!text && !sup && (gap > size * 0.12 || chunk.spaced.has(p));
    text += `${wantsSpace && !/\s$/.test(text) && !/^\s/.test(part) ? ' ' : ''}${part}`;
    previous = p;
  }
  return {
    row,
    x0: Math.min(...chunk.pieces.map((p) => p.x)),
    x1: Math.max(...chunk.pieces.map((p) => p.x + p.width)),
    y,
    size,
    text: text.replace(/\s+/g, ' ').trim(),
    bold: chunk.pieces.every((p) => p.bold),
    note,
  };
}

export function toSegments(pieces: readonly Piece[]): Segment[] {
  return toRows(pieces).flatMap((row, i) =>
    splitRow(row)
      .map((chunk) => toSegment(chunk, i))
      .filter((s) => s.text),
  );
}

function joinSegments(segs: Segment[]): Line {
  const sorted = [...segs].sort((a, b) => a.x0 - b.x0);
  const first = sorted[0] as Segment;
  const chars = sorted.reduce((n, s) => n + s.text.length, 0);
  return {
    text: sorted.map((s) => s.text).join(' '),
    x0: first.x0,
    x1: Math.max(...sorted.map((s) => s.x1)),
    y: first.y,
    size: sorted.reduce((n, s) => n + s.size * s.text.length, 0) / Math.max(1, chars),
    bold: sorted.every((s) => s.bold),
    note: first.note,
    segs: sorted.map((s) => ({ x: s.x0, x1: s.x1, text: s.text })),
  };
}

/** Joins the segments of one column that sit on the same baseline, top line first. */
export function toLines(segments: readonly Segment[]): Line[] {
  const groups: Segment[][] = [];
  for (const seg of [...segments].sort((a, b) => b.y - a.y)) {
    const group = groups.at(-1);
    const head = group?.[0];
    if (group && head && head.y - seg.y < Math.max(head.size, seg.size) * 0.4) group.push(seg);
    else groups.push([seg]);
  }
  return groups.map(joinSegments);
}
