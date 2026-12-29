/** Pictures, drawn charts and ruled tables of one page. */
import type { ConversionContext } from '../types';
import { rethrowIfAborted } from '../context';
import { pageObject } from './adapter';
import { crop, encodeImage, release, renderPage, type Rendered } from './canvas';
import { area, height, inBox, invert, overlap, regions, transformBox, union, width } from './geometry';
import type { Box, Placed, Segment } from './model';
import type { PageData } from './page';
import { regionTable } from './tables';

export interface Figures {
  readonly placed: Placed[];
  /** Page segments that no table or chart has taken over. */
  readonly segments: Segment[];
}

async function addPictures(data: PageData, ctx: ConversionContext, seen: Set<string>, placed: Placed[]) {
  for (const image of data.paint.images) {
    rethrowIfAborted(ctx);
    const box = transformBox(data.frame, image.box);
    if ((width(box) < 40 && height(box) < 40) || area(box) < 2000) continue;
    try {
      const object = image.id ? await pageObject(data.page, image.id, ctx.signal) : image.inline;
      const picture = await encodeImage(object, seen);
      if (picture === 'repeat') continue;
      if (!picture) {
        ctx.note(`A picture on page ${data.number} could not be read.`);
        continue;
      }
      const asset = ctx.assets.add(picture.blob, { ext: picture.ext, alt: `Figure on page ${data.number}` });
      placed.push({ kind: 'fig', box, markdown: ctx.assets.ref(asset) });
    } catch (error) {
      rethrowIfAborted(ctx);
      console.warn(error);
      ctx.note(`A picture on page ${data.number} could not be read.`);
    }
  }
}

const CAPTION_START = /^(fig|figure|chart|graph|table|source|note|exhibit)\b/i;

/** Short labels around a chart belong to its picture, not to the text. */
function isLabel(text: string): boolean {
  if (text.length > 48 || CAPTION_START.test(text)) return false;
  if (/^[\d\s.,%$€£¥+\-–()/:]+$/.test(text)) return true;
  const words = text.split(/\s+/);
  if (/[.!?]$/.test(text) && words.length > 1) return false;
  return words.length <= 4 || words.every((w) => w.length <= 5);
}

function touches(s: Segment, r: Box): boolean {
  return s.x1 >= r[0] - 20 && s.x0 <= r[2] + 20 && s.y + s.size >= r[1] - 20 && s.y <= r[3] + 20;
}

interface Drawing {
  readonly box: Box;
  readonly rest: Segment[];
}

/** Grows a chart area over its labels and removes them from the text. */
function absorbLabels(region: Box, segments: readonly Segment[]): Drawing {
  let box = region;
  const rest: Segment[] = [];
  for (const s of segments) {
    if (inBox(s, region)) continue;
    if (isLabel(s.text) && touches(s, box)) box = union(box, [s.x0, s.y - 3, s.x1, s.y + s.size]);
    else rest.push(s);
  }
  return { box, rest };
}

async function addDrawings(data: PageData, ctx: ConversionContext, placed: Placed[], areas: Box[]) {
  let rendered: Rendered | null = null;
  const pad = 3;
  try {
    for (const box of areas) {
      rethrowIfAborted(ctx);
      try {
        rendered ??= await renderPage(data.page, 2, ctx.signal);
        const [x0, y0, x1, y1] = transformBox(invert(data.frame), box);
        const blob = await crop(rendered, [x0 - pad, y0 - pad, x1 + pad, y1 + pad]);
        if (!blob) continue;
        const asset = ctx.assets.add(blob, { ext: 'png', alt: `Figure on page ${data.number}` });
        placed.push({ kind: 'fig', box, markdown: ctx.assets.ref(asset) });
      } catch (error) {
        rethrowIfAborted(ctx);
        console.warn(error);
        ctx.note(`A chart on page ${data.number} could not be saved as a picture.`);
      }
    }
  } finally {
    if (rendered) release(rendered.canvas);
  }
}

export async function pageFigures(
  data: PageData,
  text: readonly Segment[],
  ctx: ConversionContext,
  seen: Set<string>,
): Promise<Figures> {
  const placed: Placed[] = [];
  await addPictures(data, ctx, seen, placed);
  let segments = [...text];
  const drawings: Box[] = [];
  const paths = data.paint.paths.map((b) => transformBox(data.frame, b));
  for (const region of regions(paths, data.box)) {
    if (placed.some((p) => overlap(p.box, region) > 0.5)) continue;
    const inside = segments.filter((s) => inBox(s, region));
    const density = inside.reduce((n, s) => n + s.text.length, 0) / (area(region) / 1000);
    const table = density > 2.5 ? regionTable(data.pieces, region, paths) : null;
    if (table) {
      placed.push({ kind: 'tbl', box: region, markdown: table });
      segments = segments.filter((s) => !inBox(s, region));
    } else if (density <= 2.5 && ctx.options.vector && area(region) >= 0.02 * area(data.box)) {
      const drawing = absorbLabels(region, segments);
      drawings.push(drawing.box);
      segments = drawing.rest;
    }
  }
  await addDrawings(data, ctx, placed, drawings);
  return { placed, segments };
}
