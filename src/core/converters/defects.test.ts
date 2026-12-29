/** Regression tests for reviewed converter defects. */
import { describe, expect, it } from 'vitest';
import { convert, fixture, md, textFile, zipFile } from '../test-utils';
import { wordMarkdown } from './legacy';

/** Word's cell text: every cell ends with BEL, every row with one more. */
const table = (rows: string[][]) => rows.map((r) => `${r.join('\x07')}\x07\x07`).join('');
const fast = async (file: File) => {
  const start = performance.now();
  await convert(file);
  expect(performance.now() - start).toBeLessThan(2000);
};

describe('.doc tables', () => {
  it('keeps empty cells in their column', () => {
    const out = wordMarkdown(`${table([['Name', 'A', 'B', 'C'], ['Ann', '111', '', ''], ['Bob', '', '222', 'late']])}After\r`);
    expect(out).toContain('| Ann | 111 |  |  |\n| Bob |  | 222 | late |\n\nAfter');
  });
  it('does not swallow the text after a merged cell', () => {
    const out = wordMarkdown(`${table([['a', 'b'], ['', 'c'], ['d', '']])}After\rMore\r`);
    expect(out).toBe('| a | b |\n| --- | --- |\n|  | c |\n| d |  |\n\nAfter\n\nMore');
    expect(wordMarkdown(`${table([['x', ''], ['y', '']])}After\r`)).toBe('| x |  |\n| --- | --- |\n| y |  |\n\nAfter');
  });
  it('keeps paragraphs inside a cell and rows of differing widths', () => {
    expect(wordMarkdown(table([['a', 'one\rtwo']]))).toContain('| a | one<br>two |');
    expect(wordMarkdown(`${table([['Title'], ['a', 'b'], ['c', 'd']])}After\r`)).toContain('| c | d |\n\nAfter');
  });
  it('stays quick on many tables and unfinished rows', () => {
    const start = performance.now();
    wordMarkdown(`${table([['a', 'b']])}x\r`.repeat(2000) + 'q\x07'.repeat(5000));
    expect(performance.now() - start).toBeLessThan(2000);
  });
});

describe('equations and code in DOCX and ODT', () => {
  it.each(['math-code.docx', 'math-code.odt'])('keeps equations and code of %s', async (name) => {
    const out = await md(await fixture(name));
    expect(out).toContain('Math: $E=mc^{2}$ inline.');
    expect(out).toContain('$$\\sum');
    expect(out).toContain('\\frac{\\sqrt{x_{i}}}{');
    expect(out).toContain('```\ndef f(x):\n    return x\n\n\nf(1)\n```');
  });
});

const eml = (headers: string, body: string) =>
  textFile('m.eml', `Subject: Outer\n${headers}\n\n${body}`);

describe('e-mail', () => {
  const nested = (inner: string, b = 'b0') =>
    `Content-Type: multipart/mixed; boundary=${b}\n\n--${b}\n\nsee attached\n--${b}\nContent-Type: message/rfc822\n\n${inner}\n--${b}--`;

  it('shows a forwarded e-mail, to a limited depth', async () => {
    let inner = 'Subject: Level 4\n\ndeepest';
    for (let i = 3; i > 0; i--) inner = `Subject: Level ${i}\nFrom: a${i}@x.org\n${nested(inner, `b${i}`)}`;
    const out = await md(textFile('m.eml', `Subject: Outer\n${nested(inner)}`));
    expect(out).toContain('## Forwarded message: Level 1');
    expect(out).toContain('a1@x.org');
    expect(out).toContain('#### Forwarded message: Level 3');
    expect(out).not.toContain('deepest');
    expect(out).toContain('message/rfc822');
  });
  it('keeps short lines apart and re-joins wrapped ones', async () => {
    const long = 'This sentence was wrapped by the mail program of the sender at the usual';
    const out = await md(eml('', `${long}\nwidth.\n\nJane Doe\n1 High Street\nLeeds`));
    expect(out).toContain(`${long} width.`);
    expect(out).toContain('Jane Doe  \n1 High Street  \nLeeds');
  });
  it('re-joins format=flowed text', async () => {
    const out = await md(eml('Content-Type: text/plain; format=flowed', '> one \n> two\nshort \nline\n-- \nJo'));
    expect(out).toContain('> one two');
    expect(out).toContain('short line  \n\\--  \nJo');
  });
  it('is linear on long runs of spaces and quote marks', async () => {
    const gap = ' '.repeat(80_000);
    await fast(eml('Content-Transfer-Encoding: quoted-printable', `${gap}x`));
    await fast(eml(`X-Odd:${gap}\rx`, `${'>'.repeat(80_000)}\rx`));
  });
});

describe('presentation links', () => {
  it('keeps web and mail links only', async () => {
    const run = (id: string, text: string) =>
      `<a:r><a:rPr><a:hlinkClick r:id="${id}"/></a:rPr><a:t>${text}</a:t></a:r>`;
    const rel = (id: string, url: string) =>
      `<Relationship Id="${id}" Type="hyperlink" Target="${url}" TargetMode="External"/>`;
    const out = await md(
      await zipFile('a.pptx', {
        'ppt/slides/slide1.xml': `<p:sld xmlns:p="p" xmlns:a="a" xmlns:r="r"><p:cSld><p:spTree><p:sp><p:txBody><a:p><a:r><a:t>See </a:t></a:r>${run('r1', 'our ')}${run('r1', 'site')}<a:r><a:t> or </a:t></a:r>${run('r2', 'this')}</a:p></p:txBody></p:sp></p:spTree></p:cSld></p:sld>`,
        'ppt/slides/_rels/slide1.xml.rels': `<Relationships>${rel('r1', 'https://example.org/a?b=1')}${rel('r2', 'javascript:alert(1)')}</Relationships>`,
      }),
    );
    expect(out).toContain('See [our site](https://example.org/a?b=1) or this');
    expect(out).not.toContain('javascript');
  });
});

describe('ODF repeat limits', () => {
  const odt = (body: string) =>
    zipFile('a.odt', {
      'content.xml': `<office:document-content xmlns:office="o" xmlns:text="t" xmlns:table="tb"><office:body><office:text>${body}</office:text></office:body></office:document-content>`,
    });

  it('keeps output small when repeats multiply', async () => {
    const cell = `<table:table-cell table:number-columns-repeated="999999999"><text:p>${'x'.repeat(1000)}</text:p></table:table-cell>`;
    const row = `<table:table-row table:number-rows-repeated="999999999">${cell}</table:table-row>`;
    const out = await md(await odt(`<table:table>${row.repeat(200)}</table:table>`.repeat(5)));
    expect(out.length).toBeLessThan(3_000_000);
  });
  it('caps spaces and list depth', async () => {
    const deep = '<text:list><text:list-item>'.repeat(30) + '<text:p>deep</text:p>' + '</text:list-item></text:list>'.repeat(30);
    const out = await md(await odt(`<text:p>a<text:s text:c="999999999"/>b</text:p>${deep}`));
    expect(out.length).toBeLessThan(200);
  });
});

describe('other quadratic inputs', () => {
  const gap = ' '.repeat(80_000);
  it('handles them in RTF and .doc', async () => {
    await fast(textFile('a.rtf', `{\\rtf1 {\\field{\\*\\fldinst HYPERLINK${gap}x}{\\fldrslt y}}}`));
    await fast(textFile('a.doc', new Uint8Array(new TextEncoder().encode(`a${gap}x`))));
  });
});
