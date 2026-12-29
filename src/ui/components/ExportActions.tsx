import { useRef, useState } from 'react';
import type { DoneFile, PictureMode } from '../../core/types';
import { buildZip, exportMarkdown } from '../lib/core';
import { copyText, downloadBlob } from '../lib/download';

interface Props {
  file: DoneFile;
  mode: PictureMode;
  onToast: (message: string) => void;
}

export function ExportActions({ file, mode, onToast }: Props) {
  const [working, setWorking] = useState(false);
  // Not the disabled attribute: that would drop focus from the pressed button.
  const busy = useRef(false);
  const { base, markdown } = file;
  const { assets } = file.result;

  const guard = async (failure: string, task: () => Promise<void>) => {
    if (busy.current) return;
    busy.current = true;
    setWorking(true);
    try {
      await task();
    } catch (error) {
      console.error(error);
      onToast(failure);
    } finally {
      busy.current = false;
      setWorking(false);
    }
  };

  const copy = () =>
    guard('Could not copy the Markdown. Try again.', async () => {
      const copied = await copyText(await exportMarkdown(markdown, assets, mode));
      if (!copied) return onToast('Copying was blocked. Open the Markdown tab and copy from there.');
      const linked = mode === 'files' && assets.length > 0;
      onToast(
        linked
          ? 'Markdown copied. Pictures are linked as images/…; the .zip has the files.'
          : 'Markdown copied.',
      );
    });

  const downloadMd = () =>
    guard('Could not create the .md file. Try again.', async () => {
      const text = await exportMarkdown(markdown, assets, mode);
      downloadBlob(`${base}.md`, new Blob([text], { type: 'text/markdown' }));
    });

  const downloadZip = () =>
    guard('Could not create the .zip file. Try again.', async () => {
      downloadBlob(`${base}-markdown.zip`, await buildZip([{ base, markdown, assets }], mode));
    });

  return (
    <div className="actions">
      <button type="button" className="btn" onClick={copy} aria-disabled={working}>
        Copy
      </button>
      <button type="button" className="btn" onClick={downloadMd} aria-disabled={working}>
        Download .md
      </button>
      <button type="button" className="btn primary" onClick={downloadZip} aria-disabled={working}>
        Download .zip
      </button>
    </div>
  );
}
