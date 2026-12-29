/** Namespace-agnostic XML access by local name. */

export const xml = (source: string): Document =>
  new DOMParser().parseFromString(source.replace(/^\uFEFF/, ''), 'application/xml');

const localName = (name: string) => name.slice(name.indexOf(':') + 1);

type Scope = Element | Document | null | undefined;

export const tags = (el: Scope, name: string): Element[] =>
  el ? Array.from(el.getElementsByTagNameNS('*', localName(name))) : [];

export const tag = (el: Scope, name: string): Element | undefined =>
  el?.getElementsByTagNameNS('*', localName(name))[0];

/** Direct children with the given local name. */
export const kids = (el: Element, name?: string): Element[] =>
  Array.from(el.children).filter((c) => !name || c.localName === name);
