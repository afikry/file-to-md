import { FilePicker } from './FilePicker';

interface Props {
  onFiles: (files: File[]) => void;
  settingsOpen: boolean;
  onToggleSettings: () => void;
}

export function AddBar({ onFiles, settingsOpen, onToggleSettings }: Props) {
  return (
    <div className="addbar">
      <FilePicker label="Add files" onFiles={onFiles} />
      <p>Or drop or paste them anywhere on this page.</p>
      <button
        type="button"
        className="btn"
        aria-expanded={settingsOpen}
        aria-controls="settings"
        onClick={onToggleSettings}
      >
        Settings
      </button>
    </div>
  );
}
