import type { Line, Piece, Segment } from './model';

export function piece(text: string, x: number, y: number, over: Partial<Piece> = {}): Piece {
  const size = over.size ?? 10;
  return { text, x, y, size, width: text.length * size * 0.5, bold: false, rtl: false, ...over };
}

export function segment(text: string, y: number, over: Partial<Segment> = {}): Segment {
  return { row: y, x0: 50, x1: 50 + text.length * 5, y, size: 10, text, bold: false, note: null, ...over };
}

export function line(text: string, y: number, over: Partial<Line> = {}): Line {
  const x0 = over.x0 ?? 50;
  const x1 = over.x1 ?? x0 + text.length * 5;
  const segs = [{ x: x0, x1, text }];
  return { text, x0, x1, y, size: 10, bold: false, note: null, segs, ...over };
}
