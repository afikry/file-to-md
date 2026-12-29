import type { FileRecord, PictureMode } from '../../core/types';
import { formatBytes, measureOutput } from '../lib/core';

const STATUS: Record<FileRecord['status'], [string, string]> = {
  queued: ['…', 'Waiting'],
  working: ['↻', 'Converting'],
  done: ['✓', 'Done'],
  error: ['!', 'Failed'],
  stopped: ['■', 'Stopped'],
};

function Sizes({ file, mode }: { file: FileRecord; mode: PictureMode }) {
  if (file.status !== 'done') return <span className="size">{formatBytes(file.size)}</span>;
  const out = measureOutput(file.markdown, file.result.assets, mode);
  return (
    <span className="size">
      {formatBytes(file.size)} → <b>{formatBytes(out.markdownBytes)}</b>
      {out.pictureCount > 0 && ` + ${formatBytes(out.pictureBytes)} pictures`}
    </span>
  );
}

interface Props {
  file: FileRecord;
  mode: PictureMode;
  selected: boolean;
  onSelect: (id: string) => void;
  onRemove: (file: FileRecord) => void;
}

export function QueueItem({ file, mode, selected, onSelect, onRemove }: Props) {
  const [icon, label] = STATUS[file.status];
  const working = file.status === 'working';
  return (
    <li className="queue-item">
      <button
        type="button"
        className="queue-select"
        aria-current={selected}
        onClick={() => onSelect(file.id)}
      >
        <span className="queue-name" title={file.name}>
          {file.name}
        </span>
        <span className="queue-meta">
          {file.isSample && <span>Sample</span>}
          <span className={`status ${file.status}`}>
            <span aria-hidden="true">{icon} </span>
            {working ? file.progress.label : label}
          </span>
          <Sizes file={file} mode={mode} />
        </span>
        {working && (
          <progress max={1} value={file.progress.fraction} aria-label={`Converting ${file.name}`} />
        )}
      </button>
      <button
        type="button"
        className="queue-remove"
        aria-label={`Remove ${file.name}`}
        aria-disabled={working}
        onClick={() => onRemove(file)}
      >
        <span aria-hidden="true">×</span>
      </button>
    </li>
  );
}
