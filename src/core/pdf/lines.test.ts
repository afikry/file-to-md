import { describe, expect, it } from 'vitest';
import { toLines, toSegments } from './lines';
import { REF } from './model';
import { piece } from './testkit.test-helpers';

describe('toSegments', () => {
  it('does not depend on the order text was drawn in', () => {
    const pieces = [piece('second', 50, 80), piece('world', 80, 100), piece('Hello', 50, 100)];
    expect(toSegments(pieces).map((s) => s.text)).toEqual(['Hello world', 'second']);
  });

  it('splits one baseline at a wide gap', () => {
    const texts = toSegments([piece('left', 50, 100), piece('right', 300, 100)]).map((s) => s.text);
    expect(texts).toEqual(['left', 'right']);
  });

  it('turns a raised number into a footnote reference', () => {
    const [seg] = toSegments([piece('word', 50, 100), piece('2', 70, 104, { size: 6 })]);
    expect(seg?.text).toBe(`word${REF}2${REF}`);
  });

  it('reads a leading raised number as the start of a definition, even after a tab', () => {
    const [seg] = toSegments([piece('1', 50, 104, { size: 6 }), piece('The note.', 70, 100, { size: 9 })]);
    expect(seg).toMatchObject({ note: '1', text: 'The note.' });
  });

  it('honours space items and drops text drawn twice', () => {
    const pieces = [piece('a', 50, 100), piece(' ', 55, 100), piece('b', 55.5, 100), piece('b', 56, 100)];
    expect(toSegments(pieces)[0]?.text).toBe('a b');
  });

  it('reads right-to-left text from the right', () => {
    const pieces = [piece('עולם', 50, 100, { rtl: true }), piece('שלום', 73, 100, { rtl: true })];
    expect(toSegments(pieces)[0]?.text).toBe('שלום עולם');
  });

  it('returns nothing for blank input', () => {
    expect(toSegments([])).toEqual([]);
    expect(toSegments([piece('  ', 0, 0)])).toEqual([]);
  });

  it('handles very many items', () => {
    const many = Array.from({ length: 20_000 }, (_, i) => piece('x', (i % 50) * 11, Math.floor(i / 50) * 14));
    expect(toSegments(many).length).toBeGreaterThanOrEqual(400);
  });
});

describe('toLines', () => {
  it('joins cells on one baseline, left to right', () => {
    const segs = toSegments([piece('B', 300, 100), piece('A', 50, 100)]);
    expect(toLines(segs)).toMatchObject([{ text: 'A B', segs: [{ text: 'A' }, { text: 'B' }] }]);
  });
});
