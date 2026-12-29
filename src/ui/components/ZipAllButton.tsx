import { useRef, useState } from 'react';
import type { DoneFile, PictureMode } from '../../core/types';
import { buildZip } from '../lib/core';
import { downloadBlob } from '../lib/download';

interface Props {
  files: readonly DoneFile[];
  mode: PictureMode;
  onToast: (message: string) => void;
}

export function ZipAllButton({ files, mode, onToast }: Props) {
  const [working, setWorking] = useState(false);
  const busy = useRef(false);
  const download = async () => {
    if (busy.current) return;
    busy.current = true;
    setWorking(true);
    try {
      const entries = files.map(({ base, markdown, result }) => ({
        base,
        markdown,
        assets: result.assets,
      }));
      downloadBlob('markdown-files.zip', await buildZip(entries, mode));
    } catch (error) {
      console.error(error);
      onToast('Could not create the .zip file. Try again.');
    } finally {
      busy.current = false;
      setWorking(false);
    }
  };
  return (
    <button type="button" className="btn wide" onClick={download} aria-disabled={working}>
      Download all as .zip ({files.length} files)
    </button>
  );
}
