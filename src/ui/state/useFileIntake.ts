import { useEffect, useState } from 'react';

const carriesFiles = (event: DragEvent) =>
  event.dataTransfer?.types.includes('Files') ?? false;

/** Files arriving behind a modal would change what its question refers to. */
const dialogOpen = () => document.querySelector('dialog[open]') !== null;

/** Clipboard screenshots all arrive as "image.png"; give each a useful name. */
function named(file: File, index: number): File {
  if (file.name && file.name !== 'image.png') return file;
  const ext = file.type.split('/')[1]?.split('+')[0]?.replace('jpeg', 'jpg') || 'png';
  return new File([file], `pasted-${Date.now()}-${index + 1}.${ext}`, { type: file.type });
}

/**
 * Page-wide file drop and paste. Drags and pastes without files are left alone,
 * so dragging text into the editor still works. Returns true while files hover.
 */
export function useFileIntake(add: (files: File[]) => void): boolean {
  const [over, setOver] = useState(false);

  useEffect(() => {
    let depth = 0;
    const reset = () => {
      depth = 0;
      setOver(false);
    };
    const enter = (event: DragEvent) => {
      if (!carriesFiles(event)) return;
      event.preventDefault();
      depth++;
      setOver(!dialogOpen());
    };
    const move = (event: DragEvent) => {
      if (!carriesFiles(event)) return;
      event.preventDefault();
      if (dialogOpen() && event.dataTransfer) event.dataTransfer.dropEffect = 'none';
    };
    const leave = (event: DragEvent) => {
      if (carriesFiles(event) && --depth <= 0) reset();
    };
    const drop = (event: DragEvent) => {
      if (!carriesFiles(event)) return;
      event.preventDefault();
      reset();
      const files = Array.from(event.dataTransfer?.files ?? []);
      if (files.length && !dialogOpen()) add(files);
    };
    const paste = (event: ClipboardEvent) => {
      const target = event.target;
      if (target instanceof HTMLTextAreaElement || target instanceof HTMLInputElement) return;
      const files = Array.from(event.clipboardData?.files ?? []);
      if (!files.length || dialogOpen()) return;
      event.preventDefault();
      add(files.map(named));
    };
    const listeners = new AbortController();
    const { signal } = listeners;
    document.addEventListener('dragenter', enter, { signal });
    document.addEventListener('dragover', move, { signal });
    document.addEventListener('dragleave', leave, { signal });
    document.addEventListener('drop', drop, { signal });
    document.addEventListener('dragend', reset, { signal });
    document.addEventListener('paste', paste, { signal });
    return () => listeners.abort();
  }, [add]);

  return over;
}
