/** Markdown building, escaping and tidying. */

/** Cells are already Markdown; only what would break the table is changed. */
export function mdTable(rows: readonly (readonly string[])[]): string {
  if (!rows.length) return '';
  const cells = rows.map((row) =>
    Array.from(row, (c) =>
      (c ?? '')
        .replace(/\r\n?|\n/g, '<br>')
        .replace(/(?<!\\)(\\*)\|/g, (m, slashes: string) => (slashes.length % 2 ? m : `${slashes}\\|`))
        .trim(),
    ),
  );
  const width = cells.reduce((max, row) => Math.max(max, row.length), 1);
  const line = (row: string[]) =>
    `| ${Array.from({ length: width }, (_, i) => row[i] ?? '').join(' | ')} |`;
  const [head = [], ...body] = cells;
  const rule = `|${Array<string>(width).fill(' --- ').join('|')}|`;
  return [line(head), rule, ...body.map(line)].join('\n');
}

export function fence(code: string, lang = ''): string {
  let marks = '```';
  while (code.includes(marks)) marks += '`';
  const info = lang.replace(/[^\w+#.-]/g, '');
  return `${marks}${info}\n${code.replace(/(?<![\r\n])[\r\n]+$/, '')}\n${marks}`;
}

const URL_PATTERN = /(\bhttps?:\/\/[^\s<>`[\]"\\]+)/i;
const isSpace = (c: string) => c !== '' && /\s/u.test(c);
const isWord = (c: string) => /[\p{L}\p{N}]/u.test(c);

function escapeRuns(text: string): string {
  const stars = (text.match(/\*/g) ?? []).length;
  const tildes = (text.match(/~/g) ?? []).length;
  return text.replace(/\*+|_+|~+/g, (run: string, at: number) => {
    const before = text.charAt(at - 1);
    const after = text.charAt(at + run.length);
    const mark = run.charAt(0);
    const spaced = isSpace(before) && isSpace(after);
    const inside = isWord(before) && isWord(after);
    if (mark === '_' && (inside || spaced)) return run;
    if (mark === '*' && (spaced || (inside && stars === 1))) return run;
    if (mark === '~' && run.length === 1 && (spaced || tildes === 1)) return run;
    return `\\${mark}`.repeat(run.length);
  });
}

function escapeSegment(text: string): string {
  const basic = text
    .replace(/\\(?=[!-/:-@[-`{-~]|$)/g, '\\\\')
    .replace(/&(?=(#\d+|#x[\da-f]+|[a-z][a-z\d]+);)/gi, '&amp;')
    .replace(/<(?=[A-Za-z/!?]|$)/g, '&lt;')
    .replace(/`/g, '\\`')
    .replace(/\](?=\()/g, '\\]')
    .replace(/\[(?=\^)/g, '\\[');
  return escapeRuns(basic);
}

/** Escapes markers that only mean something at the start of a line. */
export function escapeLineStart(line: string): string {
  return line.replace(
    /^(\s*)(?:(\d{1,9})([.)])(?=\s|$)|(#{1,6}(?=\s|$)|>|[-+*](?=\s|$)|(?:-[ \t]*){2,}$|=+[ \t]*$|(?:_[ \t]*){3,}$|\[(?=[^\]]*\]:)))/,
    (_, space: string, digits?: string, dot?: string, mark?: string) =>
      digits ? `${space}${digits}\\${dot}` : `${space}\\${mark}`,
  );
}

/** Escapes plain document text so none of it turns into HTML or formatting. */
export function escapeText(text: string, lineStart = true): string {
  return text
    .split('\n')
    .map((line, i) => {
      const inline = line
        .split(URL_PATTERN)
        .map((part, k) => (k % 2 ? part : escapeSegment(part)))
        .join('');
      return lineStart || i > 0 ? escapeLineStart(inline) : inline;
    })
    .join('\n');
}

interface Block {
  readonly code: boolean;
  readonly lines: string[];
}

const FENCE_LINE = /^[ \t>]*(`{3,}|~{3,})(.*)$/;

/** Splits Markdown into prose and fenced code, so prose rules never touch code. */
export function splitFences(md: string): Block[] {
  const blocks: Block[] = [];
  let open = '';
  const push = (code: boolean, line: string) => {
    const last = blocks.at(-1);
    if (last && last.code === code) last.lines.push(line);
    else blocks.push({ code, lines: [line] });
  };
  for (const line of md.split('\n')) {
    const match = FENCE_LINE.exec(line);
    const marks = match?.[1] ?? '';
    const rest = match?.[2] ?? '';
    if (open) {
      push(true, line);
      if (marks.startsWith(open) && !rest.trim()) open = '';
    } else if (marks && !(marks.startsWith('`') && rest.includes('`'))) {
      open = marks;
      push(true, line);
    } else push(false, line);
  }
  return blocks;
}

/** The marks that would close a code block left open at the end, else ''. */
export function openFence(md: string): string {
  let open = '';
  for (const line of md.split('\n')) {
    const [, marks = '', rest = ''] = FENCE_LINE.exec(line) ?? [];
    if (open) {
      if (marks.startsWith(open) && !rest.trim()) open = '';
    } else if (marks && !(marks.startsWith('`') && rest.includes('`'))) open = marks;
  }
  return open;
}

/** Applies a change to text outside fenced blocks and inline code spans. */
export function mapProse(md: string, change: (text: string) => string): string {
  return splitFences(md)
    .map((block) => {
      const text = block.lines.join('\n');
      if (block.code) return text;
      return text
        .split(/((?<![\\`])(`+)(?!`)[^\n]*?(?<!`)\2(?!`))/)
        .map((part, i) => (i % 3 === 0 ? change(part) : i % 3 === 1 ? part : ''))
        .join('');
    })
    .join('\n');
}

export const normalizeNewlines = (text: string): string => text.replace(/\r\n?/g, '\n');

function tidyProse(text: string): string {
  return text
    // Zero-width joiners stay: Persian, Indic scripts and emoji need them.
    .replace(/[\u200B\uFEFF\u00AD]/g, '')
    .replace(/\u00a0/g, ' ')
    .replace(/(?<!\\)\*\*\*\*/g, '');
}

function tidyLines(block: string): string {
  return block
    .replace(/^\*\*[ \t]*\*\*$/gm, '')
    .replace(/^#{1,6}[ \t]*$/gm, '')
    .replace(/(?<![ \t])[ \t]+$/gm, (m) => (m === '  ' ? m : ''));
}

function footnoteIds(md: string): Set<string> {
  const ids = new Set<string>();
  for (const block of splitFences(md)) {
    if (block.code) continue;
    for (const line of block.lines) {
      const id = /^\[\^([^[\]\s]+)\]:/.exec(line)?.[1];
      if (id) ids.add(id);
    }
  }
  return ids;
}

export function tidy(md: string): string {
  const clean = mapProse(normalizeNewlines(md), tidyProse);
  const defined = footnoteIds(clean);
  const marked = mapProse(clean, (text) =>
    text.replace(/(?<!\\)\[\^([^[\]\s]+)\](?!:)/g, (m, id: string) =>
      defined.has(id) ? m : `<sup>${id}</sup>`,
    ),
  );
  const lines = splitFences(marked).flatMap(({ code, lines: block }) =>
    (code ? block : tidyLines(block.join('\n')).split('\n')).map((text) => ({ text, code })),
  );
  // Runs of blank lines collapse, but never inside code.
  const out = lines
    .filter((l, i) => l.code || l.text || lines[i - 1]?.code !== false || lines[i - 1]?.text !== '')
    .map((l) => l.text)
    .join('\n');
  return `${out.replace(/^\n+/, '').trimEnd()}\n`;
}

/** Makes footnote ids unique when several documents are joined into one. */
export function scopeFootnotes(md: string, prefix: string): string {
  const defined = footnoteIds(md);
  if (!defined.size) return md;
  return mapProse(md, (text) =>
    text.replace(/(?<!\\)\[\^([^[\]\s]+)\]/g, (m, id: string) =>
      defined.has(id) ? `[^${prefix}-${id}]` : m,
    ),
  );
}

/** A heading whose text comes from a file name or document property. */
export const heading = (level: number, text: string): string =>
  `${'#'.repeat(Math.min(6, Math.max(1, level)))} ${escapeText(text.replace(/\s+/g, ' ').trim(), false)}`;

/** Wraps text in emphasis marks, keeping surrounding spaces outside them. */
export function emphasize(text: string, bold: boolean, italic: boolean): string {
  const body = text.trim();
  if (!body) return text;
  const lead = text.slice(0, text.length - text.trimStart().length);
  const tail = text.slice(text.trimEnd().length);
  const mark = `${bold ? '**' : ''}${italic ? '*' : ''}`;
  return `${lead}${mark}${body}${mark}${tail}`;
}

/** Percent-encodes the characters that would end a Markdown link target early. */
export const encodeUrl = (url: string): string =>
  url.replace(/[\s()<>[\]`\\]/g, (c) => `%${c.charCodeAt(0).toString(16).padStart(2, '0')}`);

/** A link to the web or mail; anything else keeps only its text. */
export function link(label: string, href: string): string {
  if (!label.trim() || !/^(https?:|mailto:)/i.test(href.trim())) return label;
  return `[${label}](${encodeUrl(href.trim())})`;
}
