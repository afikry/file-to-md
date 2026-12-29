/** Per-run state shared by converters: assets, notes, progress and cancellation. */
import { cleanAlt, mimeType, slug, stem } from './text';
import { EXT_OF } from './formats';
import { scopeFootnotes, tidy, normalizeNewlines } from './markdown';
import { createBudget } from './zip';
import {
  ConversionError,
  type Asset,
  type AssetStore,
  type ConversionContext,
  type ConversionProgress,
  type ConvertOptions,
  type SourceFile,
} from './types';

export const MAX_ARCHIVE_DEPTH = 3;

export function rethrowIfAborted(ctx: Pick<ConversionContext, 'signal'>): void {
  ctx.signal.throwIfAborted();
}

/** Lets the page repaint and handle a Stop press between units of work. */
export const yieldToUi = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

export function uniqueBaseName(fileName: string, taken: ReadonlySet<string>): string {
  const base = slug(stem(fileName));
  let name = base;
  for (let i = 2; taken.has(name); i++) name = `${base}-${i}`;
  return name;
}

export function createAssetStore(base: string): AssetStore {
  const list: Asset[] = [];
  return {
    base,
    list,
    add(source, init = {}) {
      const n = list.length + 1;
      const type = mimeType(source.type);
      const blob = type === source.type ? source : source.slice(0, source.size, type);
      // SVG is always named as SVG, so that it is always cleaned.
      const wanted = (
        type === 'image/svg+xml' ? 'svg' : init.ext || EXT_OF.get(type) || 'bin'
      ).toLowerCase();
      const ext = /^[a-z0-9]{1,8}$/.test(wanted) ? wanted.replace('jpeg', 'jpg') : 'bin';
      const asset: Asset = {
        name: `${base}-${String(n).padStart(2, '0')}.${ext}`,
        ext,
        alt: cleanAlt(init.alt ?? '') || `Image ${n}`,
        blob,
      };
      list.push(asset);
      return asset;
    },
    ref: (asset) => `![${asset.alt}](images/${asset.name})`,
  };
}

/** A converter's output; verbatim text must not be tidied. */
export interface Converted {
  readonly markdown: string;
  readonly verbatim: boolean;
}

export interface ContextInit {
  readonly options: ConvertOptions;
  readonly signal: AbortSignal;
  readonly base: string;
  readonly onProgress?: (progress: ConversionProgress) => void;
  readonly onNote?: (message: string) => void;
  readonly dispatch: (source: SourceFile, ctx: ConversionContext) => Promise<Converted>;
}

export function finishMarkdown({ markdown, verbatim }: Converted): string {
  return verbatim ? normalizeNewlines(markdown) : tidy(markdown);
}

export function createContext(init: ContextInit): {
  ctx: ConversionContext;
  notes: readonly string[];
} {
  const notes: string[] = [];
  let entries = 0;

  const at = (depth: number, base: Omit<ConversionContext, 'convertNested'>): ConversionContext => ({
    ...base,
    async convertNested(source) {
      if (depth >= MAX_ARCHIVE_DEPTH) {
        throw new ConversionError('archive-limit', 'Archives are nested too deeply to convert.');
      }
      const prefix = `f${++entries}`;
      const child = at(depth + 1, { ...base, progress: () => {} });
      const result = await init.dispatch(source, child);
      return scopeFootnotes(finishMarkdown(result), prefix);
    },
  });

  const ctx = at(0, {
    options: init.options,
    signal: init.signal,
    assets: createAssetStore(init.base),
    budget: createBudget(),
    progress: (fraction, label) =>
      init.onProgress?.({ fraction: Math.min(1, Math.max(0, fraction || 0)), label }),
    note: (message) => {
      if (notes.includes(message)) return;
      notes.push(message);
      init.onNote?.(message);
    },
  });
  return { ctx, notes };
}
