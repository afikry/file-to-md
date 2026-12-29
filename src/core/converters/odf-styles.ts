/** Text and list styles of an OpenDocument file. */
import { kids, tags } from '../xml';

export interface TextStyle {
  readonly bold: boolean;
  readonly italic: boolean;
  /** The style's own name and those it inherits from. */
  readonly names: readonly string[];
}

export interface Styles {
  text(name: string | null): TextStyle;
  ordered(list: string, level: number): boolean;
}

export function readStyles(documents: readonly Document[]): Styles {
  const styles = new Map<string, Element>();
  const lists = new Map<string, Element>();
  for (const doc of documents) {
    for (const s of tags(doc, 'style')) styles.set(s.getAttribute('style:name') ?? '', s);
    for (const l of tags(doc, 'list-style')) lists.set(l.getAttribute('style:name') ?? '', l);
  }
  return {
    text(name) {
      let bold: boolean | undefined;
      let italic: boolean | undefined;
      const names: string[] = [];
      for (let at = name; at && names.length < 10; ) {
        names.push(at);
        const style = styles.get(at);
        const props = style && kids(style, 'text-properties')[0];
        const weight = props?.getAttribute('fo:font-weight');
        const slant = props?.getAttribute('fo:font-style');
        if (weight) bold ??= weight === 'bold' || Number(weight) >= 600;
        if (slant) italic ??= slant === 'italic' || slant === 'oblique';
        at = style?.getAttribute('style:parent-style-name') ?? null;
      }
      return { bold: !!bold, italic: !!italic, names };
    },
    ordered(list, level) {
      const style = lists.get(list);
      const found = style && kids(style).find((k) => k.getAttribute('text:level') === String(level));
      return found?.localName === 'list-level-style-number' && !!found.getAttribute('style:num-format');
    },
  };
}
