/** Formats that need little more than decoding. */
import { CODE, isViewable, MIME } from '../formats';
import { htmlToMd } from '../html';
import { fence, heading } from '../markdown';
import { decodeText, formatBytes, stem } from '../text';
import type { Converter } from '../types';

export const convertPlain: Converter = async (source) => decodeText(source.buffer);

export const convertHtml: Converter = async (source, ctx) =>
  htmlToMd(decodeText(source.buffer), ctx);

/** The source text is kept exactly: re-serialising would round numbers and drop keys. */
export const convertJson: Converter = async (source) =>
  `${heading(1, stem(source.name))}\n\n${fence(decodeText(source.buffer), 'json')}`;

export const convertCode: Converter = async (source) =>
  `${heading(1, source.name.split('/').pop() ?? source.name)}\n\n${fence(
    decodeText(source.buffer),
    CODE.get(source.ext) ?? '',
  )}`;

export const convertImage: Converter = async (source, ctx) => {
  const ext = source.ext === 'jpeg' ? 'jpg' : source.ext;
  const blob = new Blob([source.buffer], { type: MIME.get(source.ext) ?? `image/${ext}` });
  const asset = ctx.assets.add(blob, { ext, alt: stem(source.name) });
  if (!isViewable(ext)) {
    ctx.note(
      `Browsers cannot display .${asset.ext} pictures, so the preview is blank; the file is still included in the .zip.`,
    );
  }
  return `${heading(1, stem(source.name))}\n\n${ctx.assets.ref(asset)}`;
};

export const convertMedia: Converter = async (source) =>
  `${heading(1, stem(source.name))}\n\nThis is an audio or video file (${formatBytes(
    source.buffer.byteLength,
  )}). It has no text to convert here; transcribe it first, then convert the transcript.`;

export const convertUnknown: Converter = async (source) =>
  `${heading(1, stem(source.name))}\n\nThis file type${
    source.ext ? ` (.${source.ext})` : ''
  } holds no text or pictures that a browser can read (${formatBytes(source.buffer.byteLength)}).`;
