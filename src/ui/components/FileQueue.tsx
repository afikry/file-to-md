import type { DoneFile, FileRecord, PictureMode } from '../../core/types';
import { QueueItem } from './QueueItem';
import { ZipAllButton } from './ZipAllButton';

interface Props {
  files: readonly FileRecord[];
  selectedId: string | undefined;
  mode: PictureMode;
  onSelect: (id: string) => void;
  onRemove: (file: FileRecord) => void;
  onStop: () => void;
  onClear: () => void;
  onToast: (message: string) => void;
}

export function FileQueue(props: Props) {
  const { files, selectedId, mode, onSelect, onRemove, onStop, onClear, onToast } = props;
  const working = files.some((f) => f.status === 'working');
  const stoppable = files.some(
    (f) => f.status === 'queued' || (f.status === 'working' && f.progress.label !== 'Stopping'),
  );
  const done = files.filter((f): f is DoneFile => f.status === 'done');

  return (
    <section className="files" aria-labelledby="files-title">
      <div className="files-head">
        <h2 id="files-title">Files ({files.length})</h2>
        {stoppable && (
          <button type="button" className="linkbtn" onClick={onStop}>
            Stop
          </button>
        )}
        <button type="button" className="linkbtn" onClick={onClear} disabled={working}>
          Clear all
        </button>
      </div>
      <ul className="queue">
        {files.map((file) => (
          <QueueItem
            key={file.id}
            file={file}
            mode={mode}
            selected={file.id === selectedId}
            onSelect={onSelect}
            onRemove={onRemove}
          />
        ))}
      </ul>
      {done.length > 1 && <ZipAllButton files={done} mode={mode} onToast={onToast} />}
    </section>
  );
}
