import type { MouseEvent } from 'react';
import { FilePicker } from './FilePicker';

interface Props {
  over: boolean;
  onFiles: (files: File[]) => void;
}

/** Clicking anywhere in the large area opens the picker; keyboards use the button. */
function openPicker(event: MouseEvent<HTMLDivElement>) {
  event.currentTarget.querySelector<HTMLButtonElement>('[data-choose]')?.click();
}

export function DropZone({ over, onFiles }: Props) {
  return (
    <div className={over ? 'drop over' : 'drop'} onClick={openPicker}>
      <svg viewBox="0 0 64 64" aria-hidden="true" className="drop-icon">
        <rect x="14" y="6" width="36" height="46" rx="6" className="sheet" />
        <path d="M22 18h20M22 25h14M22 32h20" className="lines" />
        <circle cx="46" cy="46" r="13" className="dot" />
        <path d="M46 39v13m-5-5 5 5 5-5" className="arrow" />
      </svg>
      <h2>Drop files to convert</h2>
      <p>You can also paste them.</p>
      <FilePicker label="Choose files" onFiles={onFiles} />
      <p className="drop-formats">
        PDF, Word, PowerPoint, Excel, CSV, EPUB, HTML, e-mail, notebooks, images, ZIP and more
      </p>
      <p className="drop-formats">Files are converted on this device and never uploaded.</p>
    </div>
  );
}
