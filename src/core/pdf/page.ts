/** Reads one page: its text, where it draws, and the data later passes need. */
import type { PDFPageProxy } from 'pdfjs-dist';
import { boldFonts, frameText, scanOperators, textItems, type Paint } from './adapter';
import { transformBox } from './geometry';
import { toSegments } from './lines';
import type { Box, Matrix, Piece, Segment } from './model';

export interface PageData {
  readonly number: number;
  readonly page: PDFPageProxy;
  /** Page bounds in the upright frame. */
  readonly box: Box;
  readonly frame: Matrix;
  readonly pieces: readonly Piece[];
  readonly segments: readonly Segment[];
  readonly sideways: readonly string[];
  readonly paint: Paint;
  readonly chars: number;
}

export async function readPage(
  page: PDFPageProxy,
  ops: typeof import('pdfjs-dist').OPS,
): Promise<PageData> {
  const items = await textItems(page);
  const operators = await page.getOperatorList();
  const viewport = page.getViewport({ scale: 1 });
  const view = viewport.transform as unknown as Matrix;
  const { pieces, sideways, frame } = frameText(items, view, viewport.height, boldFonts(page));
  const segments = toSegments(pieces);
  return {
    number: page.pageNumber,
    page,
    box: transformBox(frame, page.view as unknown as Box),
    frame,
    pieces,
    segments,
    sideways,
    paint: scanOperators(operators, ops),
    chars: segments.reduce((n, s) => n + s.text.length, 0) + sideways.join('').length,
  };
}
