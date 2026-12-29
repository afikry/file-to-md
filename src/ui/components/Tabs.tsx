import { useRef, type KeyboardEvent } from 'react';

export type TabId = 'preview' | 'source' | 'pictures';
const ORDER: readonly TabId[] = ['preview', 'source', 'pictures'];
const LABELS: Record<TabId, string> = {
  preview: 'Preview',
  source: 'Markdown',
  pictures: 'Pictures',
};

interface Props {
  active: TabId;
  onChange: (tab: TabId) => void;
  pictureCount: number;
}

export function Tabs({ active, onChange, pictureCount }: Props) {
  const list = useRef<HTMLDivElement>(null);
  const onKeyDown = (event: KeyboardEvent) => {
    const index = ORDER.indexOf(active);
    const target: Record<string, number> = {
      ArrowRight: index + 1,
      ArrowLeft: index + ORDER.length - 1,
      Home: 0,
      End: ORDER.length - 1,
    };
    const next = target[event.key];
    if (next === undefined) return;
    event.preventDefault();
    const id = ORDER[next % ORDER.length]!;
    onChange(id);
    list.current?.querySelector<HTMLElement>(`#tab-${id}`)?.focus();
  };

  return (
    <div className="tabs" role="tablist" aria-label="Output view" ref={list}>
      {ORDER.map((id) => (
        <button
          key={id}
          id={`tab-${id}`}
          type="button"
          role="tab"
          aria-selected={id === active}
          aria-controls={`panel-${id}`}
          tabIndex={id === active ? 0 : -1}
          onClick={() => onChange(id)}
          onKeyDown={onKeyDown}
        >
          {LABELS[id]}
          {id === 'pictures' && pictureCount > 0 ? ` (${pictureCount})` : ''}
        </button>
      ))}
    </div>
  );
}
