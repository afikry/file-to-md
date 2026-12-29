/** Charts and embedded media of Office and OpenDocument packages. */
import { rethrowIfAborted, yieldToUi } from './context';
import { escapeText, mdTable } from './markdown';
import { natural, stem } from './text';
import type { ConversionContext } from './types';
import { kids, tag, tags, xml } from './xml';
import type { Archive } from './zip';

/** Point indexes come from the file, so they are capped before sizing arrays. */
const MAX_POINTS = 10_000;

export type ResolveRange = (formula: string) => string[] | null;

function points(el: Element | undefined, resolve?: ResolveRange): string[] {
  if (!el) return [];
  const out: string[] = [];
  const cached = tags(el, 'pt');
  for (const p of cached) {
    const at = Number(p.getAttribute('idx'));
    if (at >= 0 && at < MAX_POINTS) out[at] = tag(p, 'v')?.textContent ?? '';
  }
  if (!cached.length) {
    const value = tag(el, 'v');
    if (value) out.push(value.textContent ?? '');
    else if (resolve) {
      const formula = tag(el, 'f')?.textContent;
      if (formula) return resolve(formula) ?? [];
    }
  }
  return Array.from(out, (v) => v ?? '');
}

const cellText = (value: string) => escapeText(value, false);

/** A chart part as a data table, built from the values saved with it. */
export function chartMd(source: string, resolve?: ResolveRange): string {
  const doc = xml(source);
  const plot = tag(doc, 'plotArea');
  if (!plot) return '';
  const kind = kids(plot).map((c) => c.localName).find((n) => n.endsWith('Chart')) ?? 'chart';
  const title = tags(tag(doc, 'title'), 't').map((t) => t.textContent).join('').trim();
  let categories: string[] = [];
  const series = tags(doc, 'ser').map((s, i) => {
    const own = points(tag(s, 'cat') ?? tag(s, 'xVal'), resolve);
    if (own.length > categories.length) categories = own;
    return {
      name: points(tag(s, 'tx'), resolve)[0] || `Series ${i + 1}`,
      values: points(tag(s, 'val') ?? tag(s, 'yVal'), resolve),
    };
  });
  if (!series.length) return '';
  const length = series.reduce((n, s) => Math.max(n, s.values.length), categories.length);
  const rows = [['Category', ...series.map((s) => cellText(s.name))]];
  for (let i = 0; i < length; i++) {
    rows.push([
      cellText(categories[i] || String(i + 1)),
      ...series.map((s) => cellText(s.values[i] ?? '')),
    ]);
  }
  const label = kind.replace(/([A-Z])/g, ' $1').toLowerCase();
  const head = `**Chart${title ? `: ${cellText(title)}` : ''}** (${cellText(label)})`;
  return length ? `${head}\n\n${mdTable(rows)}` : `${head} (no saved values to show)`;
}

/** An OpenDocument chart object, which keeps a copy of its data as a table. */
export function odfChartMd(source: string): string {
  const doc = xml(source);
  // office:chart wraps chart:chart, which is the one carrying the class.
  const chart = tags(doc, 'chart').find((c) => c.hasAttribute('chart:class'));
  const table = tags(doc, 'table').find((t) => t.localName === 'table');
  if (!chart || !table) return '';
  const rows = tags(table, 'table-row')
    .slice(0, MAX_POINTS)
    .map((row) =>
      kids(row, 'table-cell')
        .slice(0, 100)
        .map((cell) => cellText((tag(cell, 'p')?.textContent ?? '').trim())),
    );
  if (!rows.length) return '';
  if (rows[0] && !rows[0][0]) rows[0][0] = 'Category';
  const heading = kids(chart, 'title')[0]?.textContent?.trim();
  const kind = (chart.getAttribute('chart:class') ?? '').replace(/^.*:/, '');
  return `**Chart${heading ? `: ${cellText(heading)}` : ''}** (${cellText(kind)} chart)\n\n${mdTable(rows)}`;
}

export interface Extras {
  readonly charts: RegExp;
  readonly media?: RegExp;
  readonly resolve?: ResolveRange;
  readonly toMarkdown?: (source: string) => string;
}

/** Appendix sections for charts and pictures the main conversion does not see. */
export async function zipExtras(
  zip: Archive,
  ctx: ConversionContext,
  { charts, media, resolve, toMarkdown }: Extras,
): Promise<string> {
  const out: string[] = [];
  const found: string[] = [];
  for (const name of zip.names.filter((n) => charts.test(n)).sort(natural)) {
    const source = (await zip.text(name)) ?? '';
    const md = toMarkdown ? toMarkdown(source) : chartMd(source, resolve);
    if (md) found.push(md);
  }
  if (found.length) out.push(`## Charts\n\n${found.join('\n\n')}`);
  const pictures: string[] = [];
  for (const name of media ? zip.names.filter((n) => media.test(n)).sort(natural) : []) {
    const blob = await zip.blob(name);
    if (!blob) continue;
    const ext = name.slice(name.lastIndexOf('.') + 1).toLowerCase();
    pictures.push(ctx.assets.ref(ctx.assets.add(blob, { ext, alt: stem(name) })));
    await yieldToUi();
    rethrowIfAborted(ctx);
  }
  if (pictures.length) out.push(`## Images\n\n${pictures.join('\n\n')}`);
  return out.join('\n\n');
}
