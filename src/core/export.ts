/** Turning results into downloads: picture modes, sizes, word counts and ZIPs. */
import { loadJszip } from './libs';
import { mapProse } from './markdown';
import { blobUrl, readBlob } from './text';
import type { Asset, ExportEntry, OutputSize, PictureMode } from './types';

/** Alt texts the converters invent; they carry no information without the picture. */
const GENERIC_ALT = /^(Image \d|Figure on page|Picture on slide|Scanned page|Output figure|Picture$)/i;

/** A private-use character marking where a picture was removed. */
const DROPPED = '\uE000';

export function stripPictures(markdown: string): string {
  const out = mapProse(markdown, (text) =>
    text.replace(/!\[([^[\]]*)\]\(images\/[^()\s]+\)/g, (_, alt: string) =>
      alt && !GENERIC_ALT.test(alt) ? `*[Picture: ${alt}]*` : DROPPED,
    ),
  );
  // Removes the lines left empty by dropped pictures without touching other spacing.
  return out
    .replace(new RegExp(`(^|\\n)${DROPPED}(\\n\\n|\\n?$)`, 'g'), '$1')
    .replaceAll(DROPPED, '');
}

export async function exportMarkdown(
  markdown: string,
  assets: readonly Asset[],
  mode: PictureMode,
): Promise<string> {
  if (mode === 'files') return markdown;
  if (mode === 'none') return stripPictures(markdown);
  let out = markdown;
  for (const asset of assets) {
    const link = `](images/${asset.name})`;
    if (!out.includes(link)) continue;
    out = out.split(link).join(`](${await blobUrl(asset.blob)})`);
  }
  return out;
}

export async function buildZip(
  entries: readonly ExportEntry[],
  mode: PictureMode,
): Promise<Blob> {
  const Jszip = await loadJszip();
  const zip = new Jszip();
  for (const entry of entries) {
    if (mode === 'none') {
      zip.file(`${entry.base}.md`, stripPictures(entry.markdown));
      continue;
    }
    zip.file(`${entry.base}.md`, entry.markdown);
    for (const asset of entry.assets) {
      const packed = /^(jpg|png|webp|gif)$/.test(asset.ext);
      zip.file(`images/${asset.name}`, await readBlob(asset.blob), {
        compression: packed ? 'STORE' : 'DEFLATE',
      });
    }
  }
  return zip.generateAsync({
    type: 'blob',
    compression: 'DEFLATE',
    compressionOptions: { level: 9 },
  });
}

const utf8Length = (text: string) => new TextEncoder().encode(text).length;

export function measureOutput(
  markdown: string,
  assets: readonly Asset[],
  mode: PictureMode,
): OutputSize {
  const pictureBytes = assets.reduce((sum, a) => sum + a.blob.size, 0);
  if (mode === 'none') {
    const markdownBytes = utf8Length(stripPictures(markdown));
    return { markdownBytes, pictureBytes: 0, pictureCount: 0 };
  }
  const markdownBytes = utf8Length(markdown);
  if (mode === 'embed') {
    const inlined = markdownBytes + Math.round((pictureBytes * 4) / 3);
    return { markdownBytes: inlined, pictureBytes: 0, pictureCount: 0 };
  }
  return { markdownBytes, pictureBytes, pictureCount: assets.length };
}

export function countWords(markdown: string): number {
  const text = markdown
    .replace(/!\[[^[\]]*\]\([^()]*\)/g, '')
    .replace(/<\/?su[bp]>/g, '');
  // Marks and joiners belong to the word in Indic scripts and Persian.
  return text.match(/[\p{L}\p{N}][\p{L}\p{M}\p{N}\u200c\u200d]*/gu)?.length ?? 0;
}
