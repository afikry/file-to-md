/** PDF to Markdown: reads every page, measures the document, then writes it. */
import type { PDFDocumentProxy } from 'pdfjs-dist';
import { canvasToBlob } from '../images';
import { rethrowIfAborted, yieldToUi } from '../context';
import { loadPdf } from '../libs';
import { ConversionError, type ConversionContext, type Converter } from '../types';
import { buildBlocks, type Style } from './blocks';
import { release, renderPage } from './canvas';
import { pageFigures } from './figures';
import { bodySize, headingLevels, withoutMargins } from './layout';
import { toLines } from './lines';
import type { Block, FlowItem, Placed, Segment } from './model';
import { readingOrder } from './order';
import { readPage, type PageData } from './page';
import { createNoteIds, hyphenatedWords, joinBroken, toMarkdown } from './text';

const SCANNED_CHARS = 25;
const SCAN_LONG_EDGE = 1400;

/** Orders text, pictures and tables by their position, then forms lines. */
function toFlow(segments: readonly Segment[], placed: readonly Placed[]): FlowItem[] {
  const items = [
    ...segments.map((s) => ({
      box: [s.x0, s.y - s.size * 0.2, s.x1, s.y + s.size * 0.8] as const,
      size: s.size,
      segment: s,
      placed: null,
    })),
    ...placed.map((p) => ({ box: p.box, size: 0, segment: null, placed: p })),
  ];
  return readingOrder(items).flatMap((column) => {
    const out: FlowItem[] = [];
    let run: Segment[] = [];
    const flush = () => {
      out.push(...toLines(run).map((line) => ({ kind: 'line' as const, line })));
      run = [];
    };
    for (const item of column) {
      if (item.segment) run.push(item.segment);
      else {
        flush();
        out.push(item.placed);
      }
    }
    flush();
    return out;
  });
}

async function scannedImage(data: PageData, ctx: ConversionContext): Promise<Block[]> {
  const view = data.page.getViewport({ scale: 1 });
  const scale = Math.min(3, SCAN_LONG_EDGE / Math.max(view.width, view.height));
  try {
    const { canvas } = await renderPage(data.page, scale, ctx.signal);
    const blob = await canvasToBlob(canvas, 'image/jpeg', 0.8);
    release(canvas);
    if (blob) {
      const asset = ctx.assets.add(blob, { ext: 'jpg', alt: `Scanned page ${data.number}` });
      ctx.note('Some pages are scans without a text layer; they are kept as page images.');
      return [{ kind: 'fig', text: ctx.assets.ref(asset) }];
    }
  } catch (error) {
    rethrowIfAborted(ctx);
    console.warn(error);
  }
  ctx.note(`Page ${data.number} could not be saved as a picture.`);
  return [];
}

async function pageBlocks(
  data: PageData,
  text: readonly Segment[],
  style: Style,
  ctx: ConversionContext,
  seen: Set<string>,
): Promise<Block[]> {
  const scanned = data.chars < SCANNED_CHARS && data.paint.painted;
  // A scanned page is kept whole, so its parts are not extracted a second time.
  const { placed, segments } = scanned
    ? { placed: [], segments: text }
    : await pageFigures(data, text, ctx, seen);
  const picture = scanned ? await scannedImage(data, ctx) : [];
  const blocks = buildBlocks(toFlow(segments, placed), style);
  const sideways = data.sideways.length ? [{ kind: 'p' as const, text: data.sideways.join(' ') }] : [];
  return [...picture, ...blocks, ...sideways];
}

async function readPages(doc: PDFDocumentProxy, ctx: ConversionContext): Promise<PageData[]> {
  const { OPS } = await loadPdf();
  const pages: PageData[] = [];
  for (let n = 1; n <= doc.numPages; n++) {
    rethrowIfAborted(ctx);
    ctx.progress(((n - 1) / doc.numPages) * 0.5, `Reading page ${n} of ${doc.numPages}`);
    pages.push(await readPage(await doc.getPage(n), OPS));
    await yieldToUi();
  }
  return pages;
}

async function convertDocument(doc: PDFDocumentProxy, ctx: ConversionContext): Promise<string> {
  const pages = await readPages(doc, ctx);
  const body = bodySize(pages);
  const texts = withoutMargins(pages, body);
  const levels = headingLevels(pages, body);
  const uniqueNotes = createNoteIds();
  const hyphenated = hyphenatedWords(pages.flatMap((p) => p.segments.map((s) => s.text)));
  const seen = new Set<string>();
  const all: Block[] = [];
  for (const [i, data] of pages.entries()) {
    rethrowIfAborted(ctx);
    ctx.progress(0.5 + (i / pages.length) * 0.5, `Writing page ${data.number} of ${pages.length}`);
    const [, bottom, , top] = data.box;
    const style = { body, levels, noteZone: bottom + (top - bottom) * 0.4, hyphenated };
    const blocks = await pageBlocks(data, texts[i] ?? [], style, ctx, seen);
    uniqueNotes(blocks);
    if (ctx.options.markers && pages.length > 1) all.push({ kind: 'mark', text: `<!-- Page ${data.number} -->` });
    all.push(...blocks);
    data.page.cleanup();
    await yieldToUi();
  }
  return toMarkdown(joinBroken(all, hyphenated));
}

/** pdf.js data files, copied next to the app under a versioned folder. */
function dataUrls() {
  const root = new URL(`pdfjs/${__PDFJS_VERSION__}/`, document.baseURI).href;
  return {
    cMapUrl: `${root}cmaps/`,
    cMapPacked: true,
    standardFontDataUrl: `${root}standard_fonts/`,
    wasmUrl: `${root}wasm/`,
    iccUrl: `${root}iccs/`,
  };
}

function readFailure(error: unknown): unknown {
  if (error instanceof Error && error.name === 'PasswordException') {
    return new ConversionError(
      'password',
      'This PDF is password-protected. Remove the password (or print it to a new PDF) and add it again.',
      { cause: error },
    );
  }
  return error;
}

export const convertPdf: Converter = async (source, ctx) => {
  const pdfjs = await loadPdf();
  rethrowIfAborted(ctx);
  const task = pdfjs.getDocument({
    data: new Uint8Array(source.buffer),
    ...dataUrls(),
    // The page's security policy forbids WebAssembly; pdf.js has JavaScript decoders.
    useWasm: false,
    enableXfa: false,
  });
  const stop = () => void task.destroy().catch(() => {});
  ctx.signal.addEventListener('abort', stop, { once: true });
  try {
    return await convertDocument(await task.promise, ctx);
  } catch (error) {
    rethrowIfAborted(ctx);
    throw readFailure(error);
  } finally {
    ctx.signal.removeEventListener('abort', stop);
    await task.destroy().catch(() => {});
  }
};
