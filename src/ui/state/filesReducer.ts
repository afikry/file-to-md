import type {
  ConversionError,
  ConversionProgress,
  ConversionResult,
  DoneFile,
  FileRecord,
} from '../../core/types';
import { uniqueBaseName } from '../lib/core';

const LARGE_FILE = 300 * 1048576;
const LARGE_NOTE =
  'This is a very large file. Converting it may be slow, and the browser may run out of memory.';

export interface FilesState {
  readonly files: readonly FileRecord[];
  readonly selectedId: string | null;
}

export const initialState: FilesState = { files: [], selectedId: null };

export interface NewFile {
  readonly id: string;
  readonly file: File;
}

export type FilesAction =
  | { type: 'add'; items: readonly NewFile[]; isSample?: boolean }
  | { type: 'start'; id: string }
  | { type: 'progress'; id: string; progress: ConversionProgress }
  | { type: 'note'; id: string; note: string }
  | { type: 'done'; id: string; result: ConversionResult }
  | { type: 'fail'; id: string; error: ConversionError }
  | { type: 'edit'; id: string; markdown: string }
  | { type: 'requeue' | 'remove' | 'select'; id: string }
  | { type: 'stop' }
  | { type: 'clear' };

export function isEdited(record: FileRecord): record is DoneFile {
  return record.status === 'done' && record.markdown !== record.result.markdown;
}

/** The fields every status shares. */
function common(record: FileRecord) {
  const { id, name, size, base, file, isSample, notes } = record;
  return { id, name, size, base, file, isSample, notes };
}

function update(
  state: FilesState,
  id: string,
  change: (record: FileRecord) => FileRecord,
): FilesState {
  return { ...state, files: state.files.map((f) => (f.id === id ? change(f) : f)) };
}

function add(state: FilesState, items: readonly NewFile[], isSample: boolean): FilesState {
  if (!items.length) return state;
  const kept = isSample ? state.files : state.files.filter((f) => !f.isSample);
  const taken = new Set(kept.map((f) => f.base));
  const added = items.map(({ id, file }): FileRecord => {
    const base = uniqueBaseName(file.name, taken);
    taken.add(base);
    const notes = file.size > LARGE_FILE ? [LARGE_NOTE] : [];
    return { id, file, base, notes, isSample, name: file.name, size: file.size, status: 'queued' };
  });
  const keepSelection = kept.some((f) => f.id === state.selectedId);
  return {
    files: [...kept, ...added],
    selectedId: keepSelection ? state.selectedId : (added[0]?.id ?? null),
  };
}

function remove(state: FilesState, id: string): FilesState {
  const index = state.files.findIndex((f) => f.id === id);
  if (index < 0 || state.files[index]?.status === 'working') return state;
  const files = state.files.filter((f) => f.id !== id);
  const neighbour = files[Math.min(index, files.length - 1)]?.id ?? null;
  return { files, selectedId: state.selectedId === id ? neighbour : state.selectedId };
}

export function filesReducer(state: FilesState, action: FilesAction): FilesState {
  switch (action.type) {
    case 'add':
      return add(state, action.items, action.isSample ?? false);
    case 'start':
      return update(state, action.id, (f) => ({
        ...common(f),
        status: 'working',
        progress: { fraction: 0, label: 'Starting' },
      }));
    case 'progress':
      return update(state, action.id, (f) =>
        f.status === 'working' ? { ...f, progress: action.progress } : f,
      );
    case 'note':
      return update(state, action.id, (f) =>
        f.notes.includes(action.note) ? f : { ...f, notes: [...f.notes, action.note] },
      );
    case 'done':
      return update(state, action.id, (f) => ({
        ...common(f),
        notes: [...new Set([...f.notes, ...action.result.notes])],
        status: 'done',
        result: action.result,
        markdown: action.result.markdown,
      }));
    case 'fail':
      return update(state, action.id, (f) =>
        action.error.code === 'aborted'
          ? { ...common(f), status: 'stopped' }
          : { ...common(f), status: 'error', error: action.error },
      );
    case 'edit':
      return update(state, action.id, (f) =>
        f.status === 'done' ? { ...f, markdown: action.markdown } : f,
      );
    case 'requeue':
      return update(state, action.id, (f) =>
        f.status === 'working' ? f : { ...common(f), notes: [], status: 'queued' },
      );
    case 'stop':
      return {
        ...state,
        files: state.files.map((f): FileRecord => {
          if (f.status === 'queued') return { ...common(f), status: 'stopped' };
          if (f.status !== 'working') return f;
          return { ...f, progress: { ...f.progress, label: 'Stopping' } };
        }),
      };
    case 'remove':
      return remove(state, action.id);
    case 'select':
      return { ...state, selectedId: action.id };
    case 'clear':
      return state.files.some((f) => f.status === 'working') ? state : initialState;
  }
}
