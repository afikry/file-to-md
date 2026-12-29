/** convertFile: read, detect, convert, tidy, clean pictures, normalise errors. */
import { convertPdf } from './pdf/index';
import { createContext, finishMarkdown, type Converted } from './context';
import { convertDocx } from './converters/docx';
import { convertEml } from './converters/eml';
import { convertEpub } from './converters/epub';
import { convertIpynb } from './converters/ipynb';
import { convertLegacy } from './converters/legacy';
import { convertOdf } from './converters/odf';
import { convertPptx } from './converters/pptx';
import { convertRtf } from './converters/rtf';
import { convertCsv, convertSheet } from './converters/sheet';
import * as simple from './converters/simple';
import { convertZip } from './converters/zip';
import { detect, extOf } from './detect';
import { toConversionError } from './errors';
import { cleanSvg, optimizeAssets } from './images';
import { readBlob } from './text';
import {
  ConversionError,
  type Asset,
  type ConversionContext,
  type ConversionResult,
  type ConvertOptions,
  type ConvertRequest,
  type Converter,
  type FormatKind,
  type SourceFile,
} from './types';

const CONVERTERS: Readonly<Record<FormatKind, Converter>> = {
  pdf: (source, ctx) => convertPdf(source, ctx),
  docx: convertDocx,
  pptx: convertPptx,
  sheet: convertSheet,
  csv: convertCsv,
  epub: convertEpub,
  odf: convertOdf,
  rtf: convertRtf,
  html: simple.convertHtml,
  ipynb: convertIpynb,
  eml: convertEml,
  zip: convertZip,
  legacy: convertLegacy,
  image: simple.convertImage,
  markdown: simple.convertPlain,
  text: simple.convertPlain,
  json: simple.convertJson,
  code: simple.convertCode,
  media: simple.convertMedia,
  unknown: simple.convertUnknown,
};

/** Already final: user text, or an archive whose parts were tidied one by one. */
const VERBATIM: ReadonlySet<FormatKind> = new Set<FormatKind>(['markdown', 'text', 'zip']);

export async function dispatch(source: SourceFile, ctx: ConversionContext): Promise<Converted> {
  const found = await detect(source.ext, source.buffer, {
    budget: ctx.budget,
    signal: ctx.signal,
  });
  const markdown = await CONVERTERS[found.kind]({ ...source, ext: found.ext }, ctx);
  return { markdown, verbatim: VERBATIM.has(found.kind) };
}

async function cleanPictures(assets: readonly Asset[]): Promise<Asset[]> {
  return Promise.all(
    assets.map(async (a) => (a.ext === 'svg' ? { ...a, blob: await cleanSvg(a.blob) } : a)),
  );
}

async function run(file: File, options: ConvertOptions, request: ConvertRequest) {
  const { ctx, notes } = createContext({
    options: { ...options },
    signal: request.signal,
    base: request.base,
    onProgress: request.onProgress,
    onNote: request.onNote,
    dispatch,
  });
  ctx.signal.throwIfAborted();
  const buffer = await readBlob(file);
  if (!buffer.byteLength) {
    throw new ConversionError(
      'empty',
      'This file is empty (0 bytes), so there is nothing to convert.',
    );
  }
  const source = { name: file.name, ext: extOf(file.name), buffer };
  let markdown = finishMarkdown(await dispatch(source, ctx));
  let assets: readonly Asset[] = await cleanPictures(ctx.assets.list);
  if (ctx.options.compress) {
    ({ markdown, assets } = await optimizeAssets(markdown, assets, ctx));
  }
  // A stop during the last step must not be reported as success.
  ctx.signal.throwIfAborted();
  return { markdown, assets, notes: [...notes] };
}

export async function convertFile(
  file: File,
  options: ConvertOptions,
  request: ConvertRequest,
): Promise<ConversionResult> {
  const started = performance.now();
  try {
    const result = await run(file, options, request);
    return { ...result, durationMs: performance.now() - started };
  } catch (error) {
    if (request.signal.aborted) {
      throw new ConversionError('aborted', 'Conversion stopped.', { cause: error });
    }
    throw toConversionError(error, extOf(file.name));
  }
}
