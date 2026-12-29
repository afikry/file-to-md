import { useRef } from 'react';

interface Props {
  label: string;
  onFiles: (files: File[]) => void;
}

/** A visible button that opens a hidden multi-file input. */
export function FilePicker({ label, onFiles }: Props) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <>
      <button
        type="button"
        className="btn primary"
        data-choose
        onClick={(event) => {
          event.stopPropagation();
          input.current?.click();
        }}
      >
        {label}
      </button>
      <input
        ref={input}
        type="file"
        multiple
        hidden
        data-testid="file-input"
        onClick={(event) => event.stopPropagation()}
        onChange={(event) => {
          const files = Array.from(event.target.files ?? []);
          event.target.value = '';
          if (files.length) onFiles(files);
        }}
      />
    </>
  );
}
