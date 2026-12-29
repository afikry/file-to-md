/** Collects RTF text runs into paragraphs, tables and footnotes, then writes Markdown. */
import { emphasize, escapeLineStart, escapeText, link, mdTable } from '../markdown';

export interface Format {
  readonly bold: boolean;
  readonly italic: boolean;
  readonly href: string;
}

interface Run extends Format {
  text: string;
  /** Already Markdown, such as a picture or a footnote mark. */
  readonly raw?: boolean;
}

export interface ParagraphInfo {
  heading: number;
  level: number;
  marker: string;
  inTable: boolean;
}

export const newParagraph = (): ParagraphInfo => ({ heading: 0, level: 0, marker: '', inTable: false });

interface Block {
  readonly md: string;
  readonly list?: boolean;
}

function render(runs: readonly Run[], plain: boolean): string {
  const merged: Run[] = [];
  for (const run of runs) {
    const last = merged.at(-1);
    const same =
      last && !last.raw && !run.raw && last.href === run.href &&
      (plain || (last.bold === run.bold && last.italic === run.italic));
    if (same) last.text += run.text;
    else merged.push({ ...run });
  }
  let out = '';
  let label = '';
  merged.forEach((run, i) => {
    let text = run.text;
    if (!run.raw) {
      text = escapeText(text.replace(/[ \t]+/g, ' '), false);
      if (!plain) text = emphasize(text, run.bold, run.italic);
    }
    if (!run.href) out += text;
    else {
      label += text;
      if (merged[i + 1]?.href !== run.href) {
        out += link(label, run.href);
        label = '';
      }
    }
  });
  return out.trim();
}

/** One flow of text: the body, or the inside of a footnote. */
export class Flow {
  info = newParagraph();
  private runs: Run[] = [];
  private blocks: Block[] = [];
  private cells: string[] = [];
  private cell: string[] = [];
  private rows: string[][] = [];

  add(text: string, format: Format, raw = false): void {
    this.runs.push({ ...format, text, raw });
  }

  private take(): string {
    const md = render(this.runs, this.info.heading > 0);
    this.runs = [];
    return md;
  }

  private endTable(): void {
    if (this.rows.length) this.blocks.push({ md: mdTable(this.rows) });
    this.rows = [];
  }

  endParagraph(): void {
    const md = this.take();
    if (this.info.inTable) {
      if (md) this.cell.push(md);
      return;
    }
    this.endTable();
    if (!md) return;
    const { heading, level, marker } = this.info;
    if (heading) this.blocks.push({ md: `${'#'.repeat(Math.min(6, heading))} ${md}` });
    else if (marker) {
      this.blocks.push({ md: `${'   '.repeat(level)}${marker} ${md}`, list: true });
    } else this.blocks.push({ md: escapeLineStart(md) });
  }

  endCell(): void {
    const md = this.take();
    if (md) this.cell.push(md);
    this.cells.push(this.cell.join('<br>'));
    this.cell = [];
  }

  endRow(): void {
    this.rows.push(this.cells);
    this.cells = [];
  }

  markdown(): string {
    this.info.inTable = false;
    this.endParagraph();
    this.endTable();
    return this.blocks
      .map((b, i, all) => (i ? (b.list && all[i - 1]!.list ? '\n' : '\n\n') : '') + b.md)
      .join('');
  }
}
