/** Text of binary Word (piece table) and PowerPoint (record tree) documents. */
/* eslint-disable no-control-regex -- PowerPoint uses control characters as line breaks. */
import type { ReadStream } from './ole';

const MAX_CHARS = 5_000_000;

const viewOf = (b: Uint8Array) => new DataView(b.buffer, b.byteOffset, b.byteLength);
const utf16 = new TextDecoder('utf-16le');
const ansi = new TextDecoder('windows-1252');

export interface WordText {
  readonly body: string;
  readonly footnotes: string;
}

/** Returns null when the file is not a readable, unencrypted Word 97+ document. */
export function wordText(stream: ReadStream): WordText | null {
  const main = stream('WordDocument');
  if (!main || main.length < 0x1aa) return null;
  const fib = viewOf(main);
  const flags = fib.getUint16(0x0a, true);
  const table = stream(flags & 0x200 ? '1Table' : '0Table');
  if (fib.getUint16(0, true) !== 0xa5ec || flags & 0x100 || !table) return null;
  const clx = table.subarray(fib.getUint32(0x1a2, true)).subarray(0, fib.getUint32(0x1a6, true));
  const view = viewOf(clx);
  let at = 0;
  while (clx[at] === 1 && at + 3 <= clx.length) at += 3 + view.getUint16(at + 1, true);
  if (clx[at] !== 2 || at + 5 > clx.length) return null;
  const count = Math.floor((view.getUint32(at + 1, true) - 4) / 12);
  const positions = at + 5;
  const descriptors = positions + (count + 1) * 4;
  if (count < 0 || descriptors + count * 8 > clx.length) return null;
  let text = '';
  for (let i = 0; i < count && text.length < MAX_CHARS; i++) {
    const length =
      view.getUint32(positions + (i + 1) * 4, true) - view.getUint32(positions + i * 4, true);
    const raw = view.getUint32(descriptors + i * 8 + 2, true);
    const compressed = (raw & 0x40000000) !== 0;
    const start = compressed ? (raw & 0x3fffffff) / 2 : raw & 0x3fffffff;
    const bytes = main.subarray(start, start + Math.min(length, MAX_CHARS) * (compressed ? 1 : 2));
    text += (compressed ? ansi : utf16).decode(bytes);
  }
  const bodyLength = fib.getUint32(0x4c, true);
  return {
    body: text.slice(0, bodyLength),
    footnotes: text.slice(bodyLength, bodyLength + fib.getUint32(0x50, true)),
  };
}

export interface Slide {
  title: string;
  readonly lines: string[];
  readonly notes: string[];
}

const RECORD = {
  document: 1000,
  slide: 1006,
  notes: 1008,
  notesAtom: 1009,
  persist: 1011,
  mainMaster: 1016,
  handout: 4041,
  header: 3999,
  chars: 4000,
  bytes: 4008,
  slideList: 4080,
} as const;

interface Found {
  readonly slides: Slide[];
  /** Text kept in the outline list, by slide order. */
  readonly outline: Slide[];
  readonly ids: number[];
  readonly notes: { id: number; lines: string[] }[];
}

interface Target {
  slide: Slide | null;
  type: number;
}

const emptySlide = (): Slide => ({ title: '', lines: [], notes: [] });

function addText(target: Target, text: string): void {
  const lines = text
    .split(/[\r\u000b]/)
    .map((l) => l.trim())
    // A lone "*" stands for a page number or date field.
    .filter((l) => l && l !== '*');
  const slide = target.slide;
  if (!slide || !lines.length) return;
  if ((target.type === 0 || target.type === 6) && !slide.title) slide.title = lines.join(' ');
  else slide.lines.push(...lines);
}

function walk(data: Uint8Array, found: Found, target: Target, inList: boolean, depth: number): void {
  const view = viewOf(data);
  for (let at = 0; at + 8 <= data.length; ) {
    const info = view.getUint16(at, true);
    const type = view.getUint16(at + 2, true);
    const length = view.getUint32(at + 4, true);
    const body = data.subarray(at + 8, at + 8 + length);
    at += 8 + length;
    if (type === RECORD.mainMaster || type === RECORD.handout) continue;
    if (type === RECORD.header && body.length >= 4) target.type = viewOf(body).getUint32(0, true);
    else if (type === RECORD.chars) addText(target, utf16.decode(body));
    else if (type === RECORD.bytes) addText(target, ansi.decode(body));
    else if (type === RECORD.persist && inList && body.length >= 16) {
      found.ids.push(viewOf(body).getUint32(12, true));
      found.outline.push((target.slide = emptySlide()));
    } else if (type === RECORD.notesAtom && body.length >= 4) {
      found.notes.push({ id: viewOf(body).getUint32(0, true), lines: target.slide!.lines });
    } else if ((info & 0x0f) === 0x0f && depth < 32) {
      if (type === RECORD.slide) {
        const slide = emptySlide();
        found.slides.push(slide);
        walk(body, found, { slide, type: 1 }, false, depth + 1);
      } else if (type === RECORD.notes) {
        walk(body, found, { slide: emptySlide(), type: 2 }, false, depth + 1);
      } else if (type === RECORD.slideList) {
        // Instance 0 lists slides; the others list masters and notes pages.
        if (info >> 4 === 0) walk(body, found, { slide: null, type: 1 }, true, depth + 1);
      } else walk(body, found, target, inList, depth + 1);
    }
  }
}

export function slideText(stream: ReadStream): Slide[] | null {
  const data = stream('PowerPoint Document');
  if (!data) return null;
  const found: Found = { slides: [], outline: [], ids: [], notes: [] };
  walk(data, found, { slide: null, type: 1 }, false, 0);
  const count = Math.max(found.slides.length, found.outline.length);
  const slides = Array.from({ length: count }, (_, i) => {
    const own = found.slides[i];
    const listed = found.outline[i];
    return {
      title: own?.title || listed?.title || '',
      lines: [...(listed?.lines ?? []), ...(own?.lines ?? [])],
      notes: found.notes.filter((n) => n.id === found.ids[i]).flatMap((n) => n.lines),
    };
  });
  return slides.some((s) => s.title || s.lines.length) ? slides : null;
}
