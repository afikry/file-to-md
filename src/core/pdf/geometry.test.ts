import { describe, expect, it } from 'vitest';
import { applyMatrix, invert, multiply, overlap, regions, transformBox } from './geometry';
import type { Box, Matrix } from './model';

describe('matrices', () => {
  const m: Matrix = [0, 2, -2, 0, 10, 20];

  it('applies the second matrix first', () => {
    const shift: Matrix = [1, 0, 0, 1, 1, 0];
    expect(applyMatrix(multiply(m, shift), 0, 0)).toEqual(applyMatrix(m, 1, 0));
  });

  it('can be undone', () => {
    const [x, y] = applyMatrix(invert(m), ...applyMatrix(m, 3, 4));
    expect([x, y]).toEqual([3, 4]);
  });

  it('keeps a turned box in min, max order', () => {
    expect(transformBox(m, [0, 0, 1, 2])).toEqual([6, 20, 10, 22]);
  });
});

describe('regions', () => {
  const page: Box = [0, 0, 600, 800];

  it('clusters neighbouring paths and ignores lone or page-sized ones', () => {
    const bars: Box[] = [[100, 100, 150, 200], [153, 100, 203, 250]];
    expect(regions([...bars, [400, 700, 500, 701], [0, 0, 600, 800]], page)).toEqual([[100, 100, 203, 250]]);
  });

  it('measures covered share of the second box', () => {
    expect(overlap([0, 0, 10, 10], [5, 0, 15, 10])).toBe(0.5);
    expect(overlap([0, 0, 1, 1], [5, 5, 6, 6])).toBe(0);
  });
});
