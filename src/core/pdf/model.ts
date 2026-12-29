/** Plain data passed between the PDF stages. Coordinates are "frame" units: y grows upwards. */

/** [x0, y0, x1, y1] with x0 <= x1 and y0 <= y1. */
export type Box = readonly [number, number, number, number];

/** A PDF affine matrix [a, b, c, d, e, f]. */
export type Matrix = readonly [number, number, number, number, number, number];

/** One run of text, already placed in frame coordinates. */
export interface Piece {
  readonly text: string;
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly size: number;
  readonly bold: boolean;
  readonly rtl: boolean;
}

/** Text on one baseline with no wide gap inside it. */
export interface Segment {
  /** Pieces of one visual row share this number. */
  readonly row: number;
  readonly x0: number;
  readonly x1: number;
  readonly y: number;
  readonly size: number;
  readonly text: string;
  readonly bold: boolean;
  /** Footnote number when the segment starts a footnote definition. */
  readonly note: string | null;
}

export interface Line {
  readonly text: string;
  readonly x0: number;
  readonly x1: number;
  readonly y: number;
  readonly size: number;
  readonly bold: boolean;
  readonly note: string | null;
  readonly segs: readonly { readonly x: number; readonly x1: number; readonly text: string }[];
}

/** A picture or ruled table placed on the page; markdown is ready to print. */
export interface Placed {
  readonly kind: 'fig' | 'tbl';
  readonly box: Box;
  readonly markdown: string;
}

export type FlowItem = { readonly kind: 'line'; readonly line: Line } | Placed;

export type BlockKind = 'p' | 'h' | 'li' | 'tbl' | 'fig' | 'cap' | 'mark' | 'note';

export interface Block {
  readonly kind: BlockKind;
  /** Raw document text for p, h, li, cap and note; Markdown for the others. */
  text: string;
  /** Heading level, for "h". */
  readonly level?: number;
  /** Footnote number, for "note". */
  id?: string;
}

/** Marks a footnote reference inside raw text; survives escaping. */
export const REF = '\u0001';
/** Marks a reference whose id is already unique within the document. */
export const DOC_REF = '\u0002';
/** Marks a raised character that is not a footnote reference. */
export const SUP = '\u0003';
