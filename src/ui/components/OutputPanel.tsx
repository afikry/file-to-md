import type { FileRecord, PictureMode } from '../../core/types';
import { formatBytes } from '../lib/core';
import { DoneView } from './DoneView';
import { NotesList } from './NotesList';
import type { TabId } from './Tabs';

interface Props {
  file: FileRecord | null;
  mode: PictureMode;
  tab: TabId;
  onTab: (tab: TabId) => void;
  onEdit: (id: string, markdown: string) => void;
  onConvertAgain: (file: FileRecord) => void;
  onToast: (message: string) => void;
}

function Pending({ file, onRetry }: { file: FileRecord; onRetry: () => void }) {
  const failed = file.status === 'error';
  const finished = failed || file.status === 'stopped';
  return (
    <>
      <div className="stats">
        <h2 className="stats-name" title={file.name}>
          {file.name}
        </h2>
        <span>{formatBytes(file.size)}</span>
      </div>
      <NotesList notes={file.notes} />
      <div className={failed ? 'panel-message problem' : 'panel-message'}>
        {file.status === 'queued' && <p>Waiting for its turn.</p>}
        {file.status === 'working' && (
          <>
            <p>{file.progress.label}…</p>
            <progress max={1} value={file.progress.fraction} aria-label="Conversion progress" />
          </>
        )}
        {file.status === 'error' && (
          <>
            <h3>Could not convert this file</h3>
            <p>{file.error.message}</p>
          </>
        )}
        {file.status === 'stopped' && <p>Conversion stopped.</p>}
        {finished && (
          <button type="button" className="btn primary" onClick={onRetry}>
            Try again
          </button>
        )}
      </div>
    </>
  );
}

export function OutputPanel({ file, onConvertAgain, ...rest }: Props) {
  return (
    <section className="output" aria-label="Markdown output">
      {!file && <p className="panel-message">Choose a file from the list to see its Markdown.</p>}
      {file?.status === 'done' && (
        <DoneView
          key={file.id}
          file={file}
          onConvertAgain={() => onConvertAgain(file)}
          {...rest}
        />
      )}
      {file && file.status !== 'done' && (
        <Pending file={file} onRetry={() => onConvertAgain(file)} />
      )}
    </section>
  );
}
