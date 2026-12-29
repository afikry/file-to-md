/** The only file that reads pdf.js operator lists, text items and page objects. */
import type { PDFPageProxy } from 'pdfjs-dist';
import { applyMatrix, IDENTITY, multiply, transformBox } from './geometry';
import type { Box, Matrix, Piece } from './model';

type Ops = typeof import('pdfjs-dist').OPS;

export interface OperatorList {
  readonly fnArray: readonly number[];
  readonly argsArray: readonly unknown[];
}

export interface ImageRef {
  /** Object id, or null for an inline image carried in the operator list. */
  readonly id: string | null;
  readonly inline: unknown;
  readonly box: Box;
}

export interface Paint {
  readonly images: ImageRef[];
  /** Bounding boxes of filled or stroked paths. */
  readonly paths: Box[];
  /** True when anything visible besides text is drawn. */
  painted: boolean;
}

const MAX_PATHS = 4000;

const isMatrix = (v: unknown): v is Matrix =>
  !!v && typeof v === 'object' && (v as ArrayLike<number>).length === 6;

const UNIT: Box = [0, 0, 1, 1];

function addPath(args: unknown, ctm: Matrix, ops: Ops, paint: Paint): void {
  // pdf.js 6: [paintOp, [pathData | null], [minX, minY, maxX, maxY] | null]
  const [paintOp, , bounds] = args as [number, unknown, ArrayLike<number> | null];
  if (paintOp === ops.endPath || !bounds) return; // a clipping path paints nothing
  const box: Box = [bounds[0] ?? NaN, bounds[1] ?? NaN, bounds[2] ?? NaN, bounds[3] ?? NaN];
  if (!box.every(Number.isFinite)) return;
  paint.painted = true;
  if (paint.paths.length < MAX_PATHS) paint.paths.push(transformBox(ctm, box));
}

/** Collects where pictures and paths land on the page, in PDF user space. */
export function scanOperators({ fnArray, argsArray }: OperatorList, ops: Ops): Paint {
  const paint: Paint = { images: [], paths: [], painted: false };
  const stack: Matrix[] = [];
  let ctm: Matrix = IDENTITY;
  const image = (id: string | null, inline: unknown, matrix: Matrix) => {
    paint.painted = true;
    paint.images.push({ id, inline, box: transformBox(matrix, UNIT) });
  };
  fnArray.forEach((fn, i) => {
    const args = argsArray[i] as unknown[];
    if (fn === ops.save) stack.push(ctm);
    else if (fn === ops.restore) ctm = stack.pop() ?? IDENTITY;
    else if (fn === ops.transform) ctm = multiply(ctm, args as unknown as Matrix);
    else if (fn === ops.paintFormXObjectBegin) {
      stack.push(ctm);
      if (isMatrix(args?.[0])) ctm = multiply(ctm, args[0]);
    } else if (fn === ops.paintFormXObjectEnd) ctm = stack.pop() ?? ctm;
    else if (fn === ops.constructPath) addPath(args, ctm, ops, paint);
    else if (fn === ops.paintImageXObject) image(args[0] as string, null, ctm);
    else if (fn === ops.paintInlineImageXObject) image(null, args[0], ctm);
    else if (fn === ops.paintImageXObjectRepeat) {
      const [id, a, d, at] = args as [string, number, number, ArrayLike<number>];
      image(id, null, multiply(ctm, [a, 0, 0, d, at[0] ?? 0, at[1] ?? 0]));
    } else if (
      fn === ops.paintImageMaskXObject ||
      fn === ops.paintImageMaskXObjectGroup ||
      fn === ops.paintImageMaskXObjectRepeat ||
      fn === ops.paintInlineImageXObjectGroup ||
      fn === ops.shadingFill
    ) {
      paint.painted = true;
    }
  });
  return paint;
}

export interface TextItemLike {
  readonly str: string;
  readonly transform: readonly number[];
  readonly width: number;
  readonly height: number;
  readonly fontName: string;
  readonly dir: string;
}

export interface FramedText {
  /** Text running in the page's main direction. */
  readonly pieces: Piece[];
  /** Watermarks, axis titles and other text at another angle. */
  readonly sideways: string[];
  /** Maps PDF user space to upright coordinates with y growing upwards. */
  readonly frame: Matrix;
}

const QUARTERS: readonly Matrix[] = [
  IDENTITY,
  [0, -1, 1, 0, 0, 0],
  [-1, 0, 0, -1, 0, 0],
  [0, 1, -1, 0, 0, 0],
];

/** Angle of an item's baseline in quarter turns (0 to 3), or -1 when slanted. */
function quarterOf(item: TextItemLike, upright: Matrix): number {
  const [a = 1, b = 0] = item.transform;
  const dx = upright[0] * a + upright[2] * b;
  const dy = upright[1] * a + upright[3] * b;
  const turns = Math.atan2(dy, dx) / (Math.PI / 2);
  return Math.abs(turns - Math.round(turns)) > 0.1 ? -1 : (Math.round(turns) + 4) % 4;
}

/** NFKC would turn "m²" into "m2", so superscript digits are left alone. */
const normalise = (s: string) =>
  s
    .split(/([\u00b2\u00b3\u00b9\u2070\u2074-\u2079]+)/)
    .map((part, i) => (i % 2 ? part : part.normalize('NFKC')))
    .join('');

/** Text is compared and printed without control characters, which mark footnotes. */
const clean = (s: string) =>
  normalise(s)
    .replace(/[\p{Cc}\s]+/gu, ' ')
    // Office exports draw list bullets with private-use symbol font codes.
    .replace(/^ ?\p{Co} ?$/u, '•');

/**
 * Places text in an upright frame. `view` is the viewport transform at scale 1,
 * which already accounts for the page's rotation and crop box.
 */
export function frameText(
  items: readonly TextItemLike[],
  view: Matrix,
  viewHeight: number,
  isBold: (fontName: string) => boolean,
): FramedText {
  const upright = multiply([1, 0, 0, -1, 0, viewHeight], view);
  const chars = [0, 0, 0, 0];
  const quarters = items.map((item) => quarterOf(item, upright));
  items.forEach((item, i) => {
    const q = quarters[i] ?? -1;
    if (q >= 0) chars[q] = (chars[q] ?? 0) + item.str.trim().length;
  });
  const main = chars.indexOf(Math.max(...chars));
  const frame = multiply(QUARTERS[main] ?? IDENTITY, upright);
  const scale = Math.hypot(frame[0], frame[1]);
  const pieces: Piece[] = [];
  const sideways: string[] = [];
  items.forEach((item, i) => {
    const text = clean(item.str);
    if (quarters[i] !== main) {
      if (text.trim()) sideways.push(text.trim());
      return;
    }
    const [, , c = 0, d = 0, e = 0, f = 0] = item.transform;
    const [x, y] = applyMatrix(frame, e, f);
    const size = (Math.hypot(c, d) || item.height || 10) * scale;
    const width = item.width * scale;
    pieces.push({ text, x, y, width, size, bold: isBold(item.fontName), rtl: item.dir === 'rtl' });
  });
  return { pieces, sideways, frame };
}

export async function textItems(page: PDFPageProxy): Promise<TextItemLike[]> {
  const content = await page.getTextContent();
  return content.items.flatMap((item) => ('str' in item ? [item as TextItemLike] : []));
}

/** Font weight is only known after the operator list has loaded the fonts. */
export function boldFonts(page: PDFPageProxy): (fontName: string) => boolean {
  const known = new Map<string, boolean>();
  return (fontName) => {
    let bold = known.get(fontName);
    if (bold === undefined) {
      const font = page.commonObjs.has(fontName)
        ? (page.commonObjs.get(fontName) as { bold?: boolean; black?: boolean; name?: string } | null)
        : null;
      bold = !!font && (!!font.bold || !!font.black || /bold|black|heavy|demi/i.test(font.name ?? ''));
      known.set(fontName, bold);
    }
    return bold;
  };
}

const OBJECT_TIMEOUT_MS = 8000;

/** Waits for an image object; null when it never arrives. Rejects when stopped. */
export function pageObject(page: PDFPageProxy, id: string, signal: AbortSignal): Promise<unknown> {
  const store = id.startsWith('g_') ? page.commonObjs : page.objs;
  return new Promise((resolve, reject) => {
    signal.throwIfAborted();
    const finish = (value: unknown) => {
      clearTimeout(timer);
      signal.removeEventListener('abort', stop);
      resolve(value);
    };
    const stop = () => {
      clearTimeout(timer);
      reject(signal.reason);
    };
    const timer = setTimeout(() => finish(null), OBJECT_TIMEOUT_MS);
    signal.addEventListener('abort', stop, { once: true });
    store.get(id, finish);
  });
}
