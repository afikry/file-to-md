import { rethrowIfAborted, yieldToUi } from '../context';
import { escapeLineStart, escapeText, heading, link, mdTable } from '../markdown';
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
  /** External hyperlink targets by relationship id. */
  readonly links: ReadonlyMap<string, string>;
}

/** Read here because rels() resolves targets as archive paths, which breaks URLs. */
async function linkTargets(zip: Archive, path: string): Promise<Map<string, string>> {
  const source = await zip.text(path.replace(/([^/]+)$/, '_rels/$1.rels'));
  const external = tags(source ? xml(source) : null, 'Relationship').filter(
    (r) => r.getAttribute('TargetMode') === 'External',
  );
  return new Map(external.map((r) => [r.getAttribute('Id') ?? '', r.getAttribute('Target') ?? '']));
}

const MAX_GROUP_DEPTH = 32;

/** Escaped text of a paragraph; neighbouring runs with one target share a link. */
function runText(paragraph: Element, links: ReadonlyMap<string, string>): string {
  const pieces: { text: string; href: string }[] = [];
  for (const node of kids(paragraph)) {
    let text = '';
    let href = '';
    if (node.localName === 'r' || node.localName === 'fld') {
      text = tags(node, 't').map((t) => t.textContent).join('');
      href = links.get(tag(node, 'hlinkClick')?.getAttribute('r:id') ?? '') ?? '';
    } else if (node.localName === 'br') text = ' ';
    const last = pieces.at(-1);
    if (last && last.href === href) last.text += text;
    else pieces.push({ text, href });
  }
  return pieces
    .map(({ text, href }) => {
      const body = text.trim();
      if (!href || !body) return escapeText(text, false);
      const lead = text.slice(0, text.indexOf(body));
      const tail = text.slice(lead.length + body.length);
      return `${lead}${link(escapeText(body, false), href)}${tail}`;
    })
    .join('')
    .trim();
}

function shapeItem(
  el: Element,
  pos: { x: number; y: number },
  links: ReadonlyMap<string, string>,
): Item | null {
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
      return { text: runText(p, links), level, bullet };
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
        kids(row, 'tc').map((cell) =>
          tags(cell, 'p').map((p) => runText(p, slide.links)).filter(Boolean).join('<br>'),
        ),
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
      const item = shapeItem(el, pos, slide.links);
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
  const links = await linkTargets(slide.zip, rel!.target);
  const parts = tags(xml(source), 'sp')
    .filter((sp) => (tag(sp, 'ph')?.getAttribute('type') ?? 'body') === 'body')
    .flatMap((sp) => tags(sp, 'p').map((p) => runText(p, links)))
    .filter(Boolean);
  return parts.length ? `> **Speaker notes:** ${parts.join('  \n> ')}` : '';
}

async function slideMd(zip: Archive, path: string, number: number, ctx: ConversionContext) {
  const doc = xml((await zip.text(path)) ?? '');
  const links = await linkTargets(zip, path);
  const slide: Slide = { zip, rels: await rels(zip, path), ctx, number, links };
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
