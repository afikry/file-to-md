import { useCallback } from 'react';
import type { FileRecord } from '../../core/types';
import type { ConfirmRequest } from '../components/ConfirmDialog';
import { isEdited } from './filesReducer';
import type { Converter } from './useConverter';

/** Queue actions that need confirmation. */
export function useFileActions(
  converter: Converter,
  ask: (request: ConfirmRequest) => void,
  toast: (message: string) => void,
) {
  const { files, remove: drop } = converter;

  // Stable, so memoised queue rows are not redrawn on every change.
  const remove = useCallback(
    (file: FileRecord) => {
      if (file.status === 'working') {
        toast('Wait for this file to finish, or press Stop first.');
        return;
      }
      if (!isEdited(file)) return drop(file.id);
      ask({
        title: 'Remove this file?',
        body: `Your edits to ${file.name} will be lost.`,
        confirmLabel: 'Remove',
        onConfirm: () => drop(file.id),
      });
    },
    [drop, ask, toast],
  );

  return {
    stop: converter.stop,
    remove,
    clear() {
      ask({
        title: 'Clear all files?',
        body: files.some(isEdited)
          ? 'All results, including your edits, will be lost.'
          : 'All results in the list will be lost. The original files are not touched.',
        confirmLabel: 'Clear all',
        onConfirm: converter.clear,
      });
    },
    convertAgain(file: FileRecord) {
      const again = () => converter.retry(file.id);
      if (!isEdited(file)) return again();
      ask({
        title: 'Convert again?',
        body: `Your edits to ${file.name} will be replaced.`,
        confirmLabel: 'Convert again',
        onConfirm: again,
      });
    },
  };
}
