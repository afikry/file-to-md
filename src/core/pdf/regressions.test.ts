import { describe, expect, it } from 'vitest';
import { frameText } from './adapter';
import { buildBlocks, type Style } from './blocks';
import { withoutMargins, type PageText } from './layout';
import { toSegments } from './lines';
import { REF, SUP, type FlowItem, type Line, type Box, type Segment } from './model';
import { regionTable } from './tables';
import { createNoteIds, joinWrapped, toMarkdown } from './text';
import { line, piece, segment } from './testkit.test-helpers';

const page = (...segments: Segment[]): PageText => ({ box: [0, 0, 600, 800], segments });
const kept = (pages: PageText[]) => withoutMargins(pages, 12).map((p) => p.map((s) => s.text));
const body = (text: string, y: number) => segment(text, y, { size: 12 });
const small = (text: string, y: number, over: Partial<Segment> = {}) => segment(text, y, { size: 10, ...over });
const four = <T>(make: (n: number) => T) => [1, 2, 3, 4].map(make);

describe('running heads and page numbers', () => {
  it('keeps numbered footnotes in the bottom margin', () => {
    const pages = four((n) =>
      page(body(`text ${REF}${n}${REF}`, 500), body('more', 486), small(`${n} Note ${n}-3`, 60)),
    );
    expect(kept(pages).map((p) => p.at(-1))).toEqual(four((n) => `${n} Note ${n}-3`));
  });

  it('keeps identical footnotes and their wrapped lines', () => {
    const pages = four((n) =>
      page(body(`text ${REF}${n}${REF}`, 500), small('Ibid., p. 7, and', 72, { note: `${n}` }), small('again.', 60)),
    );
    for (const p of kept(pages)) expect(p.slice(1)).toEqual(['Ibid., p. 7, and', 'again.']);
  });

  it('keeps footnotes whose other numbers differ', () => {
    const pages = [3, 9, 4, 20].map((n) => page(body('text', 500), small(`Ibid., p. ${n}.`, 60)));
    expect(kept(pages).every((p) => p.length === 2)).toBe(true);
  });

  it('keeps numbered body lines at the top of pages', () => {
    const pages = four((n) =>
      page(body(`Item ${n}-1 is listed`, 760), body('next line '.repeat(n), 746), body('third '.repeat(n), 732)),
    );
    expect(kept(pages).every((p) => p.length === 3)).toBe(true);
  });

  it('removes a detached header whose number follows the page', () => {
    const pages = four((n) =>
      page(small(`Report 2024 | ${n + 4}`, 780), body(`alpha ${'x'.repeat(n)}`, 730), body('beta '.repeat(n), 716)),
    );
    expect(kept(pages).every((p) => p.length === 2)).toBe(true);
  });

  it('keeps numbered headings that happen to count with the pages', () => {
    for (const heading of [(n: number) => `Day ${n}`, (n: number) => `Invoice number ${1000 + n}`]) {
      const pages = four((n) =>
        page(body(heading(n), 760), body(`alpha ${'x'.repeat(n)}`, 700), body('beta '.repeat(n), 686)),
      );
      expect(kept(pages).map((p) => p[0])).toEqual(four(heading));
    }
  });

  it('removes the usual page number forms', () => {
    for (const form of [(n: number) => `${n}`, (n: number) => `Page ${n}`, (n: number) => `${n} / 4`, (n: number) => `- ${n} -`]) {
      expect(kept(four((n) => page(body('text', 500), small(form(n), 30))))).toEqual(four(() => ['text']));
    }
  });

  it('keeps repeated footnotes whose number touches the text', () => {
    const pages = four((n) => page(body(`text ${REF}1${REF}`, 500 - n), small('1See the ledger.', 60)));
    expect(kept(pages).every((p) => p.length === 2)).toBe(true);
  });

  it('keeps a bare number that is not a page number', () => {
    expect(kept([page(body('Founded', 500), small('1984', 30))])).toEqual([['Founded', '1984']]);
  });
});

describe('ruled tables', () => {
  const pieces = [
    piece('Name', 50, 190), piece('Note', 200, 190),
    piece('Apple', 50, 170), piece('keeps well in', 200, 170), piece('a cold store', 200, 158),
    piece('Pear', 50, 130), piece('bruises', 200, 130),
  ];
  const area: Box = [40, 120, 400, 205];
  const hline = (y: number): Box => [40, y, 400, y];
  const table = '| Name | Note |\n| --- | --- |\n| Apple | keeps well in a cold store |\n| Pear | bruises |';

  it('makes one row per ruled band', () => {
    expect(regionTable(pieces, area, [205, 184, 145, 120].map(hline))).toBe(table);
  });

  it('understands cells drawn as rectangles', () => {
    const cells = [[184, 205], [145, 184], [120, 145]].flatMap(([a = 0, b = 0]): Box[] => [[40, a, 190, b], [190, a, 400, b]]);
    expect(regionTable(pieces, area, cells)).toBe(table);
  });

  it('uses baselines inside a band that holds several full rows', () => {
    const rows = [piece('A', 50, 190), piece('B', 200, 190), piece('1', 50, 170), piece('2', 200, 170), piece('3', 50, 155), piece('4', 200, 155)];
    expect(regionTable(rows, area, [205, 184, 120].map(hline))?.split('\n')).toHaveLength(4);
  });

  it('separates cells at a vertical rule', () => {
    const tight = [piece('Left', 50, 190), piece('R', 76, 190), piece('a', 50, 170), piece('b', 76, 170)];
    expect(regionTable(tight, area, [[73, 120, 73, 205]])).toBe('| Left | R |\n| --- | --- |\n| a | b |');
  });
});

describe('line-end hyphens', () => {
  it('keeps the hyphen of a compound', () => {
    expect(joinWrapped('state-of-the-', 'art')).toBe('state-of-the-art');
  });

  it('keeps it when the document writes the word that way', () => {
    expect(joinWrapped('a long-', 'term plan', new Set(['long-term']))).toBe('a long-term plan');
    expect(joinWrapped('co-', 'operative', new Set(['long-term']))).toBe('cooperative');
  });
});

const style: Style = { body: 10, levels: { of: () => 1, sub: 2 }, noteZone: 200 };
const render = (...lines: Line[]) => {
  const blocks = buildBlocks(lines.map((l): FlowItem => ({ kind: 'line', line: l })), style);
  createNoteIds()(blocks);
  return toMarkdown(blocks);
};

describe('dashes', () => {
  it('keeps a wrapped en dash inside its paragraph', () => {
    expect(render(line('It was slow', 500), line('– but it has kept us', 488))).toBe('It was slow – but it has kept us');
  });

  it('still reads dash lists', () => {
    expect(render(line('We need', 500), line('– milk', 488), line('– eggs', 476))).toBe('We need\n\n- milk\n- eggs');
    expect(render(line('Done.', 500), line('– milk', 488))).toBe('Done.\n\n- milk');
  });
});

describe('superscripts', () => {
  const raised = (text: string) =>
    toSegments([piece(text, 50, 500), piece('2', 50 + text.length * 5, 504, { size: 6, width: 3 })])[0]?.text;

  it('does not treat an exponent after a unit as a reference', () => {
    expect(raised('12 m')).toBe(`12 m${SUP}2${SUP}`);
    expect(raised('claim')).toBe(`claim${REF}2${REF}`);
  });

  it('keeps a marker raised by half a line on its own line', () => {
    const segments = toSegments([piece('steady.', 78, 286.9, { size: 11 }), piece('3', 113.5, 292.4, { size: 9, width: 5 })]);
    expect(segments.map((s) => s.text)).toEqual([`steady.${REF}3${REF}`]);
  });

  it('reads a footnote whose number touches its text', () => {
    expect(render(line(`x${REF}1${REF}`, 500), line('1Note 1-3', 100, { size: 8 }))).toBe('x[^1]\n\n[^1]: Note 1-3');
  });

  it('prints a reference without a footnote as a superscript', () => {
    expect(render(line(`x${REF}2${REF} and m${SUP}3${SUP}`, 500))).toBe('x<sup>2</sup> and m<sup>3</sup>');
  });

  it('keeps superscript characters', () => {
    const item = { str: 'm² ﬁt', transform: [10, 0, 0, 10, 0, 0], width: 20, height: 10, fontName: 'f', dir: 'ltr' };
    expect(frameText([item], [1, 0, 0, -1, 0, 800], 800, () => false).pieces[0]?.text).toBe('m² fit');
  });
});
