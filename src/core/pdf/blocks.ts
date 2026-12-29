/** Turns one page's flow of lines and placed items into headings, paragraphs and lists. */
import { isHeading, type HeadingLevels } from './layout';
import { REF, type Block, type FlowItem, type Line } from './model';
import { joinWrapped } from './text';
import { alignedRuns } from './tables';

export interface Style {
  readonly body: number;
  readonly levels: HeadingLevels;
  /** Lines below this height may be footnote definitions. */
  readonly noteZone: number;
  /** Hyphenated words of the whole document. */
  readonly hyphenated?: ReadonlySet<string>;
}

interface Paragraph {
  readonly block: Block;
  /** Baseline of the latest line. */
  y: number;
  readonly size: number;
  readonly left: number;
  lastLeft: number;
  right: number;
  lastRight: number;
  count: number;
}

interface State {
  readonly out: Block[];
  readonly refs: ReadonlySet<string>;
  readonly lead: number;
  readonly hyphenated: ReadonlySet<string> | undefined;
  open: Paragraph | null;
  note: { block: Block; size: number; y: number } | null;
  heading: { block: Block; y: number } | null;
}

/** Replaces runs of aligned lines with one table item. */
function withTables(flow: readonly FlowItem[], style: Style): FlowItem[] {
  const out: FlowItem[] = [];
  let lines: Line[] = [];
  const flush = () => {
    let from = 0;
    for (const run of alignedRuns(lines, (l) => isHeading(l, style.body))) {
      out.push(...lines.slice(from, run.start).map((line) => ({ kind: 'line' as const, line })));
      out.push({ kind: 'tbl', box: [0, 0, 0, 0], markdown: run.markdown });
      from = run.end;
    }
    out.push(...lines.slice(from).map((line) => ({ kind: 'line' as const, line })));
    lines = [];
  };
  for (const item of flow) {
    if (item.kind === 'line') lines.push(item.line);
    else {
      flush();
      out.push(item);
    }
  }
  flush();
  return out;
}

/** Typical distance between the baselines of wrapped lines. */
function leading(flow: readonly FlowItem[], body: number): number {
  const lines = flow.flatMap((f) => (f.kind === 'line' ? [f.line] : []));
  const gaps: number[] = [];
  lines.forEach((line, i) => {
    const prev = lines[i - 1];
    if (!prev) return;
    const d = prev.y - line.y;
    if (d > line.size * 0.8 && d < line.size * 2.5 && Math.abs(line.size - prev.size) < 0.6) gaps.push(d);
  });
  gaps.sort((a, b) => a - b);
  return gaps[Math.floor(gaps.length * 0.3)] ?? body * 1.2;
}

function close(state: State): void {
  state.open = null;
  state.note = null;
  state.heading = null;
}

/** Definitions start with a raised number, or with a number some line refers to. */
function footnote(line: Line, state: State, style: Style): boolean {
  const small = line.size < style.body * 0.95;
  let id = line.note;
  let text = line.text;
  if (!id && small && line.y < style.noteZone) {
    const match = /^(\d{1,3})(?:[.)]?\s+|(?=\p{Lu}))(.+)$/u.exec(text);
    if (match?.[1] && state.refs.has(match[1])) [id, text] = [match[1], match[2] ?? ''];
  }
  if (id && small) {
    close(state);
    const block: Block = { kind: 'note', id, text };
    state.out.push(block);
    state.note = { block, size: line.size, y: line.y };
    return true;
  }
  const note = state.note;
  if (!note || Math.abs(line.size - note.size) >= 0.6) return false;
  const step = note.y - line.y;
  if (step <= 0 || step > note.size * 2) return false;
  note.block.text = joinWrapped(note.block.text, line.text, state.hyphenated);
  note.y = line.y;
  return true;
}

function addHeading(line: Line, level: number, text: string, state: State): void {
  const prev = state.heading;
  const wraps = prev && prev.block.level === level && prev.y - line.y > 0 && prev.y - line.y < line.size * 1.5;
  state.open = null;
  state.note = null;
  if (wraps) {
    prev.block.text = joinWrapped(prev.block.text, text, state.hyphenated);
    prev.y = line.y;
    return;
  }
  const block: Block = { kind: 'h', level, text };
  state.out.push(block);
  state.heading = { block, y: line.y };
}

function isBoldHeading(line: Line, next: Line | undefined, state: State): boolean {
  const t = line.text;
  if (!line.bold || t.length >= 90 || t.split(' ').length > 12 || /[.,;:]$/.test(t)) return false;
  const open = state.open;
  if (open && open.y - line.y <= state.lead * 1.25 && open.block.kind !== 'li') return false;
  const blockOfBold =
    next && next.bold && Math.abs(next.size - line.size) < 0.6 && line.y - next.y < state.lead * 1.3;
  return /\p{L}/u.test(t) && !blockOfBold;
}

const BULLET = /^(?:[•●▪◦■□➢►✓·–—*]\s*|-\s+)(.+)$/;
const ORDERED = /^(\(?\d{1,3}[.)]|\(?[a-z][.)])\s+\S/;

function startParagraph(line: Line, kind: 'p' | 'li', text: string, state: State): void {
  const block: Block = { kind, text };
  state.out.push(block);
  state.heading = null;
  state.open = {
    block,
    y: line.y,
    size: line.size,
    left: line.x0,
    lastLeft: line.x0,
    right: line.x1,
    lastRight: line.x1,
    count: 1,
  };
}

function continues(open: Paragraph, line: Line, lead: number): boolean {
  const gap = open.y - line.y;
  if (gap <= 0 || gap >= lead * 1.35 + 0.5 || Math.abs(line.size - open.size) >= 1.2) return false;
  if (open.block.kind === 'li') return line.x0 >= open.left - 2;
  if (open.count > 1 && line.x0 > open.lastLeft + line.size * 0.8) return false;
  const short = open.lastRight - open.lastLeft < (open.right - open.left) * 0.6;
  return !(open.count >= 2 && short && /[.!?:"”。！？]$/.test(open.block.text));
}

const DASH = /^[–—-]\s/;

/** A dash that carries a sentence over to the next line, not one that opens a list. */
function isRunOnDash(line: Line, next: Line | undefined, state: State): boolean {
  const open = state.open;
  if (!open || !DASH.test(line.text) || /[.!?:;]$/.test(open.block.text)) return false;
  const gap = open.y - line.y;
  if (gap <= 0 || gap > state.lead * 1.15 || Math.abs(line.size - open.size) >= 0.6) return false;
  // Another dash line right below, at the same indent, means a list.
  if (next && DASH.test(next.text) && Math.abs(next.x0 - line.x0) < 2) return false;
  if (open.block.kind === 'li') return line.x0 > open.left + 2;
  const indented = open.count === 1 && open.lastLeft > line.x0 && open.lastLeft - line.x0 < line.size * 4;
  return Math.abs(line.x0 - open.lastLeft) < 2 || indented;
}

function append(open: Paragraph, line: Line, text: string, state: State): void {
  open.block.text = joinWrapped(open.block.text, text, state.hyphenated);
  open.y = line.y;
  open.lastLeft = line.x0;
  open.right = Math.max(open.right, line.x1);
  open.lastRight = line.x1;
  open.count++;
}

function addText(line: Line, next: Line | undefined, state: State): void {
  const text = line.note ? `${REF}${line.note}${REF}${line.text}` : line.text;
  const open = state.open;
  if (open && isRunOnDash(line, next, state)) {
    append(open, line, text, state);
    return;
  }
  const bullet = BULLET.exec(text);
  if (bullet || ORDERED.test(text)) {
    const item = bullet ? `- ${bullet[1]}` : text.replace(/^\((\d+)\)/, '$1.');
    startParagraph(line, 'li', item, state);
    return;
  }
  if (!open || !continues(open, line, state.lead)) startParagraph(line, 'p', text, state);
  else append(open, line, text, state);
}

function addLine(line: Line, next: Line | undefined, state: State, style: Style): void {
  if (footnote(line, state, style)) return;
  state.note = null;
  if (isHeading(line, style.body)) addHeading(line, style.levels.of(line.size), line.text, state);
  else if (isBoldHeading(line, next, state)) addHeading(line, style.levels.sub, line.text, state);
  else addText(line, next, state);
}

const CAPTION = /^(Figure|Fig\.|Table|Exhibit|Chart|Source)\s*\d*[.:]/i;

export function buildBlocks(flow: readonly FlowItem[], style: Style): Block[] {
  const items = withTables(flow, style);
  const refs = new Set<string>();
  for (const item of items) {
    if (item.kind !== 'line') continue;
    for (const part of item.line.text.split(REF).filter((_, i) => i % 2)) refs.add(part);
  }
  const lead = leading(items, style.body);
  const { hyphenated } = style;
  const state: State = { out: [], refs, lead, hyphenated, open: null, note: null, heading: null };
  items.forEach((item, i) => {
    if (item.kind !== 'line') {
      close(state);
      state.out.push({ kind: item.kind, text: item.markdown });
      return;
    }
    const next = items[i + 1];
    addLine(item.line, next?.kind === 'line' ? next.line : undefined, state, style);
  });
  return state.out.map((b) =>
    b.kind === 'p' && b.text.length < 300 && CAPTION.test(b.text) ? { kind: 'cap', text: b.text } : b,
  );
}
