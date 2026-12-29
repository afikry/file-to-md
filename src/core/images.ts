/** Canvas helpers, picture optimisation and SVG cleaning. */
import type { Asset, ConversionContext } from './types';
import { readBlobText } from './text';

/** Limits that every mainstream browser, phones included, can still allocate. */
const MAX_SIDE = 8192;
const MAX_AREA = 16_777_216;

const MAX_PICTURE_SIDE = 1600;
const MIN_OPTIMIZE_BYTES = 60_000;

export function canvasToBlob(
  canvas: HTMLCanvasElement,
  type = 'image/png',
  quality = 0.92,
): Promise<Blob | null> {
  return new Promise((resolve) => {
    try {
      canvas.toBlob(resolve, type, quality);
    } catch {
      resolve(null);
    }
  });
}

/** Shrinks a requested canvas size to the browser limits, keeping the aspect ratio. */
export function capCanvasSize(
  width: number,
  height: number,
): { width: number; height: number; scale: number } {
  const w = Number.isFinite(width) && width > 0 ? width : 1;
  const h = Number.isFinite(height) && height > 0 ? height : 1;
  const scale = Math.min(1, MAX_SIDE / w, MAX_SIDE / h, Math.sqrt(MAX_AREA / (w * h)));
  return {
    width: Math.max(1, Math.floor(w * scale)),
    height: Math.max(1, Math.floor(h * scale)),
    scale,
  };
}

function hasAlpha(source: HTMLCanvasElement): boolean {
  const probe = document.createElement('canvas');
  probe.width = probe.height = 48;
  const g = probe.getContext('2d');
  if (!g) return true;
  g.drawImage(source, 0, 0, 48, 48);
  const data = g.getImageData(0, 0, 48, 48).data;
  for (let i = 3; i < data.length; i += 4) if ((data[i] ?? 255) < 250) return true;
  return false;
}

async function drawScaled(blob: Blob): Promise<HTMLCanvasElement | null> {
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(blob);
  } catch {
    return null;
  }
  const k = Math.min(1, MAX_PICTURE_SIDE / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(bitmap.width * k));
  canvas.height = Math.max(1, Math.round(bitmap.height * k));
  const g = canvas.getContext('2d');
  g?.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  return g ? canvas : null;
}

/** Returns a smaller version of the picture, or the same asset when none is worth it. */
async function optimizeOne(asset: Asset): Promise<Asset> {
  const canvas = await drawScaled(asset.blob);
  if (!canvas) return asset;
  const alpha = (asset.ext === 'png' || asset.ext === 'webp') && hasAlpha(canvas);
  let best = await canvasToBlob(canvas, 'image/png');
  let ext = 'png';
  if (!alpha) {
    const jpeg = await canvasToBlob(canvas, 'image/jpeg', 0.82);
    if (jpeg && (!best || jpeg.size < best.size * 0.7)) [best, ext] = [jpeg, 'jpg'];
  }
  if (!best || best.size >= asset.blob.size * 0.95) return asset;
  return { ...asset, blob: best, ext, name: asset.name.replace(/\.[^.]+$/, `.${ext}`) };
}

export async function optimizeAssets(
  markdown: string,
  assets: readonly Asset[],
  ctx: Pick<ConversionContext, 'signal' | 'progress'>,
): Promise<{ markdown: string; assets: readonly Asset[] }> {
  const out: Asset[] = [];
  let text = markdown;
  for (const [i, asset] of assets.entries()) {
    ctx.signal.throwIfAborted();
    const eligible = /^(png|jpg|webp|bmp)$/.test(asset.ext) && asset.blob.size > MIN_OPTIMIZE_BYTES;
    if (!eligible) {
      out.push(asset);
      continue;
    }
    ctx.progress(i / assets.length, `Compressing picture ${i + 1} of ${assets.length}`);
    const next = await optimizeOne(asset);
    if (next.name !== asset.name) {
      text = text.split(`images/${asset.name})`).join(`images/${next.name})`);
    }
    out.push(next);
  }
  return { markdown: text, assets: out };
}

const UNSAFE_ELEMENTS = new Set(
  'script foreignobject iframe object embed handler listener audio video'.split(' '),
);
const SAFE_URL = /^(#|data:image\/(png|jpe?g|gif|webp|bmp)[;,])/i;

const CSS_ATTRIBUTES = new Set(
  'style fill stroke filter mask clip-path marker marker-start marker-mid marker-end cursor'.split(' '),
);

function isUnsafeAttribute(name: string, value: string): boolean {
  if (name.startsWith('on')) return true;
  const compact = Array.from(value)
    .filter((c) => c > ' ')
    .join('');
  if (name === 'href' || name === 'src') return !SAFE_URL.test(compact);
  // CSS escapes such as u\72l( would hide a reference from the checks below.
  if (CSS_ATTRIBUTES.has(name) && value.includes('\\')) return true;
  return /(javascript|vbscript):|@import|image-set\(|url\((?!['"]?(#|data:image\/))/i.test(compact);
}

function isUnsafeElement(el: Element): boolean {
  const name = el.localName.toLowerCase();
  if (UNSAFE_ELEMENTS.has(name)) return true;
  if (name === 'style') return /@import|url\((?!['"]?#)|javascript:|\\/i.test(el.textContent ?? '');
  // Animations can write a script URL into an href after load.
  return /href/i.test(el.getAttribute('attributeName') ?? '');
}

/** Removes scripts, event handlers and outside references from an SVG picture. */
export async function cleanSvg(blob: Blob): Promise<Blob> {
  const source = await readBlobText(blob);
  const doc = new DOMParser().parseFromString(source, 'image/svg+xml');
  const root = doc.documentElement;
  const broken = doc.getElementsByTagName('parsererror').length > 0;
  if (broken || root.localName !== 'svg') {
    return new Blob(['<svg xmlns="http://www.w3.org/2000/svg"/>'], { type: 'image/svg+xml' });
  }
  for (const el of [root, ...Array.from(root.getElementsByTagName('*'))]) {
    if (el !== root && isUnsafeElement(el)) {
      el.remove();
      continue;
    }
    for (const attr of Array.from(el.attributes)) {
      if (isUnsafeAttribute(attr.localName.toLowerCase(), attr.value)) el.removeAttributeNode(attr);
    }
  }
  return new Blob([new XMLSerializer().serializeToString(root)], { type: 'image/svg+xml' });
}
