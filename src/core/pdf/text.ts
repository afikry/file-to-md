/** Joining wrapped text and writing the final Markdown. */
import { escapeText } from '../markdown';
import { DOC_REF, REF, SUP, type Block } from './model';

const CJK = /[\u2e80-\u303f\u3040-\u30ff\u3400-\u9fff\uf900-\ufaff\uff00-\uffef]/;

const COMPOUND = /\p{L}+(?:-\p{L}+)+/gu;

/** Hyphenated words the document writes inside a line. */
export function hyphenatedWords(texts: readonly string[]): Set<string> {
  return new Set(texts.flatMap((t) => t.toLowerCase().match(COMPOUND) ?? []));
}

/** Whether a line-end hyphen belongs to the word rather than to the line break. */
function isCompound(a: string, b: string, known: ReadonlySet<string>): boolean {
  const head = /[\p{L}-]*\p{L}(?=-$)/u.exec(a)?.[0] ?? '';
  const tail = /^\p{L}+/u.exec(b)?.[0] ?? '';
  return head.includes('-') || known.has(`${head}-${tail}`.toLowerCase());
}

/** Joins two lines of one paragraph, mending hyphenation and CJK wrapping. */
export function joinWrapped(a: string, b: string, known: ReadonlySet<string> = new Set()): string {
  if (/\p{L}-$/u.test(a) && /^\p{Ll}/u.test(b)) return (isCompound(a, b, known) ? a : a.slice(0, -1)) + b;
  if (CJK.test(a.slice(-1)) && CJK.test(b.charAt(0))) return a + b;
  return `${a} ${b}`;
}

/** Joins a paragraph that was cut by a column or page break. */
export function joinBroken(blocks: readonly Block[], known?: ReadonlySet<string>): Block[] {
  const out: Block[] = [];
  let last: Block | null = null;
  for (const block of blocks) {
    if (block.kind === 'p' && last && !/[.!?:;"”’)\]]$/.test(last.text) && /^[\p{Ll}(]/u.test(block.text)) {
      last.text = joinWrapped(last.text, block.text, known);
      continue;
    }
    const copy = { ...block };
    out.push(copy);
    if (copy.kind === 'p') last = copy;
    else if (!['fig', 'tbl', 'mark', 'cap', 'note'].includes(copy.kind)) last = null;
  }
  return out;
}

/**
 * Gives each footnote of a page an id that is unique in the document, so notes
 * that restart at 1 on every page are all kept. A reference without a footnote
 * on its page becomes a plain superscript.
 */
export function createNoteIds(): (page: readonly Block[]) => void {
  const used = new Set<string>();
  return (page) => {
    const local = new Map<string, string>();
    for (const block of page) {
      if (block.kind !== 'note' || !block.id) continue;
      let id = block.id;
      for (let n = 2; used.has(id); n++) id = `${block.id}-${n}`;
      used.add(id);
      local.set(block.id, id);
      block.id = id;
    }
    const pattern = new RegExp(`${REF}([^${REF}]*)${REF}`, 'g');
    for (const block of page) {
      block.text = block.text.replace(pattern, (_, n: string) => {
        const id = local.get(n);
        return id ? `${DOC_REF}${id}${DOC_REF}` : `${SUP}${n}${SUP}`;
      });
    }
  };
}

const withRefs = (markdown: string): string =>
  markdown
    .replace(new RegExp(`${DOC_REF}([^${DOC_REF}]*)${DOC_REF}`, 'g'), '[^$1]')
    .replace(new RegExp(`${SUP}([^${SUP}]*)${SUP}`, 'g'), (_, n: string) => `<sup>${n.replace(/\*/g, '\\*')}</sup>`)
    .replaceAll('</sup><sup>', ',');

function print(block: Block): string {
  const text = block.text;
  switch (block.kind) {
    case 'h':
      return `${'#'.repeat(block.level ?? 1)} ${escapeText(text, false)}`;
    case 'li': {
      const [, marker = '', rest = text] = /^(\S+)\s+(.*)$/.exec(text) ?? [];
      return `${marker} ${escapeText(rest, false)}`;
    }
    case 'cap':
      return `*${escapeText(text.replace(/\*/g, ''), false)}*`;
    case 'p':
      return escapeText(text);
    default:
      return text;
  }
}

export function toMarkdown(blocks: readonly Block[]): string {
  const body = blocks.filter((b) => b.kind !== 'note');
  const md = body
    .map((b, i) => (i ? (b.kind === 'li' && body[i - 1]?.kind === 'li' ? '\n' : '\n\n') : '') + print(b))
    .join('');
  const notes = blocks
    .filter((b) => b.kind === 'note')
    .map((b) => `[^${b.id}]: ${escapeText(b.text, false)}`)
    .join('\n');
  return withRefs([md, notes].filter(Boolean).join('\n\n'));
}
