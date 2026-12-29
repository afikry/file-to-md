/** OpenDocument text and presentations. Spreadsheets go to SheetJS. */
import { rethrowIfAborted, yieldToUi } from '../context';
import { emphasize, escapeLineStart, escapeText, fence, link, mdTable } from '../markdown';
import { odfChartMd } from '../ooxml';
import { ConversionError, type ConversionContext, type Converter } from '../types';
import { kids, tag, tags, xml } from '../xml';
import { openZip, type Archive } from '../zip';
import { mathmlToLatex } from './math-latex';
import { readStyles, type Styles } from './odf-styles';
import { convertSheet } from './sheet';

/** Repeat counts come from the file and are capped before use. */
const MAX_REPEAT = 50;
const MAX_CODE_SPACES = 200;
const MAX_DEPTH = 40;
const MAX_LIST_LEVEL = 9;
const MAX_ROWS = 5000;
const MAX_COLUMNS = 1000;
/** Shared by all tables of a document, so repeats cannot multiply without end. */
const MAX_CELLS = 100_000;
const MAX_REPEATED_CHARS = 1_000_000;
const CODE_STYLE = /^(Preformatted|Source)(_20_| )(Text|Code)$/;

interface Block {
  readonly md: string;
  readonly list?: boolean;
  /** A line of a code block; neighbours share one fence. */
  readonly code?: string;
}

interface Doc {
  readonly zip: Archive;
  readonly ctx: ConversionContext;
  readonly styles: Styles;
  readonly notes: string[];
  /** Markdown of equation objects, by their frame. */
  readonly math: ReadonlyMap<Element, string>;
  readonly left: { cells: number; chars: number };
}

const repeat = (el: Element, name: string, max = MAX_REPEAT) =>
  Math.min(max, Math.max(1, Math.floor(Number(el.getAttribute(name)) || 1)));

async function readMath(parsed: Document, zip: Archive, ctx: ConversionContext) {
  const out = new Map<Element, string>();
  for (const object of tags(parsed, 'object')) {
    const frame = object.parentElement;
    const path = object.getAttribute('xlink:href')?.replace(/^\.\//, '').replace(/\/$/, '');
    if (!frame || !path) continue;
    const source = await zip.text(`${path}/content.xml`);
    const math = source ? tag(xml(source), 'math') : undefined;
    if (!math) continue;
    const annotation = tag(math, 'annotation');
    const text = annotation?.textContent?.replace(/\s+/g, ' ').trim();
    const mark = math.getAttribute('display') === 'block' ? '$$' : '$';
    if (text && /tex/i.test(annotation?.getAttribute('encoding') ?? '')) {
      out.set(frame, `${mark}${text}${mark}`);
      continue;
    }
    const latex = mathmlToLatex(math).replace(/\s+/g, ' ').trim();
    if (latex) out.set(frame, `${mark}${latex}${mark}`);
    else {
      // StarMath source without any MathML to read.
      if (text) out.set(frame, escapeText(text, false));
      ctx.note('Some equations could not be converted.');
    }
  }
  return out;
}

const SKIPPED = new Set(['frame', 'annotation', 'page-number', 'notes', 'note-citation']);

function footnote(el: Element, doc: Doc): string {
  const id = String(doc.notes.length + 1);
  const at = doc.notes.push('') - 1;
  const text = tags(el, 'p').map((p) => inline(p, doc, 1)).join(' ').trim();
  doc.notes[at] = `[^${id}]: ${text}`;
  return `[^${id}]`;
}

/** The inline content of a paragraph as escaped Markdown. */
function inline(el: Element, doc: Doc, depth = 0): string {
  if (depth > MAX_DEPTH) return escapeText(el.textContent ?? '', false);
  let out = '';
  let plain = '';
  const flush = () => {
    out += escapeText(plain, false);
    plain = '';
  };
  for (const node of Array.from(el.childNodes)) {
    if (node.nodeType === 3) {
      plain += (node.nodeValue ?? '').replace(/\s+/g, ' ');
      continue;
    }
    if (node.nodeType !== 1) continue;
    const child = node as Element;
    const name = child.localName;
    if (name === 's') plain += ' '.repeat(repeat(child, 'text:c'));
    else if (name === 'tab') plain += ' ';
    else if (doc.math.has(child)) {
      flush();
      out += doc.math.get(child);
    } else if (!SKIPPED.has(name)) {
      flush();
      if (name === 'line-break') out += '  \n';
      else if (name === 'note') out += footnote(child, doc);
      else {
        const body = inline(child, doc, depth + 1);
        if (name === 'a') out += link(body, child.getAttribute('xlink:href') ?? '');
        else if (name === 'span') {
          const style = doc.styles.text(child.getAttribute('text:style-name'));
          out += emphasize(body, style.bold, style.italic);
        } else out += body;
      }
    }
  }
  flush();
  return out;
}

const isCaption = (el: Element | null, doc: Doc) =>
  !!el && doc.styles.text(el.getAttribute('text:style-name')).names.some((n) => /caption/i.test(n));

async function picture(frame: Element, href: string, fallback: string, doc: Doc): Promise<string> {
  const path = href.replace(/^\.\//, '');
  const ext = /\.([a-z0-9]+)$/i.exec(path)?.[1]?.toLowerCase();
  const blob = await doc.zip.blob(path);
  if (!blob) return '';
  if (!blob.type) {
    doc.ctx.note('Some drawings are in a format browsers cannot show; they were left out.');
    return '';
  }
  const described = kids(frame).find((k) => k.localName === 'title' || k.localName === 'desc');
  const alt = described?.textContent || fallback;
  return doc.ctx.assets.ref(doc.ctx.assets.add(blob, { ext, alt }));
}

/** A frame holds a chart object, a text box, a table or a picture. */
async function frame(el: Element, doc: Doc, caption: string, depth: number): Promise<Block[]> {
  const equation = doc.math.get(el);
  if (equation) return [{ md: equation }];
  const object = kids(el, 'object')[0]?.getAttribute('xlink:href')?.replace(/^\.\//, '');
  if (object) {
    const source = await doc.zip.text(`${object}/content.xml`);
    const chart = source ? odfChartMd(source) : '';
    // The accompanying image is only a preview of the object.
    if (chart) return [{ md: chart }];
  }
  const box = kids(el, 'text-box')[0];
  if (box) return blocks(box, doc, depth + 1);
  const table = kids(el, 'table')[0];
  if (table) return [{ md: tableMd(table, doc) }];
  const href = kids(el, 'image')[0]?.getAttribute('xlink:href');
  return href ? [{ md: await picture(el, href, caption, doc) }] : [];
}

async function framesIn(el: Element, doc: Doc, depth: number): Promise<Block[]> {
  const next = el.nextElementSibling;
  const caption = isCaption(next, doc) ? (next?.textContent ?? '') : '';
  const out: Block[] = [];
  for (const f of tags(el, 'frame')) {
    // Frames nested inside another frame are handled by that frame.
    if (f.parentElement?.closest('frame') || doc.math.has(f)) continue;
    out.push(...(await frame(f, doc, caption, depth)));
  }
  return out;
}

function tableRows(el: Element, depth = 0): Element[] {
  return kids(el).flatMap((k) => {
    if (k.localName === 'table-row') return [k];
    return depth < 8 && /^table-(header-rows|rows|row-group)$/.test(k.localName)
      ? tableRows(k, depth + 1)
      : [];
  });
}

function rowCells(row: Element, doc: Doc): string[] {
  const out: string[] = [];
  for (const cell of kids(row)) {
    if (!/^(covered-)?table-cell$/.test(cell.localName) || out.length >= MAX_COLUMNS) continue;
    const text = tags(cell, 'p').map((p) => inline(p, doc)).join('<br>');
    out.push(text);
    for (let i = repeat(cell, 'table:number-columns-repeated'); i > 1; i--) {
      if (out.length >= MAX_COLUMNS || doc.left.chars < text.length) break;
      doc.left.chars -= text.length;
      out.push(text);
    }
  }
  while (out.length && !out.at(-1)) out.pop();
  return out;
}

function tableMd(table: Element, doc: Doc): string {
  const rows: string[][] = [];
  let width = 0;
  let cut = false;
  // Every row is padded to the widest one, so the limit counts rows times width.
  const fits = (next: number) => (rows.length + 1) * Math.max(width, next) <= doc.left.cells;
  const source = tableRows(table);
  for (const row of source.slice(0, MAX_ROWS)) {
    const cells = rowCells(row, doc);
    const length = cells.reduce((n, c) => n + c.length, 0);
    const times = length ? repeat(row, 'table:number-rows-repeated') : 1;
    for (let i = 0; i < times; i++) {
      if (!fits(cells.length) || (i && doc.left.chars < length)) {
        cut = true;
        break;
      }
      if (i) doc.left.chars -= length;
      width = Math.max(width, cells.length);
      rows.push(cells);
    }
  }
  while (rows.length && !rows.at(-1)!.some(Boolean)) rows.pop();
  doc.left.cells -= rows.length * width;
  if (cut || source.length > MAX_ROWS) doc.ctx.note('A very large table was shortened.');
  return width && rows.length ? mdTable(rows) : '';
}

/** `indents` holds the marker widths of the enclosing lists. */
async function list(
  el: Element,
  doc: Doc,
  style: string,
  indents: readonly number[],
): Promise<Block[]> {
  const own = el.getAttribute('text:style-name') ?? style;
  const ordered = doc.styles.ordered(own, indents.length + 1);
  const out: Block[] = [];
  let number = 0;
  for (const item of kids(el).filter((k) => /^list-(item|header)$/.test(k.localName))) {
    for (const child of kids(item)) {
      if (child.localName === 'list') {
        if (indents.length < MAX_DEPTH) {
          const width = ordered ? 3 : 2;
          out.push(...(await list(child, doc, own, [...indents, width])));
        }
        continue;
      }
      const text = inline(child, doc).trim();
      if (text) {
        const outer = indents.slice(0, MAX_LIST_LEVEL - 1);
        const pad = ' '.repeat(outer.reduce((a, b) => a + b, 0));
        out.push({ md: `${pad}${ordered ? `${++number}.` : '-'} ${text}`, list: true });
      }
      out.push(...(await framesIn(child, doc, indents.length)));
    }
  }
  return out;
}

/** The text of a code paragraph exactly as written. */
function codeText(el: Element, depth = 0): string {
  let out = '';
  for (const node of Array.from(el.childNodes)) {
    if (node.nodeType === 3) out += node.nodeValue ?? '';
    if (node.nodeType !== 1) continue;
    const child = node as Element;
    const name = child.localName;
    if (name === 's') out += ' '.repeat(repeat(child, 'text:c', MAX_CODE_SPACES));
    else if (name === 'tab') out += '\t';
    else if (name === 'line-break') out += '\n';
    else if (!SKIPPED.has(name) && name !== 'note' && depth < MAX_DEPTH) {
      out += codeText(child, depth + 1);
    }
  }
  return out;
}

async function paragraph(el: Element, doc: Doc, depth: number): Promise<Block[]> {
  const style = doc.styles.text(el.getAttribute('text:style-name'));
  if (el.localName === 'p' && style.names.some((n) => CODE_STYLE.test(n))) {
    const code = codeText(el);
    return [{ md: '', code }, ...(await framesIn(el, doc, depth))];
  }
  const isHeading = el.localName === 'h';
  const isTitle = style.names.includes('Title');
  const text = inline(el, doc).trim();
  const out: Block[] = [];
  if (text) {
    const level = isHeading ? Number(el.getAttribute('text:outline-level')) || 1 : isTitle ? 1 : 0;
    out.push({ md: level ? `${'#'.repeat(Math.min(6, level))} ${text}` : escapeLineStart(text) });
  }
  out.push(...(await framesIn(el, doc, depth)));
  return out;
}

async function blocks(el: Element, doc: Doc, depth = 0): Promise<Block[]> {
  const out: Block[] = [];
  if (depth > MAX_DEPTH) return out;
  for (const node of kids(el)) {
    const name = node.localName;
    if (name === 'p' || name === 'h') out.push(...(await paragraph(node, doc, depth)));
    else if (name === 'list') out.push(...(await list(node, doc, '', [])));
    else if (name === 'table') out.push({ md: tableMd(node, doc) });
    else if (name === 'frame') out.push(...(await frame(node, doc, '', depth)));
    else if (!/^(forms|sequence-decls|annotation|tracked-changes|notes)$/.test(name)) {
      out.push(...(await blocks(node, doc, depth + 1)));
    }
  }
  return out;
}

/** Turns each run of code lines into one fenced block. */
function fenced(items: Block[]): Block[] {
  const out: Block[] = [];
  let lines: string[] = [];
  const end = () => {
    const code = lines.join('\n');
    if (code.trim()) out.push({ md: fence(code) });
    lines = [];
  };
  for (const item of items) {
    if (item.code !== undefined) lines.push(item.code);
    else if (item.md) {
      end();
      out.push(item);
    }
  }
  end();
  return out;
}

const join = (items: Block[]) =>
  fenced(items)
    .filter((b) => b.md)
    .map((b, i, all) => (i ? (b.list && all[i - 1]!.list ? '\n' : '\n\n') : '') + b.md)
    .join('');

function speakerNotes(page: Element, doc: Doc): string {
  const notes = kids(page, 'notes')[0];
  const lines = kids(notes ?? page.ownerDocument.createElement('none'), 'frame')
    .filter((f) => f.getAttribute('presentation:class') === 'notes')
    .flatMap((f) => tags(f, 'p').map((p) => inline(p, doc).trim()))
    .filter(Boolean);
  return lines.length ? `> **Speaker notes:** ${lines.join('  \n> ')}` : '';
}

async function slide(page: Element, number: number, doc: Doc): Promise<string> {
  const frames = kids(page).filter((k) => k.localName !== 'notes');
  const role = (f: Element) => f.getAttribute('presentation:class') ?? '';
  const titleFrame = frames.find((f) => role(f) === 'title');
  const pageName = page.getAttribute('draw:name') ?? '';
  const title =
    (titleFrame && tags(titleFrame, 'p').map((p) => inline(p, doc).trim()).join(' ').trim()) ||
    (/^(page|slide)\s*\d+$/i.test(pageName) ? '' : escapeText(pageName, false));
  const body: Block[] = [];
  for (const f of frames) {
    if (f === titleFrame || /^(page-number|date-time|footer|header)$/.test(role(f))) continue;
    if (f.localName === 'frame') body.push(...(await frame(f, doc, '', 0)));
    else body.push(...(await blocks(f, doc)));
  }
  const head = `## Slide ${number}${title ? `: ${title}` : ''}`;
  return [head, join(body), speakerNotes(page, doc)].filter(Boolean).join('\n\n');
}

export const convertOdf: Converter = async (source, ctx) => {
  const zip = await openZip(source.buffer, ctx);
  const content = await zip.text('content.xml');
  if (!content) {
    throw new ConversionError('damaged', 'This OpenDocument file has no content to read.');
  }
  const parsed = xml(content);
  const shared = await zip.text('styles.xml');
  const styles = readStyles(shared ? [xml(shared), parsed] : [parsed]);
  const math = await readMath(parsed, zip, ctx);
  const left = { cells: MAX_CELLS, chars: MAX_REPEATED_CHARS };
  const doc: Doc = { zip, ctx, styles, notes: [], math, left };
  const text = tag(parsed, 'body') && kids(tag(parsed, 'body')!, 'text')[0];
  const presentation = tag(parsed, 'presentation');
  let md: string;
  if (text) md = join(await blocks(text, doc));
  else if (presentation) {
    const pages = kids(presentation, 'page');
    const slides: string[] = [];
    for (const [i, page] of pages.entries()) {
      await yieldToUi();
      rethrowIfAborted(ctx);
      ctx.progress(i / pages.length, `Slide ${i + 1} of ${pages.length}`);
      slides.push(await slide(page, i + 1, doc));
    }
    md = slides.join('\n\n');
  } else return convertSheet(source, ctx);
  return doc.notes.length ? `${md}\n\n${doc.notes.join('\n')}` : md;
};

