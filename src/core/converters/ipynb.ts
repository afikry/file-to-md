import { htmlToMd } from '../html';
import { fence } from '../markdown';
import { b64bytes, decodeText } from '../text';
import { rethrowIfAborted, yieldToUi } from '../context';
import { ConversionError, type ConversionContext, type Converter } from '../types';

interface Output {
  output_type?: string;
  text?: unknown;
  traceback?: unknown[];
  data?: Record<string, unknown>;
}

interface Cell {
  cell_type?: string;
  source?: unknown;
  outputs?: Output[];
  attachments?: Record<string, Record<string, unknown>>;
}

interface Notebook {
  cells?: Cell[];
  metadata?: { kernelspec?: { language?: string }; language_info?: { name?: string } };
}

const join = (v: unknown): string => (Array.isArray(v) ? v.join('') : String(v ?? ''));
// eslint-disable-next-line no-control-regex
const ANSI = /\x1b\[[0-?]*[ -/]*[@-~]/g;

function picture(ctx: ConversionContext, data: string, type: string, alt: string) {
  return ctx.assets.add(new Blob([b64bytes(data)], { type }), { alt });
}

function markdownCell(cell: Cell, ctx: ConversionContext): string {
  return join(cell.source).replace(/\]\(attachment:([^)\]]+)\)/g, (whole, name: string) => {
    const attachment = cell.attachments && Object.hasOwn(cell.attachments, name)
      ? cell.attachments[name]
      : undefined;
    const type = attachment && Object.keys(attachment)[0];
    if (!attachment || !type) return whole;
    return `](images/${picture(ctx, join(attachment[type]), type, name).name})`;
  });
}

async function richOutput(data: Record<string, unknown>, ctx: ConversionContext): Promise<string> {
  const type = ['image/png', 'image/jpeg', 'image/gif'].find((k) => data[k]);
  if (type) return ctx.assets.ref(picture(ctx, join(data[type]), type, 'Output figure'));
  if (data['image/svg+xml']) {
    const blob = new Blob([join(data['image/svg+xml'])], { type: 'image/svg+xml' });
    return ctx.assets.ref(ctx.assets.add(blob, { ext: 'svg', alt: 'Output figure' }));
  }
  if (data['text/markdown']) return join(data['text/markdown']);
  const html = join(data['text/html']);
  if (/<table[\s>]/i.test(html)) return (await htmlToMd(html, ctx)).trim();
  return data['text/plain'] ? fence(join(data['text/plain']), 'text') : '';
}

async function codeCell(cell: Cell, language: string, ctx: ConversionContext): Promise<string[]> {
  const out: string[] = [];
  const source = join(cell.source);
  if (source.trim()) out.push(fence(source, language));
  for (const output of cell.outputs ?? []) {
    if (output.output_type === 'stream') {
      out.push(fence(join(output.text).replace(ANSI, ''), 'text'));
    } else if (output.output_type === 'error') {
      out.push(fence((output.traceback ?? []).join('\n').replace(ANSI, ''), 'text'));
    } else if (output.data) out.push(await richOutput(output.data, ctx));
  }
  return out;
}

function parse(text: string): Notebook {
  try {
    const value: unknown = JSON.parse(text);
    if (value && typeof value === 'object') return value as Notebook;
  } catch (cause) {
    throw new ConversionError('invalid-json', 'This notebook is not valid JSON.', { cause });
  }
  throw new ConversionError('invalid-json', 'This file is not a notebook.');
}

export const convertIpynb: Converter = async (source, ctx) => {
  const notebook = parse(decodeText(source.buffer));
  const { metadata } = notebook;
  const language = String(
    metadata?.kernelspec?.language || metadata?.language_info?.name || 'python',
  );
  const out: string[] = [];
  for (const [i, cell] of (Array.isArray(notebook.cells) ? notebook.cells : []).entries()) {
    if (i % 50 === 49) await yieldToUi();
    rethrowIfAborted(ctx);
    if (cell.cell_type === 'markdown') out.push(markdownCell(cell, ctx));
    else if (cell.cell_type === 'code') out.push(...(await codeCell(cell, language, ctx)));
    else if (join(cell.source).trim()) out.push(fence(join(cell.source)));
  }
  return out.filter(Boolean).join('\n\n');
};
