/** HTML documents to Markdown. Input is parsed inertly and never attached to the page. */
import type TurndownService from 'turndown';
import { loadTurndown } from './libs';
import { encodeUrl, escapeText, fence, link, mdTable } from './markdown';
import { rethrowIfAborted, yieldToUi } from './context';
import { cleanAlt, dataBlob } from './text';
import type { Asset, ConversionContext } from './types';

export type ResolveResource = (src: string) => Promise<Blob | null>;

export interface HtmlOptions {
  readonly resolve?: ResolveResource;
  /** Numbers footnotes; share one across the parts of a book. */
  readonly counter?: { notes: number };
  /** Share to store a picture once when the same Blob is resolved again. */
  readonly pictures?: Map<Blob, Asset>;
}

const MAX_TABLE_ROWS = 10_000;
const MAX_TABLE_COLUMNS = 1000;
const MAX_TABLE_CELLS = 500_000;

const BLOCKS = new Set(
  'BODY P DIV LI UL OL BLOCKQUOTE SECTION ARTICLE ASIDE MAIN HEADER FOOTER NAV FIGURE FIGCAPTION DT DD DL CENTER FORM H1 H2 H3 H4 H5 H6 TABLE TD TH'.split(
    ' ',
  ),
);
const NO_LINE_START = 'h1,h2,h3,h4,h5,h6,td,th';

/** True when nothing but whitespace precedes the node inside its block. */
function startsBlock(node: Node): boolean {
  let current: Node = node;
  for (;;) {
    for (let p = current.previousSibling; p; p = p.previousSibling) {
      if (p.nodeName === 'BR') return true;
      if (p.nodeName === 'IMG' || p.textContent?.trim()) return BLOCKS.has(p.nodeName);
    }
    const parent = current.parentNode;
    if (!parent || BLOCKS.has(parent.nodeName)) return true;
    current = parent;
  }
}

/** Escapes document text before Turndown sees it, so only real markup becomes Markdown. */
function escapeTextNodes(body: HTMLElement): void {
  // Spans split words and hide patterns such as "](" from the escaper.
  for (const span of Array.from(body.querySelectorAll('span, font'))) {
    if (!span.closest('svg')) span.replaceWith(...Array.from(span.childNodes));
  }
  body.normalize();
  const walker = body.ownerDocument.createTreeWalker(body, 4 /* text nodes */);
  const nodes: Text[] = [];
  for (let n = walker.nextNode(); n; n = walker.nextNode()) nodes.push(n as Text);
  for (const node of nodes) {
    if (node.parentElement?.closest('pre, code, svg, script, style')) continue;
    const text = node.data.replace(/[ \t\r\n\f]+/g, ' ');
    const atStart = !node.parentElement?.closest(NO_LINE_START) && startsBlock(node);
    node.data = escapeText(text, atStart);
  }
}

const noteKey = (href: string) => href.slice(href.indexOf('#') + 1);
const BACKLINKS = '[role="doc-backlink"], .footnote-back, a[href^="#footnote-ref"], a[href^="#endnote-ref"]';

interface Note {
  readonly id: string;
  readonly element: Element;
}

function isNoteRef(a: Element): boolean {
  const href = a.getAttribute('href') ?? '';
  if (/^#(foot|end)note-(?!ref)/.test(href)) return true;
  const type = `${a.getAttribute('epub:type') ?? ''} ${a.getAttribute('role') ?? ''} ${a.getAttribute('class') ?? ''}`;
  return href.includes('#') && /\b(noteref|doc-noteref|footnote-ref)\b/.test(type);
}

/** Turns footnote references into [^n] and lifts the note bodies out of the text. */
function extractNotes(body: HTMLElement, counter: { notes: number }): Note[] {
  const doc = body.ownerDocument;
  const byId = new Map<string, Element>();
  for (const el of Array.from(body.querySelectorAll('[id]'))) byId.set(el.id, el);
  const ids = new Map<string, string>();
  const notes: Note[] = [];
  for (const a of Array.from(body.querySelectorAll('a[href]')).filter(isNoteRef)) {
    const key = noteKey(a.getAttribute('href') ?? '');
    const target = byId.get(key);
    // Text inside code was not escaped, so it must not be moved out of it.
    if (!target || target.parentElement?.closest('pre, code, svg')) continue;
    let id = ids.get(key);
    if (!id) {
      id = String(++counter.notes);
      ids.set(key, id);
      notes.push({ id, element: target });
    }
    const sup = a.closest('sup');
    (sup && sup.textContent === a.textContent ? sup : a).replaceWith(doc.createTextNode(`[^${id}]`));
  }
  for (const { element } of notes) {
    const parent = element.parentElement;
    element.querySelectorAll(BACKLINKS).forEach((b) => b.remove());
    element.remove();
    // Drops the list or section that only held notes and a rule.
    if (parent && parent !== body && !parent.textContent?.trim() && !parent.querySelector('img')) {
      parent.remove();
    }
  }
  return notes;
}

function svgSize(svg: Element): [number, number] {
  const box = (svg.getAttribute('viewBox') ?? '').split(/[\s,]+/).map(Number);
  return [
    parseFloat(svg.getAttribute('width') ?? '') || box[2] || 0,
    parseFloat(svg.getAttribute('height') ?? '') || box[3] || 0,
  ];
}

function image(doc: Document, src: string, alt: string): HTMLImageElement {
  const img = doc.createElement('img');
  img.setAttribute('src', src);
  img.setAttribute('alt', alt);
  return img;
}

/** Inline SVG drawings become picture assets; tiny icons are dropped. */
function extractSvg(body: HTMLElement, ctx: ConversionContext, stored: Set<Element>): void {
  const doc = body.ownerDocument;
  for (const svg of Array.from(body.querySelectorAll('svg'))) {
    if (!body.contains(svg) || svg.parentElement?.closest('svg')) continue;
    const inner = svg.querySelector('image');
    const href = inner?.getAttribute('href') ?? inner?.getAttribute('xlink:href');
    if (href && svg.querySelectorAll('*').length < 6) {
      svg.replaceWith(image(doc, href, ''));
      continue;
    }
    const [w, h] = svgSize(svg);
    if (w && h && w < 40 && h < 40) {
      svg.remove();
      continue;
    }
    const markup = new XMLSerializer().serializeToString(svg);
    const alt = svg.getAttribute('aria-label') || svg.querySelector('title')?.textContent || 'Figure';
    const asset = ctx.assets.add(new Blob([markup], { type: 'image/svg+xml' }), { ext: 'svg', alt });
    const img = image(doc, `images/${asset.name}`, asset.alt);
    stored.add(img);
    svg.replaceWith(img);
  }
}

async function loadImage(src: string, resolve?: ResolveResource): Promise<Blob | null> {
  if (/^data:/i.test(src)) return dataBlob(src);
  if (!resolve || !src || /^(https?:)?\/\//i.test(src)) return null;
  return resolve(src);
}

async function extractImages(
  body: HTMLElement,
  ctx: ConversionContext,
  { resolve, pictures }: HtmlOptions,
): Promise<void> {
  const doc = body.ownerDocument;
  const stored = new Set<Element>();
  extractSvg(body, ctx, stored);
  for (const img of Array.from(body.querySelectorAll('img'))) {
    if (stored.has(img)) continue;
    const src = (img.getAttribute('src') || img.getAttribute('data-src') || '').trim();
    const alt = cleanAlt(img.getAttribute('alt') ?? '');
    let blob: Blob | null = null;
    try {
      blob = await loadImage(src, resolve);
    } catch {
      rethrowIfAborted(ctx);
    }
    if (blob) {
      const asset = pictures?.get(blob) ?? ctx.assets.add(blob, { alt });
      pictures?.set(blob, asset);
      img.setAttribute('src', `images/${asset.name}`);
      img.setAttribute('alt', asset.alt);
      await yieldToUi();
      rethrowIfAborted(ctx);
    } else if (/^https?:\/\//i.test(src)) {
      img.setAttribute('alt', alt || 'Image');
    } else img.replaceWith(doc.createTextNode(alt ? `[Image: ${alt}]` : ''));
  }
}

function isHidden(el: HTMLElement): boolean {
  // Read from the attribute: the page's CSP leaves el.style empty in parsed documents.
  const declared = [...(el.getAttribute('style') ?? '').matchAll(/(?:^|;)\s*display\s*:\s*([a-z-]+)/gi)];
  const display = declared.at(-1)?.[1]?.toLowerCase();
  if (display) return display === 'none';
  const hidden = el.getAttribute('hidden');
  return hidden !== null && hidden.toLowerCase() !== 'until-found';
}

/** Removes what a browser would not show, such as e-mail preheaders. Footnotes stay. */
function dropHidden(body: HTMLElement): void {
  const notes = new Set(
    Array.from(body.querySelectorAll('a[href]'))
      .filter(isNoteRef)
      .map((a) => noteKey(a.getAttribute('href') ?? '')),
  );
  const find = (root: HTMLElement) =>
    Array.from(root.querySelectorAll<HTMLElement>('[hidden], [style]')).filter(
      (el) =>
        !el.closest('svg') &&
        isHidden(el) &&
        !notes.has(el.id) &&
        !Array.from(el.querySelectorAll('[id]')).some((inner) => notes.has(inner.id)),
    );
  const hidden = find(body);
  if (!hidden.length) return;
  // A page that hides everything until its script runs is kept whole.
  const rest = body.cloneNode(true) as HTMLElement;
  find(rest).forEach((el) => el.remove());
  if (rest.textContent?.trim() || rest.querySelector('img, svg')) hidden.forEach((el) => el.remove());
}

const CAPTION = (content: string) => {
  const text = content.trim().replace(/^\*+|(?<!\*)\*+$/g, '');
  return text ? `\n\n*${text}*\n\n` : '';
};

const listItem: TurndownService.Rule = {
  filter: 'li',
  replacement(content, node) {
    const el = node as Element;
    const parent = el.parentElement;
    let marker = '- ';
    if (parent?.nodeName === 'OL') {
      const start = Number(parent.getAttribute('start') ?? 1) || 0;
      marker = `${start + Array.from(parent.children).indexOf(el)}. `;
    }
    const body = content
      .replace(/^\n+/, '')
      .replace(/(?<!\n)\n+$/, '\n')
      .replace(/\n(?=.)/g, `\n${' '.repeat(marker.length)}`);
    return marker + body + (el.nextSibling && !body.endsWith('\n') ? '\n' : '');
  },
};

function addSharedRules(service: TurndownService): void {
  // Text nodes are escaped beforehand, where their position is known.
  service.escape = (text: string) => text;
  service.addRule('li', listItem);
  service.addRule('anchor', {
    filter: 'a',
    replacement(content, node) {
      const href = (node as Element).getAttribute('href') ?? '';
      if (/^(https?:|mailto:)/i.test(href)) {
        // A link cannot span blocks, so it follows them instead.
        if (!/\n\s*\n/.test(content)) return link(content, href);
        return content.trim() ? `${content}\n\n${link('Link', href)}\n\n` : content;
      }
      return content.replace(/^\s*[↑^]\s*$/, '');
    },
  });
  service.addRule('supSub', {
    filter: ['sup', 'sub'],
    replacement(content, node) {
      const el = node as Element;
      const plain = !content.trim() || content.includes('\n') || content.includes('[^');
      if (plain || el.closest('pre, code')) return content;
      const tag = el.nodeName.toLowerCase();
      return `<${tag}>${content}</${tag}>`;
    },
  });
  service.addRule('img', {
    filter: 'img',
    replacement(_, node) {
      const el = node as Element;
      const src = encodeUrl(el.getAttribute('src') ?? '');
      const alt = cleanAlt(el.getAttribute('alt') ?? '');
      return src ? `![${alt}](${src})` : '';
    },
  });
  service.addRule('pre', {
    filter: 'pre',
    replacement(_, node) {
      const el = node as Element;
      const code = el.querySelector('code');
      const language = /language-([\w+#.-]+)/.exec(code?.className ?? el.className)?.[1];
      return `\n\n${fence(el.textContent ?? '', language)}\n\n`;
    },
  });
}

/** Cells covered by a row or column span are left empty so columns stay aligned. */
function tableMarkdown(
  table: HTMLTableElement,
  cells: TurndownService,
  note: (message: string) => void,
): string {
  const grid: string[][] = [];
  const all = Array.from(table.rows);
  const rows = all.slice(0, MAX_TABLE_ROWS);
  // Spans multiply cells, so the whole grid is bounded, not just each span.
  const columns = Math.min(MAX_TABLE_COLUMNS, Math.floor(MAX_TABLE_CELLS / (rows.length || 1)));
  let dropped = all.length > rows.length;
  rows.forEach((row, r) => {
    const line = (grid[r] ??= []);
    let c = 0;
    for (const cell of Array.from(row.cells)) {
      while (line[c] !== undefined) c++;
      if (c >= columns) {
        dropped = true;
        break;
      }
      const width = Math.min(Math.max(cell.colSpan || 1, 1), 50, columns - c);
      const height = Math.min(Math.max(cell.rowSpan || 1, 1), rows.length - r);
      const text = cells.turndown(cell).trim().replace(/\n+/g, '<br>');
      for (let y = 0; y < height; y++) {
        const target = (grid[r + y] ??= []);
        for (let x = 0; x < width; x++) target[c + x] = x || y ? '' : text;
      }
      c += width;
    }
  });
  if (dropped) note('Part of a very large table was left out.');
  if (!grid.length) return '';
  // A layout table: the newlines are kept, since <br> inside code would become live.
  const only = grid.length === 1 && grid[0]?.length === 1 ? rows[0]?.cells[0] : undefined;
  return only ? cells.turndown(only).trim() : mdTable(grid);
}

async function createServices(note: (message: string) => void) {
  const { TurndownService: Service, gfm } = await loadTurndown();
  const options = {
    headingStyle: 'atx',
    codeBlockStyle: 'fenced',
    bulletListMarker: '-',
    emDelimiter: '*',
    hr: '---',
  } as const;
  const main = new Service(options);
  const cells = new Service(options);
  for (const service of [main, cells]) {
    service.use([gfm.strikethrough, gfm.taskListItems]);
    service.remove(['script', 'style', 'noscript', 'template', 'button', 'select', 'textarea']);
    service.remove((node) => /^(IFRAME|OBJECT|EMBED)$/.test(node.nodeName));
    addSharedRules(service);
  }
  main.addRule('table', {
    filter: 'table',
    replacement: (_, node) => `\n\n${tableMarkdown(node as HTMLTableElement, cells, note)}\n\n`,
  });
  main.addRule('paragraphCaption', {
    filter: (node) => node.nodeName === 'P' && node.classList.contains('caption'),
    replacement: CAPTION,
  });
  main.addRule('figcaption', { filter: 'figcaption', replacement: CAPTION });
  return main;
}

/** Converts the body of an already parsed HTML document. The document is modified. */
export async function documentToMd(
  doc: Document,
  ctx: ConversionContext,
  options: HtmlOptions = {},
): Promise<string> {
  const service = await createServices(ctx.note);
  rethrowIfAborted(ctx);
  // Before escaping, which unwraps the spans that may carry the hiding.
  dropHidden(doc.body);
  escapeTextNodes(doc.body);
  const notes = extractNotes(doc.body, options.counter ?? { notes: 0 });
  await extractImages(doc.body, ctx, options);
  let md = service.turndown(doc.body);
  const definitions = notes.map(({ id, element }) => {
    // Turndown ignores the rules for the node it is given, so the note is wrapped.
    const host = doc.createElement('div');
    if (element.nodeName === 'LI') host.append(...Array.from(element.childNodes));
    else host.append(element);
    const text = service.turndown(host);
    const flat = text.replace(/\s+/g, ' ');
    return `[^${id}]: ${flat.replace(/^[\s.:)\]\\]+/, '').trim()}`;
  });
  if (definitions.length) md += `\n\n${definitions.join('\n')}`;
  return md;
}

export async function htmlToMd(
  html: string,
  ctx: ConversionContext,
  options: HtmlOptions = {},
): Promise<string> {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const title = doc.title.trim();
  const md = await documentToMd(doc, ctx, options);
  return title && !/^# /m.test(md) ? `# ${escapeText(title, false)}\n\n${md}` : md;
}
