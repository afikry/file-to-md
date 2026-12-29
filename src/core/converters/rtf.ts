/** Rich Text Format reader. */
import { rethrowIfAborted, yieldToUi } from '../context';
import { isViewable, MIME } from '../formats';
import type { ConversionContext, Converter } from '../types';
import { Flow, newParagraph } from './rtf-document';

const SKIP = new Set(
  'fonttbl colortbl info listtable listoverridetable rsidtbl generator xmlnstbl themedata colorschememapping latentstyles datastore pgdsctbl filetbl revtbl header footer headerl headerr headerf footerl footerr footerf nonshppict object objdata bkmkstart bkmkend blipuid ftnsep ftnsepc aftnsep'.split(
    ' ',
  ),
);
const SYMBOLS = new Map(
  Object.entries({
    emdash: '—', endash: '–', bullet: '•', lquote: '‘', rquote: '’',
    ldblquote: '“', rdblquote: '”', emspace: ' ', enspace: ' ', tab: ' ',
  }),
);
const DBCS = new Map(Object.entries({ 932: 'shift_jis', 936: 'gbk', 949: 'euc-kr', 950: 'big5' }));
const PICTURE_TYPES = new Map(
  Object.entries({ pngblip: 'png', jpegblip: 'jpg', emfblip: 'emf', wmetafile: 'wmf' }),
);

type Destination = 'text' | 'skip' | 'props' | 'style' | 'field' | 'pict' | 'sn' | 'sv' | 'marker';

interface Group {
  dest: Destination;
  uc: number;
  bold: boolean;
  italic: boolean;
  href: string;
  /** Set by the group that opened a picture, footnote or other collector. */
  owns?: 'pict' | 'footnote' | 'field' | 'style' | 'sn' | 'sv' | 'marker';
  star: boolean;
}

interface Picture {
  hex: string[];
  ext: string;
  alt: string;
}

function codePageLabel(page: number): string {
  if (page === 65001) return 'utf-8';
  if (page === 10000) return 'macintosh';
  return DBCS.get(String(page)) ?? `windows-${page}`;
}

class Reader {
  private readonly body = new Flow();
  private flow = this.body;
  private group: Group = { dest: 'text', uc: 1, bold: false, italic: false, href: '', star: false };
  private readonly stack: Group[] = [];
  private decoder = new TextDecoder('windows-1252');
  private bytes: number[] = [];
  private skipChars = 0;
  private buffer = '';
  private href = '';
  private propertyName = '';
  private picture: Picture | null = null;
  private readonly headings = new Map<number, number>();
  private style = 0;
  private readonly notes: string[] = [];

  constructor(private readonly ctx: ConversionContext) {}

  open(): void {
    this.flush();
    this.stack.push(this.group);
    this.group = { ...this.group, owns: undefined, star: false };
  }

  close(): void {
    this.flush();
    const { owns } = this.group;
    if (owns === 'pict') this.finishPicture();
    else if (owns === 'footnote') this.finishNote();
    else if (owns === 'field') {
      this.href = /HYPERLINK\s+"([^"]*)"/i.exec(this.buffer)?.[1] ?? '';
    } else if (owns === 'style') this.finishStyle();
    else if (owns === 'sn') this.propertyName = this.buffer;
    else if (owns === 'sv' && this.picture && this.propertyName === 'wzDescription') {
      this.picture.alt = this.buffer;
    } else if (owns === 'marker') this.finishMarker();
    this.group = this.stack.pop() ?? this.group;
  }

  /** Raw or \'xx bytes, decoded together so double-byte characters survive. */
  byte(value: number): void {
    if (this.skipChars > 0) this.skipChars--;
    else this.bytes.push(value);
  }

  private flush(): void {
    if (!this.bytes.length) return;
    const text = this.decoder.decode(new Uint8Array(this.bytes));
    this.bytes = [];
    this.emit(text);
  }

  private emit(text: string): void {
    const { dest, bold, italic, href } = this.group;
    if (dest === 'skip' || dest === 'props') return;
    if (dest === 'pict') this.picture?.hex.push(text);
    else if (dest === 'text') this.flow.add(text, { bold, italic, href });
    else this.buffer += text;
  }

  private markdownRun(text: string): void {
    this.flow.add(text, { bold: false, italic: false, href: '' }, true);
  }

  private collect(owns: NonNullable<Group['owns']>, dest: Destination): void {
    this.group.owns = owns;
    this.group.dest = dest;
    this.buffer = '';
  }

  private finishNote(): void {
    const note = this.flow.markdown().replace(/\n+/g, ' ');
    this.flow = this.body;
    const id = this.notes.length + 1;
    this.notes.push(`[^${id}]: ${note}`);
    this.markdownRun(`[^${id}]`);
  }

  private finishStyle(): void {
    const name = this.buffer.replace(/;\s*$/, '').trim();
    const level = /^heading (\d)$/i.exec(name)?.[1] ?? (/^title$/i.test(name) ? '1' : '');
    if (level) this.headings.set(this.style, Number(level));
  }

  private finishMarker(): void {
    const number = /^\s*\(?([0-9]+|[a-z])[.)]/i.exec(this.buffer)?.[1];
    this.flow.info.marker = number ? `${/^\d+$/.test(number) ? number : '1'}.` : '-';
  }

  private finishPicture(): void {
    const picture = this.picture;
    this.picture = null;
    if (!picture) return;
    const hex = picture.hex.join('').replace(/[^\da-f]/gi, '');
    if (hex.length < 16) return;
    const data = new Uint8Array(hex.length >> 1);
    for (let i = 0; i < data.length; i++) data[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
    const ext = picture.ext || 'bin';
    const asset = this.ctx.assets.add(new Blob([data], { type: MIME.get(ext) ?? '' }), {
      ext,
      alt: picture.alt || 'Picture',
    });
    if (!isViewable(ext)) {
      this.ctx.note(
        'Some pictures are in Windows metafile format; they are saved as files but browsers cannot display them.',
      );
    }
    this.markdownRun(this.ctx.assets.ref(asset));
  }

  symbol(char: string): void {
    this.flush();
    if (char === '*') this.group.star = true;
    else if (char === '\\' || char === '{' || char === '}') this.emit(char);
    else if (char === '~') this.emit('\u00a0');
    else if (char === '_') this.emit('-');
  }

  /** Words that start a destination or are skipped with their group. */
  private destination(word: string, arg: number): boolean {
    const starred = this.group.star;
    this.group.star = false;
    if (this.group.dest === 'skip') return true;
    if (word === 'footnote') {
      this.flow = new Flow();
      this.group.owns = 'footnote';
      this.group.dest = 'text';
    } else if (word === 'fldinst') this.collect('field', 'field');
    else if (word === 'fldrslt') this.group.href = this.href;
    else if (word === 'pict') {
      this.picture = { hex: [], ext: '', alt: '' };
      this.collect('pict', 'pict');
    } else if (word === 'picprop') this.group.dest = 'props';
    else if ((word === 'sn' || word === 'sv') && this.picture) this.collect(word, word);
    else if (word === 'listtext' || word === 'pntext') this.collect('marker', 'marker');
    else if (word === 'stylesheet') this.group.dest = 'style';
    else if (this.group.dest === 'style' && (word === 's' || word === 'cs' || word === 'ds')) {
      this.style = word === 's' ? arg : -1;
      this.collect('style', 'style');
    } else if (SKIP.has(word) || (starred && word !== 'shppict')) this.group.dest = 'skip';
    else return false;
    return true;
  }

  word(word: string, arg: number | null): void {
    this.flush();
    // {\sp ...} inside picture properties is ignorable syntax around sn and sv.
    if (word === 'sp') return;
    if (this.destination(word, arg ?? 0)) return;
    if (this.group.dest === 'pict') {
      const ext = PICTURE_TYPES.get(word);
      if (ext && this.picture) this.picture.ext = ext;
      return;
    }
    const symbol = SYMBOLS.get(word);
    if (symbol) this.emit(symbol);
    else if (word === 'u' && arg !== null) {
      this.emit(String.fromCharCode(arg & 0xffff));
      this.skipChars = this.group.uc;
    } else if (word === 'uc') this.group.uc = Math.max(0, arg ?? 1);
    else this.formatting(word, arg);
  }

  private formatting(word: string, arg: number | null): void {
    const info = this.flow.info;
    if (word === 'par' || word === 'sect' || word === 'page') this.flow.endParagraph();
    else if (word === 'line') this.markdownRun('  \n');
    else if (word === 'cell') this.flow.endCell();
    else if (word === 'row') this.flow.endRow();
    else if (word === 'b') this.group.bold = arg !== 0;
    else if (word === 'i') this.group.italic = arg !== 0;
    else if (word === 'plain') this.group.bold = this.group.italic = false;
    else if (word === 'pard') Object.assign(info, newParagraph());
    else if (word === 'intbl') info.inTable = true;
    else if (word === 'trowd') info.inTable = true;
    else if (word === 's') info.heading = this.headings.get(arg ?? 0) ?? info.heading;
    else if (word === 'outlinelevel' && arg !== null && arg < 6) info.heading ||= arg + 1;
    else if (word === 'ilvl') info.level = Math.min(8, Math.max(0, arg ?? 0));
    else if (word === 'ansicpg' && arg) {
      try {
        this.decoder = new TextDecoder(codePageLabel(arg));
      } catch {
        this.ctx.note('This document uses a character set the browser does not know.');
      }
    }
  }

  markdown(): string {
    this.flush();
    this.flow = this.body;
    return [this.body.markdown(), this.notes.join('\n')].filter(Boolean).join('\n\n');
  }
}

const CONTROL = /([a-zA-Z]{1,32})(-?\d{1,10})? ?/y;

export const convertRtf: Converter = async (source, ctx) => {
  const bytes = new Uint8Array(source.buffer);
  const chunks: string[] = [];
  for (let i = 0; i < bytes.length; i += 8192) {
    chunks.push(String.fromCharCode(...bytes.subarray(i, i + 8192)));
  }
  const text = chunks.join('');
  const reader = new Reader(ctx);
  let pause = 200_000;
  for (let i = 0; i < text.length; ) {
    if (i > pause) {
      pause = i + 200_000;
      await yieldToUi();
      rethrowIfAborted(ctx);
      ctx.progress(i / text.length, 'Reading document');
    }
    const c = text[i]!;
    if (c === '{') reader.open();
    else if (c === '}') reader.close();
    else if (c === '\\') {
      const next = text[i + 1] ?? '';
      CONTROL.lastIndex = i + 1;
      const control = CONTROL.exec(text);
      if (next === "'") {
        reader.byte(parseInt(text.slice(i + 2, i + 4), 16) || 32);
        i += 4;
      } else if (control) {
        const [whole, word = '', number] = control;
        const arg = number === undefined ? null : Number(number);
        i += 1 + whole.length;
        if (word === 'bin') i += Math.max(0, arg ?? 0);
        else reader.word(word, arg);
      } else {
        if (next === '\n' || next === '\r') reader.word('par', null);
        else reader.symbol(next);
        i += 2;
      }
      continue;
    } else if (c !== '\r' && c !== '\n') reader.byte(c.charCodeAt(0));
    i++;
  }
  return reader.markdown();
};
