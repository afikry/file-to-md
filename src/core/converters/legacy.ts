/** Old binary Office files: structured text where possible, else a scan for readable runs. */
/* eslint-disable no-control-regex -- Word marks cells, fields and footnotes with control characters. */
import { escapeLineStart, escapeText, heading, mdTable } from '../markdown';
import { stem } from '../text';
import type { Converter } from '../types';
import { slideText, wordText, type Slide, type WordText } from './binary-office';
import { openOle } from './ole';

const NOTE =
  'Legacy Office formats only give their text here. Save the file as .docx or .pptx to keep headings, tables and pictures.';

const literal = (text: string) => escapeLineStart(escapeText(text, false));

/** Keeps a field's visible result and drops its instruction. */
function stripFields(text: string): string {
  const hidden: boolean[] = [];
  let out = '';
  for (const c of text) {
    if (c === '\u0013') hidden.push(true);
    else if (c === '\u0014') hidden[hidden.length - 1] = false;
    else if (c === '\u0015') hidden.pop();
    else if (!hidden.includes(true)) out += c;
  }
  return out;
}

/** Word marks the end of a cell with BEL, and the end of a row with a second one. */
export function wordMarkdown(text: string): string {
  const out: string[] = [];
  let rows: string[][] = [];
  let row: string[] = [];
  const endTable = () => {
    if (rows.length) out.push(mdTable(rows));
    rows = [];
  };
  const clean = (s: string) =>
    literal(s.replace(/[\u0000-\u0008\u000e-\u001f]/g, '').replace(/[\t\u000b\u000c]+/g, ' ')).trim();
  const parts = stripFields(text).split(/([\r\u0007\u000c])/);
  let pending: string[] = [];
  for (let i = 0; i < parts.length; i += 2) {
    const value = parts[i] ?? '';
    const mark = parts[i + 1];
    if (mark === '\u0007') {
      if (!value && !pending.length && row.length) {
        rows.push(row);
        row = [];
      } else {
        row.push([...pending, clean(value)].filter(Boolean).join('<br>'));
        pending = [];
      }
    } else if (row.length) {
      pending.push(clean(value));
    } else if (clean(value)) {
      endTable();
      out.push(clean(value));
    }
  }
  if (row.length) rows.push(row);
  endTable();
  return out.join('\n\n');
}

function wordDocument({ body, footnotes }: WordText): string {
  const notes = footnotes.replace(/\u0002/g, '').split('\r').map((n) => n.trim()).filter(Boolean);
  let id = 0;
  // A footnote mark is the control character 2 in both the body and the note.
  const marked = body.replace(/\u0002/g, () => `\ue000${++id}\ue001`);
  const md = wordMarkdown(marked).replace(/\ue000(\d+)\ue001/g, '[^$1]');
  return [md, notes.map((n, i) => `[^${i + 1}]: ${literal(n)}`).join('\n')]
    .filter(Boolean)
    .join('\n\n');
}

function presentation(slides: readonly Slide[]): string {
  return slides
    .map((slide, i) => {
      const title = slide.title ? `: ${escapeText(slide.title, false)}` : '';
      const out = [`## Slide ${i + 1}${title}`];
      out.push(...slide.lines.map(literal));
      if (slide.notes.length) {
        out.push(`> **Speaker notes:** ${slide.notes.map(literal).join('  \n> ')}`);
      }
      return out.join('\n\n');
    })
    .join('\n\n');
}

/** Runs of characters that read like text, for files that cannot be parsed. */
function scan(data: Uint8Array): string {
  const runs = (step: 1 | 2, min: number) => {
    const out: string[] = [];
    let current = '';
    const end = () => {
      const s = current.trim();
      const letters = s.replace(/[^A-Za-z\u00C0-\u024F\u0400-\u04FF\u0600-\u06FF]/g, '').length;
      if (s.length >= min && /\s/.test(s) && letters > s.length * 0.55) out.push(s);
      current = '';
    };
    for (let i = 0; i + step - 1 < data.length; i += step) {
      const c = step === 2 ? data[i]! | (data[i + 1]! << 8) : data[i]!;
      const wide = step === 2 && ((c >= 160 && c < 0x530) || (c >= 0x600 && c < 0x700) || (c >= 0x2010 && c < 0x2070));
      if ((c >= 32 && c < 127) || wide || c === 9 || c === 10 || c === 13) {
        current += String.fromCharCode(c);
      } else end();
    }
    end();
    return out;
  };
  const wide = runs(2, 20);
  const narrow = runs(1, 20);
  const pick = wide.join('').length > narrow.join('').length ? wide : narrow;
  return pick.map((s) => literal(s.replace(/\s+/g, ' '))).join('\n\n');
}

function structured(data: Uint8Array): string {
  try {
    const stream = openOle(data);
    if (!stream) return '';
    const word = wordText(stream);
    if (word) return wordDocument(word);
    const slides = slideText(stream);
    return slides ? presentation(slides) : '';
  } catch (error) {
    // Truncated or inconsistent files fall back to the scan.
    if (error instanceof RangeError || error instanceof TypeError) return '';
    throw error;
  }
}

export const convertLegacy: Converter = async (source, ctx) => {
  const data = new Uint8Array(source.buffer);
  ctx.note(NOTE);
  return `${heading(1, stem(source.name))}\n\n${structured(data) || scan(data)}`;
};
