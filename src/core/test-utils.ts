/** Shared by the core tests. */
import { readFile } from 'node:fs/promises';
import JSZip from 'jszip';
import { convertFile } from './convert';
import { DEFAULT_SETTINGS, type ConvertOptions } from './types';

export async function fixture(name: string): Promise<File> {
  return new File([new Uint8Array(await readFile(`tests/fixtures/${name}`))], name);
}

export const textFile = (name: string, text: string | Uint8Array<ArrayBuffer>): File =>
  new File([text], name);

export async function zipFile(name: string, entries: Record<string, string | Uint8Array>): Promise<File> {
  const zip = new JSZip();
  for (const [path, data] of Object.entries(entries)) zip.file(path, data);
  return new File([await zip.generateAsync({ type: 'arraybuffer' })], name);
}

export function convert(file: File, options: Partial<ConvertOptions> = {}, signal?: AbortSignal) {
  return convertFile(
    file,
    { ...DEFAULT_SETTINGS, ...options },
    { base: 'doc', signal: signal ?? new AbortController().signal },
  );
}

export const md = async (file: File): Promise<string> => (await convert(file)).markdown;
