import { describe, expect, it, vi } from 'vitest';
import JSZip from 'jszip';
import { createContext } from './context';
import { toConversionError } from './errors';
import { capCanvasSize, canvasToBlob, cleanSvg, optimizeAssets } from './images';
import { readBlobText } from './text';
import { ConversionError, DEFAULT_SETTINGS } from './types';
import { createBudget, openZip, resolvePath } from './zip';

const signal = () => new AbortController().signal;
const limits = () => ({ budget: createBudget(), signal: signal() });

async function archive(entries: Record<string, string>) {
  const zip = new JSZip();
  for (const [k, v] of Object.entries(entries)) zip.file(k, v, { compression: 'DEFLATE' });
  return zip.generateAsync({ type: 'arraybuffer' });
}

describe('archive limits', () => {
  it('counts bytes while inflating and stops at the budget', async () => {
    const data = await archive({ 'big.txt': 'a'.repeat(100_000) });
    const zip = await openZip(data, { budget: createBudget(50_000), signal: signal() });
    await expect(zip.text('big.txt')).rejects.toMatchObject({ code: 'archive-limit' });
  });
  it('limits single entries and counts each entry once', async () => {
    const data = await archive({ a: 'x'.repeat(1000) });
    const small = await openZip(data, { ...limits(), maxEntryBytes: 10 });
    await expect(small.preflight()).rejects.toMatchObject({ code: 'archive-limit' });
    const zip = await openZip(data, { budget: createBudget(1500), signal: signal() });
    await zip.preflight();
    expect(await zip.text('a')).toHaveLength(1000);
  });
  it('rejects too many entries and honours cancellation', async () => {
    const many = Object.fromEntries(Array.from({ length: 10_001 }, (_, i) => [`f${i}`, '']));
    await expect(openZip(await archive(many), limits())).rejects.toMatchObject({ code: 'archive-limit' });
    const controller = new AbortController();
    const zip = await openZip(await archive({ a: 'b' }), { budget: createBudget(), signal: controller.signal });
    controller.abort();
    await expect(zip.text('a')).rejects.toMatchObject({ name: 'AbortError' });
  }, 30_000);
  it('does not find prototype names', async () => {
    const zip = await openZip(await archive({ a: 'b' }), limits());
    expect(zip.has('constructor')).toBe(false);
    expect(await zip.bytes('missing')).toBeNull();
    expect(await zip.blob('missing')).toBeNull();
  });
  it('keeps relative paths inside the archive', () => {
    expect(resolvePath('a/b/c.xml', '../../../../x.png#f')).toBe('x.png');
    expect(resolvePath('a/b.xml', '/root.png')).toBe('root.png');
  });
});

describe('errors', () => {
  const named = (name: string, message = '') => Object.assign(new Error(message), { name });
  it.each([
    [named('AbortError'), 'aborted'],
    [named('PasswordException', 'No password given'), 'password'],
    [new Error('File is password-protected'), 'password'],
    [named('InvalidPDFException'), 'damaged'],
    [new Error("Corrupted zip: can't find end of central directory"), 'damaged'],
    [named('NotReadableError'), 'unreadable'],
    [named('RangeError'), 'too-large'],
    [new SyntaxError('bad JSON'), 'invalid-json'],
    ['boom', 'unknown'],
    [null, 'unknown'],
  ])('maps %s', (error, code) => {
    expect(toConversionError(error, 'xlsx').code).toBe(code);
  });
  it('names PDF only for PDFs and passes known errors through', () => {
    expect(toConversionError(named('PasswordException'), 'pdf').message).toMatch(/This PDF/);
    expect(toConversionError(named('PasswordException'), 'xlsx').message).toMatch(/This file/);
    const known = new ConversionError('empty', 'x');
    expect(toConversionError(known, '')).toBe(known);
  });
});

describe('context', () => {
  const make = (dispatch: Parameters<typeof createContext>[0]['dispatch']) => {
    const onNote = vi.fn();
    const onProgress = vi.fn();
    return {
      onNote,
      onProgress,
      ...createContext({ options: DEFAULT_SETTINGS, signal: signal(), base: 'b', onNote, onProgress, dispatch }),
    };
  };
  it('de-duplicates notes and clamps progress', () => {
    const { ctx, notes, onNote, onProgress } = make(async () => ({ markdown: '', verbatim: false }));
    ctx.note('n');
    ctx.note('n');
    ctx.progress(7, 'l');
    expect(notes).toEqual(['n']);
    expect(onNote).toHaveBeenCalledTimes(1);
    expect(onProgress).toHaveBeenCalledWith({ fraction: 1, label: 'l' });
  });
  it('limits nesting depth', async () => {
    let depth = 0;
    const source = { name: 'z', ext: 'zip', buffer: new ArrayBuffer(0) };
    const { ctx } = make(async (s, child) => {
      depth++;
      await child.convertNested(s);
      return { markdown: '', verbatim: true };
    });
    await expect(ctx.convertNested(source)).rejects.toMatchObject({ code: 'archive-limit' });
    expect(depth).toBe(3);
  });
});

describe('pictures', () => {
  it('caps canvas sizes and keeps the ratio', () => {
    expect(capCanvasSize(100, 50)).toEqual({ width: 100, height: 50, scale: 1 });
    const big = capCanvasSize(20_000, 10_000);
    expect(big.width * big.height).toBeLessThanOrEqual(16_777_216);
    expect(big.width / big.height).toBeCloseTo(2, 2);
    expect(capCanvasSize(NaN, -1)).toMatchObject({ width: 1, height: 1 });
  });
  it('returns null when a canvas cannot produce a blob', async () => {
    const broken = { toBlob: () => { throw new Error('tainted'); } } as unknown as HTMLCanvasElement;
    expect(await canvasToBlob(broken)).toBeNull();
  });
  it('keeps pictures that cannot be decoded, and stops when aborted', async () => {
    const asset = { name: 'a-01.png', ext: 'png', alt: 'a', blob: new Blob([new Uint8Array(70_000)]) };
    const ctx = { signal: signal(), progress: vi.fn() };
    const result = await optimizeAssets('![a](images/a-01.png)', [asset], ctx);
    expect(result.assets).toEqual([asset]);
    const aborted = { signal: AbortSignal.abort(), progress: vi.fn() };
    await expect(optimizeAssets('', [asset], aborted)).rejects.toMatchObject({ name: 'AbortError' });
  });
  it('removes active content from SVG', async () => {
    const svg = `<?xml-stylesheet href="x.css"?><svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" onload="a()">
      <script>x()</script><foreignObject><p>h</p></foreignObject><style>@import "https://e.org/x.css";</style>
      <a xlink:href="java&#9;script:x()"><rect fill="url(#g)" onclick="y()"/></a><image href="https://e.org/t.gif"/>
      <set attributeName="href" to="javascript:z()"/><circle style="fill:url(https://e.org/a)"/></svg>`;
    const out = await readBlobText(await cleanSvg(new Blob([svg])));
    expect(out).not.toMatch(/script|onload|onclick|foreignObject|e\.org|xml-stylesheet|<set/i);
    expect(out).toContain('url(#g)');
  });
  it('replaces unreadable SVG with an empty one', async () => {
    expect(await readBlobText(await cleanSvg(new Blob(['<svg><oops'])))).toBe(
      '<svg xmlns="http://www.w3.org/2000/svg"/>',
    );
  });
});
