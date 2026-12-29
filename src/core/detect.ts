/** Works out what a file is from its extension, corrected by its first bytes. */
import { CODE, MIME } from './formats';
import { decodeText } from './text';
import { ConversionError, type FormatKind } from './types';
import { openZip, type ZipLimits } from './zip';

function byExtension(): Map<string, FormatKind> {
  const map = new Map<string, FormatKind>();
  const add = (kind: FormatKind, list: string) =>
    list.split(' ').forEach((ext) => map.set(ext, kind));
  add('pdf', 'pdf');
  add('docx', 'docx docm dotx dotm');
  add('pptx', 'pptx pptm ppsx potx');
  add('sheet', 'xlsx xlsm xls xlsb ods fods numbers');
  add('csv', 'csv tsv');
  add('epub', 'epub');
  add('odf', 'odt ott odp otp');
  add('html', 'html htm xhtml shtml');
  add('rtf', 'rtf');
  add('ipynb', 'ipynb');
  add('eml', 'eml');
  add('zip', 'zip');
  add('legacy', 'doc ppt wps');
  add('markdown', 'md markdown mdx');
  add('text', 'txt text log');
  add('json', 'json geojson');
  add('media', 'mp3 wav m4a mp4 mov avi mkv webm ogg flac');
  for (const ext of MIME.keys()) map.set(ext, 'image');
  for (const ext of CODE.keys()) if (!map.has(ext)) map.set(ext, 'code');
  return map;
}

export const KIND_OF: ReadonlyMap<string, FormatKind> = byExtension();

export function extOf(name: string): string {
  const file = name.split('/').pop() ?? '';
  const ext = /\.([a-z0-9]+)$/i.exec(file)?.[1];
  if (ext) return ext.toLowerCase();
  return /^(dockerfile|makefile)$/i.test(file) ? file.toLowerCase() : '';
}

export interface Detected {
  readonly kind: FormatKind;
  readonly ext: string;
}

const OLE = '\xd0\xcf\x11\xe0\xa1\xb1\x1a\xe1';

const head = (buffer: ArrayBuffer, length: number) =>
  String.fromCharCode(...new Uint8Array(buffer, 0, Math.min(length, buffer.byteLength)));

/** UTF-16 "EncryptedPackage", the stream that holds a password-protected OOXML file. */
function isEncryptedOffice(buffer: ArrayBuffer): boolean {
  const name = Array.from('EncryptedPackage', (c) => `${c}\0`).join('');
  return new TextDecoder('latin1').decode(buffer).includes(name);
}

function imageExt(hd: string): string {
  if (hd.startsWith('\x89PNG')) return 'png';
  if (hd.startsWith('\xff\xd8\xff')) return 'jpg';
  if (hd.startsWith('GIF8')) return 'gif';
  if (hd.startsWith('RIFF') && hd.slice(8, 12) === 'WEBP') return 'webp';
  if (/^BM[\s\S]{4}\0\0\0\0/.test(hd)) return 'bmp';
  return '';
}

async function zipKind(buffer: ArrayBuffer, limits: ZipLimits): Promise<FormatKind> {
  const zip = await openZip(buffer, limits);
  if (zip.has('word/document.xml')) return 'docx';
  if (zip.has('ppt/presentation.xml')) return 'pptx';
  if (zip.has('xl/workbook.xml')) return 'sheet';
  if (zip.has('META-INF/container.xml') && zip.has('mimetype')) return 'epub';
  if (zip.has('content.xml')) return 'odf';
  return 'zip';
}

function looksLikeText(buffer: ArrayBuffer): boolean {
  const bytes = new Uint8Array(buffer, 0, Math.min(4096, buffer.byteLength));
  if ((bytes[0] === 0xff && bytes[1] === 0xfe) || (bytes[0] === 0xfe && bytes[1] === 0xff)) {
    return true;
  }
  return bytes.filter((b) => b < 9).length < bytes.length * 0.01;
}

const looksLikeHtml = (buffer: ArrayBuffer) =>
  /^\s*(<!doctype html|<html)/i.test(decodeText(buffer.slice(0, 512)));

async function sniff(
  ext: string,
  known: FormatKind | undefined,
  buffer: ArrayBuffer,
  limits: ZipLimits,
): Promise<Detected> {
  const hd = head(buffer, 16);
  if (hd.startsWith('%PDF')) return { kind: 'pdf', ext: 'pdf' };
  if (hd.startsWith('PK\x03\x04')) return { kind: await zipKind(buffer, limits), ext };
  const image = imageExt(hd);
  if (image) return { kind: 'image', ext: image };
  if (hd.startsWith('{\\rtf')) return { kind: 'rtf', ext };
  if (known === 'zip') return { kind: known, ext };
  if (hd.startsWith(OLE)) return { kind: 'legacy', ext };
  if (looksLikeText(buffer)) {
    if (looksLikeHtml(buffer)) return { kind: 'html', ext };
    return { kind: known ?? 'text', ext };
  }
  return { kind: known ?? 'unknown', ext };
}

export async function detect(
  ext: string,
  buffer: ArrayBuffer,
  limits: ZipLimits,
): Promise<Detected> {
  const known = KIND_OF.get(ext);
  // Old Office names are often used for RTF, HTML or newer ZIP-based files.
  if (!known || known === 'zip' || known === 'legacy') return sniff(ext, known, buffer, limits);
  if ((known === 'docx' || known === 'pptx') && head(buffer, 8) === OLE) {
    if (isEncryptedOffice(buffer)) {
      throw new ConversionError(
        'password',
        'This file is password-protected. Remove the password and add it again.',
      );
    }
    return { kind: 'legacy', ext };
  }
  return { kind: known, ext };
}
