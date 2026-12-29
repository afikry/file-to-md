import { useEffect, useRef } from 'react';
import type { FileRecord } from '../../core/types';
import type { ConfirmRequest } from '../components/ConfirmDialog';
import { isEdited } from './filesReducer';
import type { Converter } from './useConverter';

/**
 * Queue actions that need confirmation, and focus recovery: these actions remove
 * the control that was pressed, so focus moves to the list or the add button.
 */
export function useFileActions(
  converter: Converter,
  ask: (request: ConfirmRequest) => void,
  toast: (message: string) => void,
) {
  const refocus = useRef(false);
  const { files } = converter;

  useEffect(() => {
    if (!refocus.current) return;
    refocus.current = false;
    const target =
      document.querySelector<HTMLElement>('.queue-select[aria-current="true"]') ??
      document.querySelector<HTMLElement>('[data-choose]');
    target?.focus();
  }, [files]);

  const run = (action: () => void) => {
    refocus.current = true;
    action();
  };

  return {
    stop: () => run(converter.stop),
    remove(file: FileRecord) {
      if (file.status === 'working') {
        toast('Wait for this file to finish, or press Stop first.');
        return;
      }
      const remove = () => run(() => converter.remove(file.id));
      if (!isEdited(file)) return remove();
      ask({
        title: 'Remove this file?',
        body: `Your edits to ${file.name} will be lost.`,
        confirmLabel: 'Remove',
        onConfirm: remove,
      });
    },
    clear() {
      ask({
        title: 'Clear all files?',
        body: files.some(isEdited)
          ? 'All results, including your edits, will be lost.'
          : 'All results in the list will be lost. The original files are not touched.',
        confirmLabel: 'Clear all',
        onConfirm: () => run(converter.clear),
      });
    },
    convertAgain(file: FileRecord) {
      const again = () => run(() => converter.retry(file.id));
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
