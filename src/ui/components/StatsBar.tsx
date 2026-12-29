import { useDeferredValue, useMemo } from 'react';
import type { DoneFile, PictureMode } from '../../core/types';
import { countWords, formatBytes, measureOutput } from '../lib/core';

interface Props {
  file: DoneFile;
  mode: PictureMode;
  onConvertAgain: () => void;
}

export function StatsBar({ file, mode, onConvertAgain }: Props) {
  const { result, name, size } = file;
  // Counting a large file is slow; let typing go first.
  const markdown = useDeferredValue(file.markdown);
  const out = useMemo(
    () => measureOutput(markdown, result.assets, mode),
    [markdown, result.assets, mode],
  );
  const words = useMemo(() => countWords(markdown), [markdown]);
  const n = out.pictureCount;
  return (
    <div className="stats">
      <h2 className="stats-name" title={name}>
        {name}
      </h2>
      <span>
        {formatBytes(size)} → <b>{formatBytes(out.markdownBytes)}</b> Markdown
        {n > 0 && (
          <>
            {' '}
            + <b>{formatBytes(out.pictureBytes)}</b> in {n} picture{n === 1 ? '' : 's'}
          </>
        )}
      </span>
      <span>
        {words.toLocaleString()} word{words === 1 ? '' : 's'}
      </span>
      <button type="button" className="linkbtn stats-again" onClick={onConvertAgain}>
        Convert again
      </button>
    </div>
  );
}
