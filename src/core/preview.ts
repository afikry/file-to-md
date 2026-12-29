/** Markdown to sanitised HTML. The only producer of SanitizedHtml. */
import { stripPictures } from './export';
import { loadMarked, loadPurify } from './libs';
import { openFence } from './markdown';
import type { PictureMode, SanitizedHtml } from './types';

const FORBID_TAGS = (
  'style form iframe frame frameset object embed link meta base button select textarea ' +
  'option video audio source track picture svg math dialog template'
).split(' ');
const FORBID_ATTR = 'class style srcset sizes background poster action formaction ping usemap'.split(' ');

const PREVIEW_LIMIT = 200_000;
const DATA_URI = /data:image\/[\w.+-]+;base64,[A-Za-z0-9+/=]+/g;

/** Long results take seconds to render, so only the start is shown. */
function shorten(markdown: string): { text: string; cut: boolean } {
  // Picture data is one unbroken run that costs little to show, so it is not counted.
  const data: string[] = [];
  const text = markdown.replace(DATA_URI, (uri) => `\uE001${data.push(uri) - 1}\uE001`);
  const cut = text.length > PREVIEW_LIMIT;
  let out = text;
  if (cut) {
    const line = text.lastIndexOf('\n', PREVIEW_LIMIT);
    // A single enormous line is cut between words instead.
    const space = text.lastIndexOf(' ', PREVIEW_LIMIT);
    out = text.slice(0, line > PREVIEW_LIMIT / 2 ? line : space > 0 ? space : PREVIEW_LIMIT);
    const fence = openFence(out);
    if (fence) out += `\n${fence}`;
  }
  return { text: out.replace(/\uE001(\d+)\uE001/g, (m, i) => data[Number(i)] ?? m), cut };
}

function placeholder(doc: Document, text: string): HTMLElement {
  const span = doc.createElement('span');
  span.className = 'picture-placeholder';
  span.textContent = text;
  return span;
}

function fixImage(img: HTMLImageElement, urls: ReadonlyMap<string, string>): void {
  const src = img.getAttribute('src') ?? '';
  const alt = img.getAttribute('alt') || 'Picture';
  if (/^data:image\//i.test(src)) return;
  const name = /^images\/(.+)$/.exec(src)?.[1];
  const url = name ? urls.get(name) : undefined;
  if (url) img.setAttribute('src', url);
  else {
    // Loading a remote picture would tell its host that the file was opened.
    const label = /^(https?:)?\/\//i.test(src) ? 'Remote picture' : 'Picture';
    img.replaceWith(placeholder(img.ownerDocument, `[${label}: ${alt}]`));
  }
}

function fixLink(link: HTMLAnchorElement): void {
  const href = link.getAttribute('href');
  if (href !== null && !/^(https?:|mailto:|#)/i.test(href.trim())) link.removeAttribute('href');
  link.setAttribute('target', '_blank');
  link.setAttribute('rel', 'noopener noreferrer');
}

export async function renderPreview(
  markdown: string,
  urls: ReadonlyMap<string, string>,
  mode: PictureMode,
): Promise<SanitizedHtml> {
  const [marked, purify] = await Promise.all([loadMarked(), loadPurify()]);
  const source = mode === 'none' ? stripPictures(markdown) : markdown;
  const { text, cut } = shorten(source);
  const html = marked.parse(text, { gfm: true, async: false });
  // The fragment belongs to an inert document, so nothing loads while it is edited.
  const fragment = purify.sanitize(html, {
    USE_PROFILES: { html: true },
    FORBID_TAGS,
    FORBID_ATTR,
    SANITIZE_NAMED_PROPS: true,
    RETURN_DOM_FRAGMENT: true,
  });
  const holder = fragment!.ownerDocument!.createElement('div');
  holder.append(fragment!);
  for (const input of Array.from(holder.querySelectorAll('input'))) {
    if (input.getAttribute('type') !== 'checkbox') input.remove();
    else input.setAttribute('disabled', '');
  }
  holder.querySelectorAll('img').forEach((img) => fixImage(img, urls));
  holder.querySelectorAll('a').forEach(fixLink);
  if (cut) {
    const notice = holder.ownerDocument.createElement('p');
    const strong = holder.ownerDocument.createElement('strong');
    strong.textContent = 'This preview is shortened. The download is complete.';
    notice.append(strong);
    holder.append(notice);
  }
  return holder.innerHTML as SanitizedHtml;
}
