import { describe, expect, it } from 'vitest';
import { bodySize, headingLevels, withoutMargins, type PageText } from './layout';
import { segment } from './testkit.test-helpers';

const page = (...texts: [string, number][]): PageText => ({
  box: [0, 0, 600, 800],
  segments: texts.map(([t, y]) => segment(t, y)),
});
const kept = (pages: PageText[]) => withoutMargins(pages, 10).map((p) => p.map((s) => s.text));

describe('withoutMargins', () => {
  const sheet = (body: string, n: number) =>
    page(['Company report', 780], [body, 500], ['Internal draft', 30], [`Page ${n} of 2`, 20]);

  it('removes header, footer and page numbers on a two-page file', () => {
    expect(kept([sheet('first', 1), sheet('second', 2)])).toEqual([['first'], ['second']]);
  });

  it('keeps repeated text of two pages that sits outside the margins', () => {
    const p = page(['Same line', 500]);
    expect(kept([p, p])).toEqual([['Same line'], ['Same line']]);
  });

  it('keeps everything on a single short page', () => {
    expect(kept([page(['Total', 400], ['2025', 380])])).toEqual([['Total', '2025']]);
  });

  it('needs three or more matches in a longer file', () => {
    const pages = [1, 2, 3, 4].map((n) => page([n < 3 ? 'Twice only' : `Other ${'x'.repeat(n)}`, 780]));
    expect(kept(pages).flat()).toHaveLength(4);
  });
});

describe('sizes', () => {
  const pages: PageText[] = [
    {
      box: [0, 0, 600, 800],
      segments: [
        segment('Title', 700, { size: 20 }),
        segment('Section', 650, { size: 14 }),
        segment('plenty of ordinary body text here', 600),
      ],
    },
  ];

  it('takes the commonest size as body and ranks larger ones', () => {
    expect(bodySize(pages)).toBe(10);
    const levels = headingLevels(pages, 10);
    expect([levels.of(20), levels.of(14), levels.sub]).toEqual([1, 2, 3]);
  });

  it('falls back to 10 for an empty document', () => {
    expect(bodySize([])).toBe(10);
  });
});
