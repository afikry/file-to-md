import { describe, expect, it } from 'vitest';
import { marked } from 'marked';
import { emphasize, escapeText, fence, heading, link, mdTable, scopeFootnotes, tidy } from './markdown';

describe('escapeText', () => {
  it.each([
    ['snake_case_name and __dunder mid__word'.slice(0, 15)],
    ['2025-03-04 costs 3.50 (about 1/2)'],
    ['See https://example.org/a_b/_next?q=*x for details.'],
    ['C:\\Users\\Name'],
    ['AT&T, a < b, 2 * 3 * 4, ~5 minutes'],
    ['#hashtag and [brackets] stay'],
  ])('leaves ordinary text alone: %s', (text) => {
    expect(escapeText(text)).toBe(text);
  });

  it.each([
    '<script>alert(1)</script>',
    '<img src=x onerror=alert(1)>',
    '*emphasis* and _under_ and **bold**',
    '`code` and ~~struck~~',
    '[click](javascript:alert(1))',
    '![x](https://tracker.example/p.gif)',
    '# not a heading',
    '> not a quote',
    '- not a list',
    '1. not ordered',
    '---',
    '&lt;b&gt; literally',
    '[ref]: https://example.org',
  ])('renders hostile or marker text literally: %s', (text) => {
    const html = marked.parse(escapeText(text), { async: false });
    const doc = new DOMParser().parseFromString(html, 'text/html');
    const linksToUrl = doc.body.querySelectorAll('a[href^="javascript"]').length;
    expect(linksToUrl).toBe(0);
    expect(doc.body.querySelectorAll('script,img,em,strong,code,del,h1,ul,ol,li,hr,blockquote,b')).toHaveLength(0);
    expect(doc.body.textContent?.trim()).toBe(text);
  });

  it('can skip line-start rules inside a line', () => {
    expect(escapeText('- 5', false)).toBe('- 5');
  });
});

describe('mdTable', () => {
  it('pads rows, escapes pipes once and keeps line breaks', () => {
    expect(mdTable([['a|b', 'c\\|d'], ['x\ny']])).toBe(
      '| a\\|b | c\\|d |\n| --- | --- |\n| x<br>y |  |',
    );
  });

  it('accepts empty and very long input', () => {
    expect(mdTable([])).toBe('');
    expect(mdTable([[]])).toBe('|  |\n| --- |');
    const long = Array.from({ length: 200_000 }, () => ['v']);
    expect(mdTable(long).split('\n')).toHaveLength(200_001);
  });
});

describe('fence, heading, link and emphasis', () => {
  it('grows the fence past the content and cleans the language', () => {
    expect(fence('a ``` b\n\n', 'py<x>')).toBe('````pyx\na ``` b\n````');
  });
  it('escapes heading text and clamps the level', () => {
    expect(heading(9, '<b> *x*')).toBe('###### &lt;b> \\*x\\*');
  });
  it('keeps only web and mail links', () => {
    expect(link('a', 'javascript:alert(1)')).toBe('a');
    expect(link('a', 'docs/x.pdf')).toBe('a');
    expect(link('a', 'https://e.org/x (1)')).toBe('[a](https://e.org/x%20%281%29)');
  });
  it('keeps spaces outside emphasis marks', () => {
    expect(emphasize(' hi ', true, true)).toBe(' ***hi*** ');
    expect(emphasize('  ', true, false)).toBe('  ');
  });
});

describe('tidy', () => {
  it('never edits fenced code', () => {
    const code = '```js\n/[^a-z]/\n#\n\n\n\n**** x ****   \n```';
    expect(tidy(`a\n\n\n\n${code}\n`)).toBe(`a\n\n${code}\n`);
  });
  it('keeps zero-width joiners and removes other invisibles', () => {
    expect(tidy('a\u200cb\u200dc\u00add\ufeffe\u00a0f')).toBe('a\u200cb\u200dcde f\n');
  });
  it('turns undefined footnote marks into superscripts outside code', () => {
    expect(tidy('x[^1] y[^2] `[^3]` \\[^4]\n\n[^1]: note')).toBe(
      'x[^1] y<sup>2</sup> `[^3]` \\[^4]\n\n[^1]: note\n',
    );
  });
  it('drops empty headings and keeps hard breaks', () => {
    expect(tidy('## \r\n\r\nline  \r\nnext \r\n')).toBe('line  \nnext\n');
  });
  it('scopes only defined footnotes', () => {
    expect(scopeFootnotes('a[^1] [^x]\n\n[^1]: n', 'f2')).toBe('a[^f2-1] [^x]\n\n[^f2-1]: n');
    expect(scopeFootnotes('a[^1]', 'f2')).toBe('a[^1]');
  });
});
