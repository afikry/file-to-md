import { describe, expect, it } from 'vitest';
import { readingOrder } from './order';

const item = (name: string, x0: number, x1: number, y: number, size = 10) => ({
  name,
  size,
  box: [x0, y, x1, y + size] as const,
});
const column = (name: string, x: number, count = 4) =>
  Array.from({ length: count }, (_, i) => item(`${name}${i}`, x, x + 150, 700 - i * 14));
const names = (items: Parameters<typeof readingOrder>[0]) =>
  readingOrder(items as ReturnType<typeof column>).flatMap((c) => c.map((e) => e.name));
const expected = (...groups: ReturnType<typeof column>[]) => groups.flat().map((e) => e.name);

describe('readingOrder', () => {
  it('reads each column in full, whatever order it was given', () => {
    const left = column('l', 50);
    const right = column('r', 220);
    expect(names([...right, ...left].reverse())).toEqual(expected(left, right));
  });

  it('keeps a full-width title and footer around three columns', () => {
    const cols = [column('a', 40), column('b', 222), column('c', 404)];
    const title = item('title', 195, 400, 750, 20);
    const foot = item('foot', 40, 550, 500);
    expect(names([foot, ...cols.flat(), title])).toEqual(['title', ...expected(...cols), 'foot']);
  });

  it('splits columns into bands around a wide picture', () => {
    const top = [column('a', 50), column('b', 220)];
    const low = [column('c', 50), column('d', 220)].map((c) =>
      c.map((e) => ({ ...e, box: [e.box[0], e.box[1] - 300, e.box[2], e.box[3] - 300] as const })),
    );
    const picture = item('pic', 50, 370, 480, 0);
    expect(names([...low.flat(), picture, ...top.flat()])).toEqual([...expected(...top), 'pic', ...expected(...low)]);
  });

  it('does not treat short table cells as columns', () => {
    const cells = [0, 1, 2, 3].flatMap((i) => [
      item(`k${i}`, 50, 90, 700 - i * 14),
      item(`v${i}`, 300, 330, 700 - i * 14),
    ]);
    expect(names(cells)).toEqual(cells.map((c) => c.name));
  });

  it('accepts an empty page', () => {
    expect(readingOrder([])).toEqual([]);
  });
});
