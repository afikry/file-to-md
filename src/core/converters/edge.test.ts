/** Crafted packages that reach the less common branches. */
import { describe, expect, it } from 'vitest';
import { detect } from '../detect';
import { chartMd, odfChartMd } from '../ooxml';
import { md, textFile, zipFile, convert } from '../test-utils';
import { createBudget } from '../zip';

const rel = (id: string, target: string, type = 'x', mode = '') =>
  `<Relationship Id="${id}" Type="${type}" Target="${target}"${mode}/>`;

describe('presentations', () => {
  it('reads groups, diagrams, pictures and charts without saved values', async () => {
    const slide = `<p:sld xmlns:p="p" xmlns:a="a" xmlns:r="r" xmlns:c="c" xmlns:dgm="d"><p:spTree>
      <p:grpSp><p:sp><p:txBody><a:p><a:r><a:t>in group</a:t></a:r><a:br/><a:fld><a:t>2</a:t></a:fld></a:p></p:txBody></p:sp></p:grpSp>
      <p:sp><p:nvPr><p:ph type="sldNum"/></p:nvPr><p:txBody><a:p><a:r><a:t>9</a:t></a:r></a:p></p:txBody></p:sp>
      <p:sp/>
      <p:graphicFrame><dgm:relIds r:dm="d1"/></p:graphicFrame>
      <p:graphicFrame><c:chart r:id="c1"/></p:graphicFrame>
      <p:graphicFrame><c:chart r:id="missing"/></p:graphicFrame>
      <p:pic><a:blip r:embed="ext"/></p:pic><p:pic><a:blip r:embed="gone"/></p:pic><p:pic><a:blip r:embed="img"/></p:pic>
    </p:spTree></p:sld>`;
    const deck = await zipFile('d.pptx', {
      'ppt/slides/slide1.xml': slide,
      'ppt/slides/_rels/slide1.xml.rels': `<Relationships>${rel('d1', '../diagrams/data1.xml')}${rel('c1', '../charts/chart1.xml')}${rel('ext', 'https://e.org/a.png', 'x', ' TargetMode="External"')}${rel('gone', '../media/none.png')}${rel('img', '../media/i.png')}</Relationships>`,
      'ppt/diagrams/data1.xml': '<d><pt><t>Node</t></pt><pt/></d>',
      'ppt/charts/chart1.xml': '<c><plotArea><pieChart><ser/></pieChart></plotArea></c>',
      'ppt/media/i.png': 'png',
    });
    const out = await md(deck);
    expect(out).toContain('## Slide 1\n\nin group 2');
    expect(out).toContain('- Node');
    expect(out).toContain('(pie chart) (no saved values to show)');
    expect(out).toContain('![Picture on slide 1](images/doc-01.png)');
    expect(out).not.toContain('e.org');
  });
});

describe('charts', () => {
  it('ignores hostile point indexes and resolves missing caches', () => {
    const chart = `<c><title><t>T</t></title><plotArea><barChart><ser><tx><v>S</v></tx><cat><f>A1:A2</f></cat>
      <val><pt idx="999999999"><v>1</v></pt><pt idx="1"><v>2</v></pt></val></ser></barChart></plotArea></c>`;
    const out = chartMd(chart, () => ['a', 'b']);
    expect(out).toBe('**Chart: T** (bar chart)\n\n| Category | S |\n| --- | --- |\n| a |  |\n| b | 2 |');
    expect(chartMd('<c/>')).toBe('');
    expect(chartMd('<c><plotArea/></c>')).toBe('');
    expect(odfChartMd('<c/>')).toBe('');
  });
});

describe('spreadsheets and documents with odd shapes', () => {
  it('reads OpenDocument repeats, headings, quotes and missing pictures', async () => {
    const content = `<office:document-content xmlns:office="o" xmlns:text="t" xmlns:table="tb" xmlns:draw="d" xmlns:xlink="x" xmlns:style="s">
      <office:body><office:text><text:h>H<text:s text:c="999999"/>x<text:tab/>y<text:line-break/>z</text:h>
      <text:p># not heading</text:p>
      <table:table><table:table-row table:number-rows-repeated="999999"><table:table-cell table:number-columns-repeated="999999"/></table:table-row>
      <table:table-row><table:table-cell table:number-columns-repeated="2"><text:p>v</text:p></table:table-cell></table:table-row></table:table>
      <text:p><draw:frame><draw:image xlink:href="Pictures/none.png"/></draw:frame><draw:frame><draw:image xlink:href="Pictures/m.svm"/></draw:frame></text:p>
      </office:text></office:body></office:document-content>`;
    const result = await convert(await zipFile('a.odt', { 'content.xml': content, 'Pictures/m.svm': 'x' }));
    expect(result.markdown).toContain('\\# not heading');
    expect(result.markdown).toContain('| v | v |');
    expect(result.markdown.length).toBeLessThan(500);
    expect(result.notes[0]).toMatch(/left out/);
    await expect(convert(await zipFile('b.odt', { mimetype: 'x' }))).rejects.toMatchObject({ code: 'damaged' });
  });
});

describe('detection', () => {
  const run = (ext: string, text: string) =>
    detect(ext, new TextEncoder().encode(text).buffer as ArrayBuffer, {
      budget: createBudget(),
      signal: new AbortController().signal,
    });
  it.each([
    ['', '%PDF-1.7', 'pdf'],
    ['', 'GIF89a', 'image'],
    ['', 'RIFFxxxxWEBP', 'image'],
    ['', 'BMI is a ratio', 'text'],
    ['', '<!DOCTYPE html>', 'html'],
    ['xyz', 'hello', 'text'],
    ['zip', 'hello', 'zip'],
    ['', '\0\0\0\0\0\0', 'unknown'],
  ])('sniffs "%s" holding %s', async (ext, text, kind) => {
    expect((await run(ext, text)).kind).toBe(kind);
  });
  it('sniffs a ZIP by its contents', async () => {
    const file = await zipFile('x.zip', { 'xl/workbook.xml': '<w/>' });
    const buffer = await new Promise<ArrayBuffer>((resolve) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result as ArrayBuffer);
      reader.readAsArrayBuffer(file);
    });
    const limits = { budget: createBudget(), signal: new AbortController().signal };
    expect((await detect('', buffer, limits)).kind).toBe('sheet');
  });
  it('keeps an entry that is an HTML file intact inside an archive', async () => {
    expect(await md(await zipFile('z.zip', { 'p.html': '<title>P</title><p>q</p>' }))).toContain('# P\n\nq');
  });
  it('cancels while reading RTF', async () => {
    const big = `{\\rtf1 ${'word \\par '.repeat(60_000)}}`;
    const controller = new AbortController();
    setTimeout(() => controller.abort(), 0);
    await expect(convert(textFile('b.rtf', big), {}, controller.signal)).rejects.toMatchObject({ code: 'aborted' });
  });
});
