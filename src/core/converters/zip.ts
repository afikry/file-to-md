import { rethrowIfAborted, yieldToUi } from '../context';
import { extOf } from '../detect';
import { toConversionError } from '../errors';
import { escapeText, heading } from '../markdown';
import { natural, stem } from '../text';
import type { ConversionContext, Converter, SourceFile } from '../types';
import { MAX_ARCHIVE_FILES, openZip } from '../zip';

const SYSTEM_FILE = /(^|\/)(__MACOSX\/|\.DS_Store$|Thumbs\.db$)/;

/** Removes the heading a converter added from the file name; document titles stay. */
function withoutOwnHeading(md: string, name: string): string {
  const own = [heading(1, stem(name)), heading(1, name.split('/').pop() ?? name)];
  const [first = '', ...rest] = md.split('\n');
  return own.includes(first) ? rest.join('\n').replace(/^\n+/, '') : md;
}

async function entryMd(source: SourceFile, ctx: ConversionContext): Promise<string> {
  if (!source.buffer.byteLength) return '*This file is empty.*';
  try {
    return withoutOwnHeading((await ctx.convertNested(source)).trim(), source.name);
  } catch (error) {
    rethrowIfAborted(ctx);
    const { message } = toConversionError(error, source.ext);
    return `> Could not convert this file: ${escapeText(message, false)}`;
  }
}

export const convertZip: Converter = async (source, ctx) => {
  const zip = await openZip(source.buffer, ctx);
  const names = zip.names.filter((n) => !SYSTEM_FILE.test(n)).sort(natural);
  if (names.length > MAX_ARCHIVE_FILES) {
    ctx.note(`The archive has ${names.length} files; the first ${MAX_ARCHIVE_FILES} are converted.`);
  }
  const chosen = names.slice(0, MAX_ARCHIVE_FILES);
  const out = [heading(1, stem(source.name))];
  for (const [i, name] of chosen.entries()) {
    await yieldToUi();
    rethrowIfAborted(ctx);
    ctx.progress(i / chosen.length, name);
    const data = await zip.bytes(name);
    if (!data) continue;
    const entry = { name, ext: extOf(name), buffer: data.buffer };
    out.push(`---\n\n${heading(1, name)}\n\n${await entryMd(entry, ctx)}`);
  }
  rethrowIfAborted(ctx);
  return out.join('\n\n');
};
