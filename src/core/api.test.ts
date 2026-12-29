import { describe, expect, it, vi } from 'vitest';
import JSZip from 'jszip';
import * as api from './index';
import { readBlob } from './text';
import { convert, fixture, textFile, zipFile } from './test-utils';

const asset = (name: string, ext = 'png', alt = 'A chart') => ({
  name,
  ext,
  alt,
  blob: new Blob(['abc'], { type: 'image/png' }),
});

describe('public API', () => {
  it('exposes exactly the documented functions', () => {
    const functions = Object.entries(api)
      .filter(([name, v]) => typeof v === 'function' && !/Error$|^isC/.test(name))
      .map(([name]) => name);
    expect(functions.sort()).toEqual(
      'buildZip convertFile countWords exportMarkdown formatBytes isViewable measureOutput renderPreview uniqueBaseName'.split(' '),
    );
    expect(api.toConversionError(new Error('x'), '').code).toBe('unknown');
  });
});

describe('export', () => {
  const md = 'Intro\n\n![Image 1](images/d-01.png)\n\n![A chart](images/d-02.png)\n\n```\n![x](images/d-01.png)\n```\n';
  const assets = [asset('d-01.png'), asset('d-02.png')];

  it('returns, inlines or strips pictures by mode', async () => {
    expect(await api.exportMarkdown(md, assets, 'files')).toBe(md);
    expect(await api.exportMarkdown('![a](images/d-01.png)', assets, 'embed')).toBe(
      '![a](data:image/png;base64,YWJj)',
    );
    expect(await api.exportMarkdown(md, assets, 'none')).toBe(
      'Intro\n\n*[Picture: A chart]*\n\n```\n![x](images/d-01.png)\n```\n',
    );
  });

  it('measures each mode', () => {
    const text = '![a](images/d-01.png) é';
    expect(api.measureOutput(text, assets, 'files')).toEqual({ markdownBytes: 24, pictureBytes: 6, pictureCount: 2 });
    expect(api.measureOutput(text, assets, 'embed').markdownBytes).toBe(32);
    expect(api.measureOutput(text, assets, 'none').pictureCount).toBe(0);
  });

  it('counts words without pictures, keeping joiners', () => {
    expect(api.countWords('![alt text](images/a.png) Two words, می\u200cشود')).toBe(3);
    expect(api.countWords('')).toBe(0);
  });

  it('builds a ZIP with pictures, or Markdown only', async () => {
    const entries = [{ base: 'd', markdown: md, assets }];
    const names = async (mode: api.PictureMode) =>
      Object.keys((await JSZip.loadAsync(await readBlob(await api.buildZip(entries, mode)))).files).sort();
    expect(await names('embed')).toEqual(['d.md', 'images/', 'images/d-01.png', 'images/d-02.png']);
    expect(await names('none')).toEqual(['d.md']);
  });
});

describe('preview', () => {
  const urls = new Map([['a.png', 'blob:http://app/1']]);

  it('links known pictures and replaces remote and unknown ones', async () => {
    const html = await api.renderPreview(
      '![in](images/a.png) ![t](https://tracker.example/p.gif) ![u](images/no.png) ![d](data:image/png;base64,AA==)',
      urls,
      'files',
    );
    expect(html).toContain('src="blob:http://app/1"');
    expect(html).not.toContain('tracker.example');
    expect(html).toContain('[Remote picture: t]');
    expect(html).toContain('[Picture: u]');
    expect(html).toContain('src="data:image/png;base64,AA=="');
  });

  it('removes active content and secures links', async () => {
    const hostile = `<script>x()</script><iframe src=x></iframe><form><input value=s><button>b</button></form>
<style>*{}</style><p style="color:red" onclick="x()" id="location">t</p>
<a href="JaVaScRiPt:alert(1)">j</a> <a href="/relative">r</a> <a href="https://e.org">ok</a> <svg><script>y()</script></svg>

- [x] done`;
    const html = await api.renderPreview(hostile, urls, 'files');
    const doc = new DOMParser().parseFromString(html, 'text/html');
    expect(doc.querySelectorAll('script,iframe,form,button,style,svg,[style],[onclick]')).toHaveLength(0);
    expect(doc.querySelector('p[id]')?.id).toBe('user-content-location');
    expect([...doc.querySelectorAll('a[href]')].map((a) => a.getAttribute('href'))).toEqual(['https://e.org']);
    expect(doc.querySelector('a[href]')?.getAttribute('rel')).toBe('noopener noreferrer');
    expect([...doc.querySelectorAll('input')].every((i) => i.type === 'checkbox' && i.disabled)).toBe(true);
  });

  it('strips pictures in text-only mode', async () => {
    expect(await api.renderPreview('![A chart](images/a.png)', urls, 'none')).toContain('[Picture: A chart]');
  });
});

describe('convertFile', () => {
  const options = api.DEFAULT_SETTINGS;

  it('rejects empty files and reports damaged and unreadable ones', async () => {
    await expect(convert(textFile('e.txt', ''))).rejects.toMatchObject({ code: 'empty' });
    await expect(convert(await fixture('corrupt.docx'))).rejects.toMatchObject({ code: 'damaged' });
  });

  it('rejects with "aborted" before starting and between units', async () => {
    await expect(convert(textFile('a.txt', 'x'), {}, AbortSignal.abort())).rejects.toMatchObject({
      code: 'aborted',
    });
    for (const name of ['bundle.zip', 'briefing.pptx', 'briefing.odp', 'orders.xlsx', 'orchard-year.epub']) {
      const controller = new AbortController();
      const run = api.convertFile(await fixture(name), options, {
        base: 'x',
        signal: controller.signal,
        onProgress: () => controller.abort(),
      });
      await expect(run, name).rejects.toMatchObject({ code: 'aborted' });
    }
  });

  it('does not report a stop during the last entry as success', async () => {
    const controller = new AbortController();
    const onProgress = vi.fn(({ label }: api.ConversionProgress) => {
      if (label === 'b.txt') controller.abort();
    });
    const file = await zipFile('z.zip', { 'a.txt': 'a', 'b.txt': 'b' });
    const run = api.convertFile(file, options, { base: 'z', signal: controller.signal, onProgress });
    await expect(run).rejects.toMatchObject({ code: 'aborted' });
  });

  it('cleans extracted SVG pictures and reports duration and notes', async () => {
    const result = await convert(await fixture('hostile.html'));
    const svg = result.assets.find((a) => a.ext === 'svg')!;
    expect(new TextDecoder().decode(await readBlob(svg.blob))).not.toMatch(/script|onclick|__pwned/);
    expect(result.durationMs).toBeGreaterThanOrEqual(0);
    expect(result.notes).toEqual([]);
  });
});
