import { rethrowIfAborted, yieldToUi } from '../context';
import { escapeLineStart, escapeText, heading, mdTable } from '../markdown';
import { chartMd } from '../ooxml';
import { natural } from '../text';
import type { ConversionContext, Converter } from '../types';
import { kids, tag, tags, xml } from '../xml';
import { coreTitle, openZip, rels, type Archive, type Relationship } from '../zip';

interface Item {
  readonly x: number;
  readonly y: number;
  readonly md: string;
  readonly title?: string;
}

interface Slide {
  readonly zip: Archive;
  readonly rels: Map<string, Relationship>;
  readonly ctx: ConversionContext;
  readonly number: number;
}

const MAX_GROUP_DEPTH = 32;

function runText(paragraph: Element): string {
  let out = '';
  for (const node of kids(paragraph)) {
    if (node.localName === 'r' || node.localName === 'fld') {
      out += tags(node, 't').map((t) => t.textContent).join('');
    } else if (node.localName === 'br') out += ' ';
  }
  return escapeText(out.trim(), false);
}

function shapeItem(el: Element, pos: { x: number; y: number }): Item | null {
  const placeholder = tag(el, 'ph');
  const type = placeholder ? (placeholder.getAttribute('type') ?? 'body') : '';
  if (['sldNum', 'dt', 'ftr', 'hdr'].includes(type)) return null;
  const paragraphs = tags(tag(el, 'txBody'), 'p')
    .map((p) => {
      const props = tag(p, 'pPr');
      const bullet =
        !tag(props, 'buNone') &&
        (!!tag(props, 'buChar') || !!tag(props, 'buAutoNum') || type === 'body' || type === 'obj');
      const level = Math.min(8, Math.max(0, Number(props?.getAttribute('lvl') ?? 0) || 0));
      return { text: runText(p), level, bullet };
    })
    .filter((p) => p.text);
  if (!paragraphs.length) return null;
  if (type === 'title' || type === 'ctrTitle') {
    return { ...pos, md: '', title: paragraphs.map((p) => p.text).join(' ') };
  }
  const md = paragraphs
    .map((p) =>
      p.bullet ? `${'  '.repeat(p.level)}- ${p.text}\n` : `\n${escapeLineStart(p.text)}\n\n`,
    )
    .join('');
  return { ...pos, md };
}

async function pictureItem(el: Element, slide: Slide): Promise<string> {
  const rel = slide.rels.get(tag(el, 'blip')?.getAttribute('r:embed') ?? '');
  if (!rel || rel.external) return '';
  const blob = await slide.zip.blob(rel.target);
  if (!blob) return '';
  const asset = slide.ctx.assets.add(blob, {
    ext: rel.target.slice(rel.target.lastIndexOf('.') + 1),
    alt: tag(el, 'cNvPr')?.getAttribute('descr') || `Picture on slide ${slide.number}`,
  });
  return slide.ctx.assets.ref(asset);
}

/** Text of a SmartArt diagram, one bullet per node. */
async function diagramMd(el: Element, slide: Slide): Promise<string> {
  const rel = slide.rels.get(tag(el, 'relIds')?.getAttribute('r:dm') ?? '');
  const source = rel ? await slide.zip.text(rel.target) : null;
  if (!source) return '';
  return tags(xml(source), 'pt')
    .map((p) => tags(p, 't').map((t) => t.textContent).join('').trim())
    .filter(Boolean)
    .map((t) => `- ${escapeText(t, false)}`)
    .join('\n');
}

async function frameItem(el: Element, slide: Slide): Promise<string> {
  const table = tag(el, 'tbl');
  if (table) {
    return mdTable(
      tags(table, 'tr').map((row) =>
        kids(row, 'tc').map((cell) => tags(cell, 'p').map(runText).filter(Boolean).join('<br>')),
      ),
    );
  }
  const chart = tag(el, 'chart');
  if (!chart) return diagramMd(el, slide);
  const rel = slide.rels.get(chart.getAttribute('r:id') ?? '');
  const source = rel ? await slide.zip.text(rel.target) : null;
  return source ? chartMd(source) : '';
}

async function walk(node: Element, slide: Slide, items: Item[], depth = 0): Promise<void> {
  for (const el of kids(node)) {
    const offset = tag(el, 'off');
    const pos = { x: Number(offset?.getAttribute('x')) || 0, y: Number(offset?.getAttribute('y')) || 0 };
    if (el.localName === 'sp') {
      const item = shapeItem(el, pos);
      if (item) items.push(item);
    } else if (el.localName === 'pic') {
      items.push({ ...pos, md: await pictureItem(el, slide) });
    } else if (el.localName === 'graphicFrame') {
      items.push({ ...pos, md: await frameItem(el, slide) });
    } else if (el.localName === 'grpSp' && depth < MAX_GROUP_DEPTH) {
      await walk(el, slide, items, depth + 1);
    }
  }
}

async function speakerNotes(slide: Slide): Promise<string> {
  const rel = [...slide.rels.values()].find((r) => r.type.endsWith('notesSlide'));
  const source = rel ? await slide.zip.text(rel.target) : null;
  if (!source) return '';
  const parts = tags(xml(source), 'sp')
    .filter((sp) => (tag(sp, 'ph')?.getAttribute('type') ?? 'body') === 'body')
    .flatMap((sp) => tags(sp, 'p').map(runText))
    .filter(Boolean);
  return parts.length ? `> **Speaker notes:** ${parts.join('  \n> ')}` : '';
}

async function slideMd(zip: Archive, path: string, number: number, ctx: ConversionContext) {
  const doc = xml((await zip.text(path)) ?? '');
  const slide: Slide = { zip, rels: await rels(zip, path), ctx, number };
  const items: Item[] = [];
  const tree = tag(doc, 'spTree');
  if (tree) await walk(tree, slide, items);
  // Stable sort, so shapes without a position keep their order in the file.
  items.sort((a, b) => (a.title ? -1 : 0) - (b.title ? -1 : 0) || a.y - b.y || a.x - b.x);
  const title = items.find((i) => i.title)?.title;
  const out = [`## Slide ${number}${title ? `: ${title}` : ''}`];
  for (const item of items) if (!item.title && item.md.trim()) out.push(item.md.trim());
  const notes = await speakerNotes(slide);
  if (notes) out.push(notes);
  return out.join('\n\n');
}

async function slidePaths(zip: Archive): Promise<string[]> {
  const main = 'ppt/presentation.xml';
  const source = await zip.text(main);
  let order: string[] = [];
  if (source) {
    const links = await rels(zip, main);
    order = tags(xml(source), 'sldId')
      .map((s) => links.get(s.getAttribute('r:id') ?? '')?.target ?? '')
      .filter((p) => p && zip.has(p));
  }
  if (order.length) return order;
  return zip.names.filter((n) => /^ppt\/slides\/slide\d+\.xml$/.test(n)).sort(natural);
}

export const convertPptx: Converter = async (source, ctx) => {
  const zip = await openZip(source.buffer, ctx);
  const paths = await slidePaths(zip);
  const title = await coreTitle(zip);
  const out = [title ? heading(1, title) : ''];
  for (const [i, path] of paths.entries()) {
    await yieldToUi();
    rethrowIfAborted(ctx);
    ctx.progress(i / paths.length, `Slide ${i + 1} of ${paths.length}`);
    out.push(await slideMd(zip, path, i + 1, ctx));
  }
  return out.join('\n\n');
};
