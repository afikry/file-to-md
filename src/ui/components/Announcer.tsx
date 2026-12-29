import { useEffect, useRef } from 'react';
import type { FileRecord, FileStatus } from '../../core/types';

function outcome(f: FileRecord): string {
  if (f.status === 'done') return `${f.name} converted.`;
  if (f.status === 'error') return `${f.name} failed. ${f.error.message}`;
  return `${f.name} stopped.`;
}

/** One message for a whole batch, so quick conversions do not cut each other off. */
function summary(batch: readonly FileRecord[]): string {
  if (batch.length === 1) return outcome(batch[0]!);
  const counts = (['done', 'error', 'stopped'] as const)
    .map((status) => [status, batch.filter((f) => f.status === status).length] as const)
    .filter(([, n]) => n > 0);
  const words = { done: 'converted', error: 'failed', stopped: 'stopped' };
  const parts = counts.map(([status, n], i) => {
    const noun = i > 0 ? '' : n === 1 ? ' file' : ' files';
    return `${n}${noun} ${words[status]}`;
  });
  return `${parts.join(', ')}.`;
}

/** Speaks status changes. Writes to the DOM directly to avoid extra renders. */
export function Announcer({ files }: { files: readonly FileRecord[] }) {
  const region = useRef<HTMLDivElement>(null);
  const previous = useRef<ReadonlyMap<string, FileStatus>>(new Map());
  const batch = useRef(new Map<string, FileRecord>());
  useEffect(() => {
    let message = '';
    const added = files.filter((f) => !previous.current.has(f.id) && !f.isSample);
    if (added.length === 1) message = `Added ${added[0]!.name}.`;
    if (added.length > 1) message = `Added ${added.length} files.`;

    let pending = false;
    for (const f of files) {
      if (f.status === 'queued' || f.status === 'working') pending = true;
      else if (previous.current.get(f.id) !== f.status) batch.current.set(f.id, f);
    }
    previous.current = new Map(files.map((f) => [f.id, f.status]));
    if (!files.length) batch.current.clear();
    if (!pending && batch.current.size) {
      message = summary([...batch.current.values()]);
      batch.current.clear();
    }
    if (message && region.current) region.current.textContent = message;
  }, [files]);
  return <div ref={region} className="sr-only" aria-live="polite" data-testid="announcer" />;
}
