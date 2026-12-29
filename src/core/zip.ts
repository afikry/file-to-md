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

const damaged = () =>
  new ConversionError('damaged', 'This file is damaged or was built to mislead: its contents do not match its index.');

const INFLATE_CHUNK = 16 * 1024;

/** Inflates exactly these bytes; a stream that ends early or late is an error. */
async function inflateStrict(data: Uint8Array<ArrayBuffer>, count: (bytes: number) => void) {
  const stream = new DecompressionStream('deflate-raw');
  const writer = stream.writable.getWriter();
  const reader = stream.readable.getReader();
  // Small pieces bound how much output can pile up before it is counted.
  const feed = (async () => {
    for (let at = 0; at < data.length; at += INFLATE_CHUNK) {
      await writer.write(data.subarray(at, at + INFLATE_CHUNK));
    }
    await writer.close();
  })();
  feed.catch(() => {});
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      count((value as Uint8Array).length);
    }
    await feed;
  } catch (error) {
    reader.cancel().catch(() => {});
    if (error instanceof ConversionError || (error as Error).name === 'AbortError') throw error;
    throw damaged();
  }
}

interface RawEntry {
  readonly name: string;
  readonly directory: boolean;
  readonly deflated: boolean;
  readonly header: number;
  readonly data: Uint8Array<ArrayBuffer>;
  readonly end: number;
}

const hasZip64 = (view: DataView, at: number, length: number) => {
  for (let i = at; i + 4 <= at + length; i += 4 + view.getUint16(i + 2, true)) {
    if (view.getUint16(i, true) === 1) return true;
  }
  return false;
};

/**
 * Reads the central directory as written. SheetJS walks these records itself and
 * trusts the local headers, so both must describe the same data as JSZip sees.
 */
function rawEntries(buffer: ArrayBuffer): RawEntry[] {
  const bytes = new Uint8Array(buffer);
  const view = new DataView(buffer);
  let end = bytes.length - 22;
  while (end >= 0 && view.getUint32(end, true) !== 0x06054b50) end--;
  if (end < 0) throw damaged();
  const count = view.getUint16(end + 10, true);
  const start = view.getUint32(end + 16, true);
  // Also excludes ZIP64 and data placed before the archive, which readers treat differently.
  if (view.getUint16(end + 8, true) !== count || start + view.getUint32(end + 12, true) !== end) {
    throw damaged();
  }
  const latin1 = new TextDecoder('latin1');
  const out: RawEntry[] = [];
  const seen = new Set<string>();
  let at = start;
  while (at < end) {
    if (view.getUint32(at, true) !== 0x02014b50) throw damaged();
    const flags = view.getUint16(at + 8, true);
    const method = view.getUint16(at + 10, true);
    const size = view.getUint32(at + 20, true);
    const nameLength = view.getUint16(at + 28, true);
    const extraLength = view.getUint16(at + 30, true);
    const header = view.getUint32(at + 42, true);
    const name = bytes.subarray(at + 46, at + 46 + nameLength);
    const key = latin1.decode(name);
    if (seen.has(key) || view.getUint32(header, true) !== 0x04034b50) throw damaged();
    seen.add(key);
    const localSize = view.getUint32(header + 18, true);
    const localNameLength = view.getUint16(header + 26, true);
    const localExtraLength = view.getUint16(header + 28, true);
    const data = header + 30 + localNameLength + localExtraLength;
    const stored = method === 0;
    if (
      (method !== 0 && method !== 8) ||
      view.getUint16(header + 8, true) !== method ||
      latin1.decode(bytes.subarray(header + 30, header + 30 + localNameLength)) !== key ||
      data + size > start ||
      (stored && size !== view.getUint32(at + 24, true)) ||
      (stored && localSize !== size && !(flags & 8 && localSize === 0)) ||
      (stored && hasZip64(view, at + 46 + nameLength, extraLength)) ||
      (stored && hasZip64(view, header + 30 + localNameLength, localExtraLength))
    ) {
      throw damaged();
    }
    out.push({
      name: new TextDecoder().decode(name),
      directory: key.endsWith('/') || (view.getUint32(at + 38, true) & 0x10) !== 0,
      deflated: !stored,
      header,
      data: bytes.subarray(data, data + size),
      end: data + size,
    });
    at += 46 + nameLength + extraLength + view.getUint16(at + 32, true);
  }
  if (at !== end || out.length !== count) throw damaged();
  // Entries sharing bytes would let a small file be inflated many times over.
  const ordered = [...out].sort((a, b) => a.header - b.header);
  if (ordered.some((e, i) => i > 0 && e.header < (ordered[i - 1]?.end ?? 0))) throw damaged();
  return out;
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

  const preflight = async (data: ArrayBuffer): Promise<void> => {
    const entries = rawEntries(data);
    if (entries.length > MAX_ENTRIES) {
      throw new ConversionError('archive-limit', 'This archive has too many entries to convert.');
    }
    // Names that JSZip merges would leave one of them unchecked.
    const files = entries.filter((e) => !e.directory).length;
    if (data === buffer && files !== names.length) throw damaged();
    for (const entry of entries) {
      limits.signal.throwIfAborted();
      let size = 0;
      const fresh = data !== buffer || !counted.has(entry.name);
      const nested = /(^|[\\/])index\.zip$/i.test(entry.name);
      const count = (bytes: number) => {
        limits.signal.throwIfAborted();
        size += bytes;
        if (size > maxEntry) throw tooBig();
        if (entry.directory) throw damaged();
        if (fresh) limits.budget.consume(bytes);
      };
      if (entry.deflated) await inflateStrict(entry.data, count);
      else if (entry.data.length) count(entry.data.length);
      if (data === buffer) counted.add(entry.name);
      // SheetJS also opens the archive inside a Numbers file.
      if (nested && !entry.directory) {
        const inner = await inflate((await Jszip.loadAsync(data)).file(entry.name)!, true, () => {});
        await preflight(inner.buffer);
      }
    }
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
    preflight: () => preflight(buffer),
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
  const source = await zip.text(path.replace(/(?<![^/])([^/]+)$/, '_rels/$1.rels'));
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
