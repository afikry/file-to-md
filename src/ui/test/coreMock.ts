import { vi } from 'vitest';
import type { ConversionResult } from '../../core/types';
import { ConversionError } from '../../core/types';

/** Stand-in for lib/core so component tests never load the converters. */
export const coreMock = {
  convertFile: vi.fn(),
  exportMarkdown: vi.fn(async (md: string) => md),
  buildZip: vi.fn(async () => new Blob(['zip'])),
  renderPreview: vi.fn(async (md: string) => `<p>${md}</p>`),
  measureOutput: vi.fn((md: string) => ({ markdownBytes: md.length, pictureBytes: 0, pictureCount: 0 })),
  countWords: vi.fn((md: string) => md.split(/\s+/).filter(Boolean).length),
  uniqueBaseName: vi.fn((name: string, taken: ReadonlySet<string>) => {
    const stem = name.replace(/\.[^.]*$/, '');
    let base = stem;
    for (let n = 2; taken.has(base); n++) base = `${stem}-${n}`;
    return base;
  }),
  formatBytes: vi.fn((bytes: number) => `${bytes} B`),
  isViewable: vi.fn(() => true),
  toConversionError: vi.fn(
    (error: unknown) => new ConversionError('unknown', String(error)),
  ),
};

export const result = (markdown = '# Hi'): ConversionResult => ({
  markdown,
  assets: [],
  notes: [],
  durationMs: 1,
});

export const textFile = (name: string, body = 'x') => new File([body], name, { type: 'text/plain' });
