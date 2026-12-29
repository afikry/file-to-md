import { describe, expect, it } from 'vitest';
import { buildBlocks, type Style } from './blocks';
import { REF, type Block, type FlowItem, type Line } from './model';
import { createNoteIds, joinBroken, joinWrapped, toMarkdown } from './text';
import { line } from './testkit.test-helpers';

const style: Style = { body: 10, levels: { of: () => 1, sub: 2 }, noteZone: 200 };
const flow = (...lines: Line[]): FlowItem[] => lines.map((l) => ({ kind: 'line', line: l }));
const render = (...lines: Line[]) => toMarkdown(buildBlocks(flow(...lines), style));

describe('buildBlocks', () => {
  it('joins wrapped lines and separates headings and bullets', () => {
    const md = render(
      line('Title', 700, { size: 18 }),
      line('A sentence that', 660),
      line('wraps here.', 648),
      line('• one', 620),
      line('• two', 608),
    );
    expect(md).toBe('# Title\n\nA sentence that wraps here.\n\n- one\n- two');
  });

  it('escapes document text', () => {
    expect(render(line('<script>x</script> *y*', 500))).toBe('&lt;script>x&lt;/script> \\*y\\*');
  });

  it('italicises captions', () => {
    expect(render(line('Figure 1. The house.', 500))).toBe('*Figure 1. The house.*');
  });

  it('keeps notes whose numbering restarts on each page', () => {
    const ids = createNoteIds();
    const pages = ['first', 'second'].map((word) => {
      const blocks = buildBlocks(
        flow(line(`${word}${REF}1${REF}`, 500), line(`about ${word}`, 100, { note: '1', size: 8 })),
        style,
      );
      ids(blocks);
      return blocks;
    });
    expect(toMarkdown(pages.flat())).toBe(
      'first[^1]\n\nsecond[^1-2]\n\n[^1]: about first\n[^1-2]: about second',
    );
  });
});

describe('joining', () => {
  const p = (text: string): Block => ({ kind: 'p', text });

  it('mends hyphens and adds no space inside CJK text', () => {
    expect(joinWrapped('co-', 'operative')).toBe('cooperative');
    expect(joinWrapped('収穫', '報告')).toBe('収穫報告');
    expect(joinWrapped('two', 'words')).toBe('two words');
  });

  it('joins a paragraph cut by a page break without changing its input', () => {
    const first = p('It carries');
    expect(joinBroken([first, { kind: 'mark', text: 'm' }, p('on here.')])[0]?.text).toBe('It carries on here.');
    expect(first.text).toBe('It carries');
  });

  it('does not join across a heading', () => {
    expect(joinBroken([p('open'), { kind: 'h', text: 'H' }, p('lower')])).toHaveLength(3);
  });
});
