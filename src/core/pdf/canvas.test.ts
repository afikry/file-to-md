import { describe, expect, it } from 'vitest';
import { pixelHash, toRgba } from './canvas';

describe('toRgba', () => {
  it('expands 1-bit and 24-bit data and rejects unknown kinds', () => {
    expect(Array.from(toRgba(new Uint8Array([0b10000000]), 1, 2, 1) ?? [])).toEqual([
      255, 255, 255, 255, 0, 0, 0, 255,
    ]);
    expect(Array.from(toRgba(new Uint8Array([1, 2, 3]), 2, 1, 1) ?? [])).toEqual([1, 2, 3, 255]);
    expect(toRgba(new Uint8Array(4), 9, 1, 1)).toBeNull();
  });
});

describe('pixelHash', () => {
  it('changes when any single pixel changes', () => {
    const a = new Uint8ClampedArray(400 * 4);
    const seen = new Set([pixelHash(a, 20, 20)]);
    for (let i = 0; i < a.length; i += 4) {
      const b = a.slice();
      b[i] = 1;
      seen.add(pixelHash(b, 20, 20));
    }
    expect(seen.size).toBe(401);
  });

  it('includes the dimensions', () => {
    const a = new Uint8ClampedArray(16);
    expect(pixelHash(a, 1, 4)).not.toBe(pixelHash(a, 2, 2));
  });
});
