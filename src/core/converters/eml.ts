/** E-mail messages: MIME parts, encoded headers, inline pictures and attachments. */
import { rethrowIfAborted, yieldToUi } from '../context';
import { htmlToMd } from '../html';
import { escapeLineStart, escapeText, heading } from '../markdown';
import { b64bytes, formatBytes, safeDecodeUri, tdec } from '../text';
import type { ConversionContext, Converter } from '../types';

const MAX_DEPTH = 20;
/** E-mails attached to e-mails are shown in full to this depth. */
const MAX_MESSAGE_DEPTH = 3;

interface Part {
  readonly headers: Map<string, string>;
  /** One character per byte. */
  readonly body: string;
}

interface Attachment {
  readonly type: string;
  readonly name: string;
  readonly bytes: Uint8Array<ArrayBuffer>;
  readonly cid: string;
  used: boolean;
}

interface Collected {
  html: string;
  text: string;
  readonly attachments: Attachment[];
  /** Attached e-mails, shown after this one. */
  readonly messages: Part[];
}

const binary = (s: string) => Uint8Array.from(s, (c) => c.charCodeAt(0) & 255);

const unhex = (s: string) =>
  s.replace(/=([\dA-F]{2})/gi, (_, h: string) => String.fromCharCode(parseInt(h, 16)));

function parsePart(raw: string): Part {
  const cut = raw.search(/\r?\n\r?\n/);
  const head = cut < 0 ? raw : raw.slice(0, cut);
  const body = cut < 0 ? '' : raw.slice(cut).replace(/^\r?\n\r?\n/, '');
  const headers = new Map<string, string>();
  for (const line of head.replace(/\r?\n(?=[ \t])/g, '').split(/\r?\n/)) {
    const match = /^([\w-]+):(.*)$/s.exec(line);
    // Header bytes above ASCII are usually UTF-8.
    if (match) headers.set(match[1]!.toLowerCase(), tdec(binary(match[2]!.trimStart())));
  }
  return { headers, body };
}

/** RFC 2047 encoded words. Space between two adjacent words is not part of the text. */
export function decodeWords(value: string): string {
  return value
    .replace(/(\?=)\s+(?==\?)/g, '$1')
    .replace(
      /=\?([^?*]+)(?:\*[^?]*)?\?([BQ])\?([^?]*)\?=/gi,
      (_, charset: string, encoding: string, text: string) =>
        tdec(
          encoding.toUpperCase() === 'B' ? b64bytes(text) : binary(unhex(text.replace(/_/g, ' '))),
          charset,
        ),
    );
}

/** A header parameter, including RFC 2231 charsets and numbered continuations. */
export function param(header: string, name: string): string {
  const found = new Map<string, string>();
  for (const [, key = '', quoted, plain] of header.matchAll(
    /;\s*([\w*-]+)\s*=\s*(?:"((?:\\.|[^"\\])*)"|([^;]*))/g,
  )) {
    found.set(key.toLowerCase(), quoted?.replace(/\\(.)/g, '$1') ?? plain?.trim() ?? '');
  }
  const whole = found.get(`${name}*`);
  let joined = whole ?? '';
  let encoded = whole !== undefined;
  if (whole === undefined) {
    for (let i = 0; i < 100; i++) {
      const next = found.get(`${name}*${i}*`);
      const piece = next ?? found.get(`${name}*${i}`);
      if (piece === undefined) break;
      encoded ||= next !== undefined;
      joined += piece;
    }
  }
  if (!joined) return decodeWords(found.get(name) ?? '');
  if (!encoded) return joined;
  const [, charset = 'utf-8', rest = joined] = /^([^']*)'[^']*'(.*)$/.exec(joined) ?? [];
  if (/^utf-?8$/i.test(charset || 'utf-8')) return safeDecodeUri(rest);
  return tdec(binary(rest.replace(/%([\dA-F]{2})/gi, (_, h: string) => String.fromCharCode(parseInt(h, 16)))), charset);
}

function partBytes(part: Part): Uint8Array<ArrayBuffer> {
  const encoding = (part.headers.get('content-transfer-encoding') ?? '').toLowerCase();
  if (encoding === 'base64') return b64bytes(part.body);
  if (encoding === 'quoted-printable') {
    // The lookbehind keeps this linear on long runs of spaces.
    return binary(unhex(part.body.replace(/(?<![ \t])[ \t]+$/gm, '').replace(/=\r?\n/g, '')));
  }
  return binary(part.body);
}

function walk(part: Part, out: Collected, depth: number, level: number): void {
  const header = part.headers.get('content-type') ?? 'text/plain';
  const type = header.split(';')[0]!.trim().toLowerCase();
  if (type.startsWith('multipart/')) {
    const boundary = param(header, 'boundary');
    if (!boundary || depth >= MAX_DEPTH) return;
    for (const segment of part.body.split(`--${boundary}`).slice(1)) {
      if (segment.startsWith('--')) break;
      walk(parsePart(segment.replace(/^\r?\n/, '').replace(/\r?\n$/, '')), out, depth + 1, level);
    }
    return;
  }
  if (type === 'message/rfc822' && level < MAX_MESSAGE_DEPTH) {
    const raw = partBytes(part);
    let body = '';
    for (let i = 0; i < raw.length; i += 8192) {
      body += String.fromCharCode(...raw.subarray(i, i + 8192));
    }
    out.messages.push(parsePart(body));
    return;
  }
  const disposition = part.headers.get('content-disposition') ?? '';
  const name = param(disposition, 'filename') || param(header, 'name');
  const attached = /^\s*attachment/i.test(disposition) || (!!name && !type.startsWith('text/'));
  if (!attached && (type === 'text/html' || type === 'text/plain')) {
    const text = tdec(partBytes(part), param(header, 'charset'));
    if (type === 'text/html') out.html += text;
    else {
      const flowed = param(header, 'format').toLowerCase() === 'flowed';
      out.text += flowed ? unflow(text, param(header, 'delsp').toLowerCase() === 'yes') : text;
    }
    return;
  }
  const cid = (part.headers.get('content-id') ?? '').replace(/[<>\s]/g, '');
  out.attachments.push({ type, name: name || 'attachment', bytes: partBytes(part), cid, used: false });
}

const quoteOf = (line: string) => /^(?:>[ \t]?)*/.exec(line)![0];

/** RFC 3676: a trailing space marks a line that continues on the next. */
function unflow(text: string, delSp: boolean): string {
  const lines: string[] = [];
  let open = '';
  let quoted = '';
  for (const line of text.split(/\r?\n/)) {
    const quote = quoteOf(line);
    let rest = line.slice(quote.length);
    if (rest.startsWith(' ')) rest = rest.slice(1);
    const depth = quote.replace(/[ \t]/g, '');
    if (open && depth !== quoted.replace(/[ \t]/g, '')) {
      lines.push(quoted + open);
      open = '';
    }
    if (!open) quoted = quote;
    if (rest.endsWith(' ') && rest !== '-- ') open += delSp ? rest.slice(0, -1) : rest;
    else {
      lines.push(quoted + open + rest);
      open = '';
    }
  }
  if (open) lines.push(quoted + open);
  return lines.join('\n');
}

const LIST_LINE = /^\s*([-+*]|\d{1,9}[.)])\s/;

/** True when the sender's mail program most likely broke the line to fit its width. */
function wrapped(line: string, next: string): boolean {
  const word = /^\S*/.exec(next)![0];
  return line.length >= 55 && line.length + 1 + word.length > 72;
}

/** Plain-text bodies keep their ">" quoting; everything else is literal text. */
function plainBody(text: string): string {
  const lines = text
    .trim()
    .split(/\r?\n/)
    .map((line) => {
      const quote = quoteOf(line);
      return { quote, rest: line.slice(quote.length).trimEnd() };
    });
  const out: string[] = [];
  let joined: string[] = [];
  lines.forEach(({ quote, rest }, i) => {
    joined.push(rest);
    const next = lines[i + 1];
    const continues =
      !!rest &&
      !!next?.rest &&
      next.quote === quote &&
      !LIST_LINE.test(next.rest) &&
      !/^\s/.test(next.rest);
    if (continues && wrapped(rest, next.rest)) return;
    const body = escapeLineStart(escapeText(joined.join(' '), false));
    // Two trailing spaces are a hard line break.
    out.push(quote + body + (continues ? '  ' : ''));
    joined = [];
  });
  return out.join('\n');
}

function headerList(headers: Map<string, string>): string {
  return ['From', 'To', 'Cc', 'Date']
    .flatMap((key) => {
      const value = headers.get(key.toLowerCase());
      if (!value) return [];
      const shown = decodeWords(value).replace(/</g, '‹').replace(/>/g, '›');
      return [`- **${key}:** ${escapeText(shown, false)}`];
    })
    .join('\n');
}

function attachmentList(attachments: Attachment[], level: number, ctx: ConversionContext): string {
  const lines = attachments.map((a) => {
    if (a.type.startsWith('image/')) {
      const blob = new Blob([a.bytes], { type: a.type });
      return ctx.assets.ref(ctx.assets.add(blob, { alt: a.name }));
    }
    const label = `${a.name} (${a.type}, ${formatBytes(a.bytes.length)})`;
    return `- ${escapeText(label, false)}`;
  });
  return lines.length ? `${'#'.repeat(level + 2)} Attachments\n\n${lines.join('\n')}` : '';
}

/** One e-mail and, below it, the e-mails attached to it. */
async function messageMd(
  message: Part,
  level: number,
  counter: { notes: number },
  ctx: ConversionContext,
): Promise<string> {
  const found: Collected = { html: '', text: '', attachments: [], messages: [] };
  walk(message, found, 0, level);
  await yieldToUi();
  rethrowIfAborted(ctx);
  const subject = decodeWords(message.headers.get('subject') ?? '') || '(no subject)';
  const title = level ? heading(level + 1, `Forwarded message: ${subject}`) : heading(1, subject);
  const out = [title, headerList(message.headers)];
  if (found.html) {
    out.push(
      await htmlToMd(found.html, ctx, {
        counter,
        resolve: async (src) => {
          if (!/^cid:/i.test(src)) return null;
          const match = found.attachments.find((a) => a.cid && a.cid === safeDecodeUri(src.slice(4)));
          if (!match) return null;
          match.used = true;
          return new Blob([match.bytes], { type: match.type });
        },
      }),
    );
  } else if (found.text) out.push(plainBody(found.text));
  out.push(attachmentList(found.attachments.filter((a) => !a.used), level, ctx));
  for (const attached of found.messages) {
    out.push(await messageMd(attached, level + 1, counter, ctx));
  }
  return out.filter(Boolean).join('\n\n');
}

export const convertEml: Converter = async (source, ctx) => {
  // One character per byte; TextDecoder has no true Latin-1 decoder.
  const bytes = new Uint8Array(source.buffer);
  const chunks: string[] = [];
  for (let i = 0; i < bytes.length; i += 8192) {
    chunks.push(String.fromCharCode(...bytes.subarray(i, i + 8192)));
  }
  const message = parsePart(chunks.join('').replace(/^\xef\xbb\xbf/, ''));
  return messageMd(message, 0, { notes: 0 }, ctx);
};
