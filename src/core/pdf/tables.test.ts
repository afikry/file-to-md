import { describe, expect, it } from 'vitest';
import { alignedRuns, gridOf, regionTable } from './tables';
import { line, piece } from './testkit.test-helpers';

const cell = (text: string, x: number) => ({ text, x, x1: x + 30 });
const row = (y: number, a: string, b: string) =>
  line(`${a} ${b}`, y, { segs: [{ x: 50, x1: 80, text: a }, { x: 200, x1: 230, text: b }] });

describe('tables', () => {
  it('aligns cells and escapes their text', () => {
    const md = gridOf([[cell('Name', 50), cell('Note', 200)], [cell('a|b', 50), cell('<b>', 200)]]);
    expect(md).toBe('| Name | Note |\n| --- | --- |\n| a\\|b | &lt;b> |');
  });

  it('rejects a single column and an empty input', () => {
    expect(gridOf([[cell('a', 50)], [cell('b', 50)]])).toBeNull();
    expect(gridOf([])).toBeNull();
  });

  it('reads the pieces inside a ruled area', () => {
    const pieces = [piece('B1', 200, 80), piece('A', 50, 100), piece('B', 200, 100), piece('A1', 50, 80)];
    expect(regionTable(pieces, [40, 70, 300, 120])).toBe('| A | B |\n| --- | --- |\n| A1 | B1 |');
  });

  it('finds aligned lines between ordinary ones', () => {
    const lines = [line('Intro', 140), row(120, 'Item', 'Price'), row(105, 'Cider', '4.20'), line('End', 70)];
    expect(alignedRuns(lines, () => false)).toMatchObject([{ start: 1, end: 3 }]);
  });

  it('leaves a bulleted list alone', () => {
    expect(alignedRuns([row(120, '•', 'one'), row(105, '•', 'two')], () => false)).toEqual([]);
  });
});
