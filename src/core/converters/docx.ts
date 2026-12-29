import { rethrowIfAborted } from '../context';
import { htmlToMd } from '../html';
import { loadMammoth } from '../libs';
import { zipExtras } from '../ooxml';
import type { Converter } from '../types';
import { openZip } from '../zip';
import { prepareDocx, restore } from './docx-prepare';

const STYLE_MAP = [
  "p[style-name='Title'] => h1:fresh",
  "p[style-name='Caption'] => p.caption:fresh",
  "p[style-name^='TOC'] => !",
  "p[style-name^='toc'] => !",
  "p[style-name^='Table of Figures'] => !",
  "p[style-name^='Contents'] => !",
  "p[style-name='Source Code'] => pre:separator('\\n')",
  "p[style-name='Preformatted Text'] => pre:separator('\\n')",
  "p[style-name='HTML Preformatted'] => pre:separator('\\n')",
];

export const convertDocx: Converter = async (source, ctx) => {
  const zip = await openZip(source.buffer, ctx);
  // mammoth unzips by itself, so the size limits are checked first.
  await zip.preflight();
  const mammoth = await loadMammoth();
  ctx.progress(0.2, 'Reading document');
  // The browser build reads arrayBuffer; the Node build used by tests reads buffer.
  const prepared = await prepareDocx(zip, source.buffer);
  const input = { arrayBuffer: prepared.buffer, buffer: new Uint8Array(prepared.buffer) };
  const result = await mammoth.convertToHtml(input as unknown as { arrayBuffer: ArrayBuffer }, {
    styleMap: STYLE_MAP,
    convertImage: mammoth.images.imgElement(async (image) => ({
      src: `data:${image.contentType};base64,${await image.read('base64')}`,
    })),
  });
  rethrowIfAborted(ctx);
  ctx.progress(0.7, 'Writing Markdown');
  // The <pre> rule reads text only, so line breaks must be real newlines.
  const html = result.value.replace(/<pre>[\s\S]*?<\/pre>/g, (pre) => pre.replace(/<br \/>/g, '\n'));
  let md = restore(await htmlToMd(html, ctx), prepared.math);
  try {
    const extras = await zipExtras(zip, ctx, { charts: /^word\/charts\/chart\d+\.xml$/ });
    if (extras) md += `\n\n${extras}`;
  } catch {
    rethrowIfAborted(ctx);
    ctx.note('Some charts in this document could not be read.');
  }
  return md;
};
