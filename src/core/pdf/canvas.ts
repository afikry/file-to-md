/** Rendering pages and turning PDF image objects into picture files. */
import type { PDFPageProxy } from 'pdfjs-dist';
import { capCanvasSize, canvasToBlob } from '../images';
import { transformBox } from './geometry';
import type { Box, Matrix } from './model';

function createCanvas(width: number, height: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('This browser could not create a canvas.');
  return [canvas, context];
}

/** Frees the pixel memory at once instead of waiting for garbage collection. */
export function release(canvas: HTMLCanvasElement): void {
  canvas.width = canvas.height = 0;
}

export interface Rendered {
  readonly canvas: HTMLCanvasElement;
  /** Maps PDF user space to canvas pixels. */
  readonly transform: Matrix;
}

export async function renderPage(page: PDFPageProxy, wantedScale: number, signal: AbortSignal): Promise<Rendered> {
  signal.throwIfAborted();
  const base = page.getViewport({ scale: 1 });
  const cap = capCanvasSize(base.width * wantedScale, base.height * wantedScale);
  const viewport = page.getViewport({ scale: wantedScale * cap.scale });
  const [canvas] = createCanvas(cap.width, cap.height);
  // The "print" intent does not wait for animation frames, which stop in hidden tabs.
  const task = page.render({ canvas, viewport, intent: 'print', background: '#fff' });
  const cancel = () => task.cancel();
  signal.addEventListener('abort', cancel, { once: true });
  try {
    await task.promise;
  } catch (error) {
    release(canvas);
    signal.throwIfAborted();
    throw error;
  } finally {
    signal.removeEventListener('abort', cancel);
  }
  return { canvas, transform: viewport.transform as unknown as Matrix };
}

/** Cuts an area given in PDF user space out of a rendered page. */
export async function crop({ canvas, transform }: Rendered, area: Box): Promise<Blob | null> {
  const [x0, y0, x1, y1] = transformBox(transform, area);
  const x = Math.max(0, x0);
  const y = Math.max(0, y0);
  const w = Math.round(Math.min(canvas.width, x1) - x);
  const h = Math.round(Math.min(canvas.height, y1) - y);
  if (w < 1 || h < 1) return null;
  const [out, context] = createCanvas(w, h);
  context.drawImage(canvas, x, y, w, h, 0, 0, w, h);
  const blob = await canvasToBlob(out, 'image/png');
  release(out);
  return blob;
}

/** pdf.js ImageKind values. */
const GRAY_1BPP = 1;
const RGB_24BPP = 2;
const RGBA_32BPP = 3;

/** Expands raw pdf.js pixel data to RGBA. Returns null for data it cannot read. */
export function toRgba(data: Uint8Array | Uint8ClampedArray, kind: number, width: number, height: number) {
  const out = new Uint8ClampedArray(width * height * 4);
  if (kind === RGBA_32BPP) out.set(data.subarray(0, out.length));
  else if (kind === RGB_24BPP) {
    for (let i = 0, j = 0; j < out.length; i += 3, j += 4) {
      out[j] = data[i] ?? 0;
      out[j + 1] = data[i + 1] ?? 0;
      out[j + 2] = data[i + 2] ?? 0;
      out[j + 3] = 255;
    }
  } else if (kind === GRAY_1BPP) {
    const stride = (width + 7) >> 3;
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const bit = ((data[y * stride + (x >> 3)] ?? 0) >> (7 - (x & 7))) & 1;
        const j = (y * width + x) * 4;
        out[j] = out[j + 1] = out[j + 2] = bit ? 255 : 0;
        out[j + 3] = 255;
      }
    }
  } else return null;
  return out;
}

/** A fingerprint of every pixel, so only identical pictures count as repeats. */
export function pixelHash(pixels: Uint8ClampedArray, width: number, height: number): string {
  const words = new Uint32Array(pixels.buffer, pixels.byteOffset, pixels.length >> 2);
  let a = 0x811c9dc5;
  let b = 0x1000193;
  for (let i = 0; i < words.length; i++) {
    const word = words[i] as number;
    a = Math.imul(a ^ word, 0x01000193);
    b = Math.imul(b ^ ((word << 13) | (word >>> 19)), 0x5bd1e995) ^ (b >>> 15);
  }
  return `${width}x${height}:${(a >>> 0).toString(16)}:${(b >>> 0).toString(16)}`;
}

interface ImageObject {
  readonly width?: number;
  readonly height?: number;
  readonly kind?: number;
  readonly data?: Uint8Array | Uint8ClampedArray | null;
  readonly bitmap?: CanvasImageSource & { readonly width: number; readonly height: number };
}

const MAX_PIXELS = 4e7;

function draw(image: ImageObject): HTMLCanvasElement | null {
  const width = image.bitmap?.width ?? image.width ?? 0;
  const height = image.bitmap?.height ?? image.height ?? 0;
  if (!width || !height || width * height > MAX_PIXELS) return null;
  if (image.bitmap) {
    const size = capCanvasSize(width, height);
    const [canvas, context] = createCanvas(size.width, size.height);
    context.drawImage(image.bitmap, 0, 0, size.width, size.height);
    return canvas;
  }
  const rgba = image.data && toRgba(image.data, image.kind ?? 0, width, height);
  if (!rgba || capCanvasSize(width, height).scale < 1) return null;
  const [canvas, context] = createCanvas(width, height);
  context.putImageData(new ImageData(rgba, width, height), 0, 0);
  return canvas;
}

export interface Picture {
  readonly blob: Blob;
  readonly ext: 'png' | 'jpg';
}

function isOpaque(pixels: Uint8ClampedArray): boolean {
  for (let i = 3; i < pixels.length; i += 4) if ((pixels[i] as number) < 255) return false;
  return true;
}

/**
 * Encodes an image object. Returns "repeat" when the same pixels are already in
 * `seen`, and null when the object cannot be read.
 */
export async function encodeImage(object: unknown, seen: Set<string>): Promise<Picture | 'repeat' | null> {
  if (!object || typeof object !== 'object') return null;
  const canvas = draw(object as ImageObject);
  if (!canvas) return null;
  try {
    const pixels = canvas.getContext('2d')?.getImageData(0, 0, canvas.width, canvas.height).data;
    if (!pixels) return null;
    const key = pixelHash(pixels, canvas.width, canvas.height);
    if (seen.has(key)) return 'repeat';
    const photo = canvas.width * canvas.height > 250_000 && isOpaque(pixels);
    const blob = await canvasToBlob(canvas, photo ? 'image/jpeg' : 'image/png', 0.9);
    if (!blob) return null;
    seen.add(key);
    return { blob, ext: photo ? 'jpg' : 'png' };
  } finally {
    release(canvas);
  }
}
