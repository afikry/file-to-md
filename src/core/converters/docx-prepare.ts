/** Rewrites what mammoth would drop: equations, and empty lines inside code. */
import { loadJszip } from '../libs';
import { tag, tags, xml } from '../xml';
import type { Archive } from '../zip';
import { ommlToLatex } from './math-latex';

const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const PARTS = ['word/document.xml', 'word/footnotes.xml', 'word/endnotes.xml'];
const CODE_STYLE = /^(source code|preformatted text|html preformatted)$/i;
/** Private-use marks survive Markdown escaping and are replaced at the end. */
const BLANK = '\ue012';

export interface Prepared {
  readonly buffer: ArrayBuffer;
  readonly math: readonly string[];
}

export const restore = (md: string, math: readonly string[]): string =>
  md
    .replace(/\ue010(\d+)\ue011/g, (_, i: string) => math[Number(i)] ?? '')
    .replaceAll(BLANK, '');

async function codeStyles(zip: Archive): Promise<Set<string>> {
  const source = await zip.text('word/styles.xml');
  const found = source ? tags(xml(source), 'style') : [];
  return new Set(
    found
      .filter((s) => CODE_STYLE.test(tag(s, 'name')?.getAttribute('w:val') ?? ''))
      .map((s) => s.getAttribute('w:styleId') ?? ''),
  );
}

function textRun(doc: Document, text: string): Element {
  const run = doc.createElementNS(W, 'w:r');
  const t = doc.createElementNS(W, 'w:t');
  t.textContent = text;
  run.appendChild(t);
  return run;
}

function rewrite(doc: Document, styles: ReadonlySet<string>, math: string[]): boolean {
  let changed = false;
  const replace = (el: Element, latex: string[], mark: '$' | '$$') => {
    const marked = latex
      .map((l) => l.replace(/\s+/g, ' ').trim())
      .filter(Boolean)
      .map((l) => `\ue010${math.push(`${mark}${l}${mark}`) - 1}\ue011`);
    let node: Element = textRun(doc, marked.join(' '));
    if (el.parentElement?.localName === 'body') {
      const paragraph = doc.createElementNS(W, 'w:p');
      paragraph.appendChild(node);
      node = paragraph;
    }
    el.replaceWith(node);
    changed = true;
  };
  for (const para of tags(doc, 'oMathPara')) {
    replace(para, tags(para, 'oMath').map((m) => ommlToLatex(m)), '$$');
  }
  for (const equation of tags(doc, 'oMath')) {
    if (equation.isConnected) replace(equation, [ommlToLatex(equation)], '$');
  }
  if (styles.size) {
    for (const p of tags(doc, 'p')) {
      const style = tag(p, 'pStyle')?.getAttribute('w:val');
      if (!style || !styles.has(style) || tag(p, 't') || tag(p, 'br')) continue;
      p.appendChild(textRun(doc, BLANK));
      changed = true;
    }
  }
  return changed;
}

export async function prepareDocx(zip: Archive, buffer: ArrayBuffer): Promise<Prepared> {
  const styles = await codeStyles(zip);
  const math: string[] = [];
  const changes = new Map<string, string>();
  for (const path of PARTS) {
    const source = await zip.text(path);
    if (!source || (!styles.size && !source.includes('oMath'))) continue;
    const doc = xml(source);
    if (rewrite(doc, styles, math)) changes.set(path, new XMLSerializer().serializeToString(doc));
  }
  if (!changes.size) return { buffer, math };
  const Jszip = await loadJszip();
  const copy = await Jszip.loadAsync(buffer);
  for (const [path, source] of changes) copy.file(path, source);
  return { buffer: await copy.generateAsync({ type: 'arraybuffer' }), math };
}
