import { useEffect, useRef } from 'react';
import type { FileRecord, FileStatus } from '../../core/types';

function describe(
  files: readonly FileRecord[],
  previous: ReadonlyMap<string, FileStatus>,
): string {
  const messages: string[] = [];
  const added = files.filter((f) => !previous.has(f.id) && !f.isSample);
  if (added.length === 1) messages.push(`Added ${added[0]!.name}.`);
  if (added.length > 1) messages.push(`Added ${added.length} files.`);
  for (const f of files) {
    if (previous.get(f.id) === f.status) continue;
    if (f.status === 'done') messages.push(`${f.name} converted.`);
    if (f.status === 'stopped') messages.push(`${f.name} stopped.`);
    if (f.status === 'error') messages.push(`${f.name} failed. ${f.error.message}`);
  }
  return messages.join(' ');
}

/** Speaks status changes. Writes to the DOM directly to avoid extra renders. */
export function Announcer({ files }: { files: readonly FileRecord[] }) {
  const region = useRef<HTMLDivElement>(null);
  const previous = useRef<ReadonlyMap<string, FileStatus>>(new Map());
  useEffect(() => {
    const message = describe(files, previous.current);
    previous.current = new Map(files.map((f) => [f.id, f.status]));
    if (message && region.current) region.current.textContent = message;
  }, [files]);
  return <div ref={region} className="sr-only" aria-live="polite" data-testid="announcer" />;
}
