/** ZIP access with limits counted on the bytes actually produced, not the declared sizes. */
import type JSZip from 'jszip';
import { loadJszip } from './libs';
import { MIME } from './formats';
import { ConversionError, type InflateBudget } from './types';
import { tag, tags, xml } from './xml';

export const MAX_TOTAL_BYTES = 1024 ** 3;
export const MAX_ENTRY_BYTES = 512 * 1024 ** 2;
export const MAX_ENTRIES = 10_000;
export const MAX_ARCHIVE_FILES = 80;

const tooBig = () =>
  new ConversionError(
    'archive-limit',
    'This archive expands to more data than can safely be converted in a browser.',
  );

export function createBudget(limit = MAX_TOTAL_BYTES): InflateBudget {
  let used = 0;
  return {
    consume(bytes) {
      used += bytes;
      if (used > limit) throw tooBig();
    },
  };
}

interface ChunkStream {
  on(event: 'data', fn: (chunk: Uint8Array) => void): ChunkStream;
  on(event: 'error', fn: (error: Error) => void): ChunkStream;
  on(event: 'end', fn: () => void): ChunkStream;
  pause(): ChunkStream;
  resume(): ChunkStream;
}

export interface ZipLimits {
  readonly budget: InflateBudget;
  readonly signal: AbortSignal;
  readonly maxEntryBytes?: number;
}

export interface Archive {
  /** Paths of files (not folders). */
  readonly names: readonly string[];
  has(name: string): boolean;
  bytes(name: string): Promise<Uint8Array<ArrayBuffer> | null>;
  text(name: string): Promise<string | null>;
  blob(name: string): Promise<Blob | null>;
  /** Inflates everything once, for libraries that unzip on their own. */
  preflight(): Promise<void>;
}

function inflate(
  entry: JSZip.JSZipObject,
  keep: boolean,
  count: (bytes: number) => void,
): Promise<Uint8Array<ArrayBuffer>> {
  const source = entry as unknown as { internalStream(type: 'uint8array'): ChunkStream };
  return new Promise((resolve, reject) => {
    const chunks: Uint8Array[] = [];
    let size = 0;
    const stream = source.internalStream('uint8array');
    stream
      .on('data', (chunk) => {
        try {
          size += chunk.length;
          count(chunk.length);
          if (keep) chunks.push(chunk);
        } catch (error) {
          stream.pause();
          chunks.length = 0;
          reject(error);
        }
      })
      .on('error', reject)
      .on('end', () => {
        const out = new Uint8Array(keep ? size : 0);
        let at = 0;
        for (const chunk of chunks) {
          out.set(chunk, at);
          at += chunk.length;
        }
        resolve(out);
      })
      .resume();
  });
}

export async function openZip(buffer: ArrayBuffer, limits: ZipLimits): Promise<Archive> {
  const Jszip = await loadJszip();
  const zip = await Jszip.loadAsync(buffer);
  const all = Object.keys(zip.files);
  if (all.length > MAX_ENTRIES) {
    throw new ConversionError('archive-limit', 'This archive has too many entries to convert.');
  }
  const names = all.filter((n) => !zip.files[n]?.dir);
  const counted = new Set<string>();
  const maxEntry = limits.maxEntryBytes ?? MAX_ENTRY_BYTES;
  const find = (name: string) => (Object.hasOwn(zip.files, name) ? zip.file(name) : null);

  const read = async (name: string, keep: boolean) => {
    const entry = find(name);
    if (!entry) return null;
    limits.signal.throwIfAborted();
    let size = 0;
    const fresh = !counted.has(name);
    const out = await inflate(entry, keep, (bytes) => {
      limits.signal.throwIfAborted();
      size += bytes;
      if (size > maxEntry) throw tooBig();
      if (fresh) limits.budget.consume(bytes);
    });
    counted.add(name);
    return out;
  };

  return {
    names,
    has: (name) => find(name) !== null,
    bytes: (name) => read(name, true),
    async text(name) {
      const data = await read(name, true);
      return data ? new TextDecoder().decode(data) : null;
    },
    async blob(name) {
      const data = await read(name, true);
      const ext = /\.([a-z0-9]+)$/i.exec(name)?.[1]?.toLowerCase() ?? '';
      return data ? new Blob([data], { type: MIME.get(ext) ?? '' }) : null;
    },
    async preflight() {
      for (const name of names) await read(name, false);
    },
  };
}

/** Resolves a reference relative to the file it appears in, inside an archive. */
export function resolvePath(base: string, relative: string): string {
  const rel = relative.split(/[?#]/)[0] ?? '';
  const out = rel.startsWith('/') ? [] : base.split('/').slice(0, -1);
  for (const part of rel.split('/')) {
    if (part === '..') out.pop();
    else if (part && part !== '.') out.push(part);
  }
  return out.join('/');
}

export interface Relationship {
  readonly target: string;
  readonly type: string;
  readonly external: boolean;
}

export async function rels(zip: Archive, path: string): Promise<Map<string, Relationship>> {
  const source = await zip.text(path.replace(/([^/]+)$/, '_rels/$1.rels'));
  const out = new Map<string, Relationship>();
  if (!source) return out;
  for (const r of tags(xml(source), 'Relationship')) {
    out.set(r.getAttribute('Id') ?? '', {
      target: resolvePath(path, r.getAttribute('Target') ?? ''),
      type: r.getAttribute('Type') ?? '',
      external: r.getAttribute('TargetMode') === 'External',
    });
  }
  return out;
}

export async function coreTitle(zip: Archive): Promise<string> {
  const source = await zip.text('docProps/core.xml');
  return source ? (tag(xml(source), 'title')?.textContent ?? '').trim() : '';
}
