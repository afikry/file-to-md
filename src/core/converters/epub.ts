import { rethrowIfAborted, yieldToUi } from '../context';
import { documentToMd } from '../html';
import { heading } from '../markdown';
import { decodeText, safeDecodeUri } from '../text';
import { ConversionError, type Asset, type Converter } from '../types';
import { tag, tags, xml } from '../xml';
import { openZip, resolvePath, type Archive } from '../zip';

/** Copies an XHTML tree into an HTML document, where element names behave as HTML. */
function toHtml(source: Element): Document {
  const doc = document.implementation.createHTMLDocument('');
  const stack: [Node, Node][] = [[source, doc.body]];
  while (stack.length) {
    const [from, to] = stack.pop()!;
    for (const child of Array.from(from.childNodes)) {
      if (child.nodeType === 3 || child.nodeType === 4) {
        to.appendChild(doc.createTextNode(child.nodeValue ?? ''));
      } else if (child.nodeType === 1) {
        const el = child as Element;
        const namespace = el.namespaceURI ?? 'http://www.w3.org/1999/xhtml';
        const copy = doc.createElementNS(namespace, el.localName);
        for (const a of Array.from(el.attributes)) {
          try {
            copy.setAttribute(a.name, a.value);
          } catch {
            // Names that are legal in XML but not in HTML carry nothing we use.
          }
        }
        to.appendChild(copy);
        stack.push([el, copy]);
      }
    }
  }
  return doc;
}

/** XHTML first: the HTML parser lets <title/> or <script/> swallow a chapter. */
export function parseChapter(source: string): Document {
  const strict = new DOMParser().parseFromString(
    source.replace(/&nbsp;/g, '&#160;'),
    'application/xhtml+xml',
  );
  const body = tag(strict, 'body');
  if (body && !strict.getElementsByTagName('parsererror').length) return toHtml(body);
  const closed = source.replace(/<(title|script|style|textarea)\b([^<>]*)\/>/gi, '<$1$2></$1>');
  return new DOMParser().parseFromString(closed.replace(/^<\?xml[^>]*>/, ''), 'text/html');
}

async function readPackage(zip: Archive) {
  const container = await zip.text('META-INF/container.xml');
  const path = tag(xml(container ?? ''), 'rootfile')?.getAttribute('full-path');
  const source = path ? await zip.text(path) : null;
  if (!path || !source) {
    throw new ConversionError('damaged', 'This EPUB has no readable table of contents.');
  }
  const opf = xml(source);
  const manifest = new Map<string, string>();
  for (const item of tags(opf, 'item')) {
    const href = safeDecodeUri(item.getAttribute('href') ?? '');
    manifest.set(item.getAttribute('id') ?? '', resolvePath(path, href));
  }
  const spine = tags(opf, 'itemref')
    .map((r) => manifest.get(r.getAttribute('idref') ?? ''))
    .filter((p): p is string => !!p);
  // A chapter listed again would only repeat its text.
  return { spine: [...new Set(spine)], title: (tag(opf, 'title')?.textContent ?? '').trim() };
}

export const convertEpub: Converter = async (source, ctx) => {
  const zip = await openZip(source.buffer, ctx);
  const { spine, title } = await readPackage(zip);
  const counter = { notes: 0 };
  const chapters: string[] = [];
  const pictures = new Map<Blob, Asset>();
  const blobs = new Map<string, Promise<Blob | null>>();
  const picture = (path: string) => {
    let blob = blobs.get(path);
    if (!blob) blobs.set(path, (blob = zip.blob(path)));
    return blob;
  };
  for (const [i, path] of spine.entries()) {
    await yieldToUi();
    rethrowIfAborted(ctx);
    ctx.progress(i / spine.length, `Chapter ${i + 1} of ${spine.length}`);
    const data = await zip.bytes(path);
    if (!data) continue;
    const md = (
      await documentToMd(parseChapter(decodeText(data)), ctx, {
        counter,
        pictures,
        resolve: (src) => picture(resolvePath(path, safeDecodeUri(src))),
      })
    ).trim();
    if (md) chapters.push(md);
  }
  const head = title ? heading(1, title) : '';
  // A title page usually repeats the book title; one copy is enough.
  if (head && chapters[0]?.split('\n')[0] === head) return chapters.join('\n\n---\n\n');
  return [head, chapters.join('\n\n---\n\n')].filter(Boolean).join('\n\n');
};
