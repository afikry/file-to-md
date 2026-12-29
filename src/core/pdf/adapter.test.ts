import { describe, expect, it } from 'vitest';
import { OPS } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { frameText, scanOperators, type TextItemLike } from './adapter';
import { applyMatrix } from './geometry';
import type { Matrix } from './model';

const scan = (...ops: [number, unknown][]) =>
  scanOperators({ fnArray: ops.map((o) => o[0]), argsArray: ops.map((o) => o[1]) }, OPS);

describe('scanOperators', () => {
  it('reads pdf.js 6 path bounds as min x, min y, max x, max y under the transform', () => {
    const paint = scan(
      [OPS.save, null],
      [OPS.transform, [2, 0, 0, 2, 10, 0]],
      [OPS.constructPath, [OPS.fill, [null], new Float32Array([0, 1, 5, 9])]],
      [OPS.restore, null],
    );
    expect(paint.paths).toEqual([[10, 2, 20, 18]]);
  });

  it('ignores clipping paths', () => {
    const paint = scan([OPS.constructPath, [OPS.endPath, [null], new Float32Array([0, 0, 9, 9])]]);
    expect(paint).toMatchObject({ painted: false, paths: [] });
  });

  it('places pictures, including repeated and form-nested ones', () => {
    const paint = scan(
      [OPS.paintFormXObjectBegin, [[100, 0, 0, 100, 0, 0], null]],
      [OPS.paintImageXObject, ['a', 1, 1]],
      [OPS.paintFormXObjectEnd, []],
      [OPS.paintImageXObjectRepeat, ['b', 5, 5, new Float32Array([7, 8, 20, 20])]],
    );
    expect(paint.images.map((i) => [i.id, i.box])).toEqual([
      ['a', [0, 0, 100, 100]],
      ['b', [7, 8, 12, 13]],
    ]);
  });
});

describe('frameText', () => {
  const view: Matrix = [1, 0, 0, -1, 0, 800];
  const item = (str: string, transform: number[]): TextItemLike => ({
    str,
    transform,
    width: 20,
    height: 10,
    fontName: 'f',
    dir: 'ltr',
  });

  it('keeps upright text where it is', () => {
    const { pieces } = frameText([item('hi', [10, 0, 0, 10, 30, 700])], view, 800, () => true);
    expect(pieces[0]).toMatchObject({ x: 30, y: 700, size: 10, bold: true });
  });

  it('turns a page of sideways text upright and sets watermarks aside', () => {
    const items = [
      item('body text one', [0, 10, -10, 0, 100, 50]),
      item('body text two', [0, 10, -10, 0, 115, 50]),
      item('DRAFT', [7, 7, -7, 7, 200, 200]),
    ];
    const { pieces, sideways, frame } = frameText(items, view, 800, () => false);
    expect((pieces[0]?.y ?? 0) - (pieces[1]?.y ?? 0)).toBeCloseTo(15);
    expect(sideways).toEqual(['DRAFT']);
    expect(applyMatrix(frame, 100, 50)).toEqual([pieces[0]?.x, pieces[0]?.y]);
  });

  it('strips control characters and reads symbol-font bullets', () => {
    const { pieces } = frameText(
      [item('a\u0001b', [1, 0, 0, 1, 0, 0]), item('\uf0b7', [1, 0, 0, 1, 0, 0])],
      view,
      800,
      () => false,
    );
    expect(pieces.map((p) => p.text)).toEqual(['a b', '•']);
  });
});
