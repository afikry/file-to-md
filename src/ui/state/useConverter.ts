import { useCallback, useEffect, useReducer, useRef } from 'react';
import {
  isConversionError,
  type ConversionProgress,
  type ConvertOptions,
  type QueuedFile,
} from '../../core/types';
import { convertFile, toConversionError } from '../lib/core';
import { filesReducer, initialState, type FilesState, type NewFile } from './filesReducer';

let lastId = 0;
const newFile = (file: File): NewFile => ({ id: `f${++lastId}`, file });

function init(makeSample?: () => File): FilesState {
  if (!makeSample) return initialState;
  return filesReducer(initialState, {
    type: 'add',
    items: [newFile(makeSample())],
    isSample: true,
  });
}

export function useConverter(options: ConvertOptions, makeSample?: () => File) {
  const [state, dispatch] = useReducer(filesReducer, makeSample, init);
  const abort = useRef(new AbortController());
  const running = useRef(false);
  const latestOptions = useRef(options);

  useEffect(() => {
    latestOptions.current = options;
  }, [options]);

  const run = useCallback(async (record: QueuedFile) => {
    const { id, base, file } = record;
    const { signal } = abort.current;
    const { compress, vector, markers } = latestOptions.current;
    let frame = 0;
    let latest: ConversionProgress | null = null;
    // At most one progress update per animation frame.
    const onProgress = (progress: ConversionProgress) => {
      latest = progress;
      frame ||= requestAnimationFrame(() => {
        frame = 0;
        if (latest && !signal.aborted) dispatch({ type: 'progress', id, progress: latest });
      });
    };
    dispatch({ type: 'start', id });
    try {
      const result = await convertFile(
        file,
        { compress, vector, markers },
        { base, signal, onProgress, onNote: (note) => dispatch({ type: 'note', id, note }) },
      );
      running.current = false;
      dispatch({ type: 'done', id, result });
    } catch (cause) {
      const error = isConversionError(cause) ? cause : toConversionError(cause, '');
      if (error.code !== 'aborted') console.error(cause);
      running.current = false;
      dispatch({ type: 'fail', id, error });
    } finally {
      cancelAnimationFrame(frame);
    }
  }, []);

  useEffect(() => {
    if (running.current) return;
    const next = state.files.find((f): f is QueuedFile => f.status === 'queued');
    if (!next) return;
    running.current = true;
    void run(next);
  }, [state.files, run]);

  const add = useCallback((files: readonly File[]) => {
    dispatch({ type: 'add', items: files.map(newFile) });
  }, []);
  const stop = useCallback(() => {
    abort.current.abort();
    abort.current = new AbortController();
    dispatch({ type: 'stop' });
  }, []);
  const remove = useCallback((id: string) => dispatch({ type: 'remove', id }), []);
  const retry = useCallback((id: string) => dispatch({ type: 'requeue', id }), []);
  const select = useCallback((id: string) => dispatch({ type: 'select', id }), []);
  const clear = useCallback(() => dispatch({ type: 'clear' }), []);
  const edit = useCallback(
    (id: string, markdown: string) => dispatch({ type: 'edit', id, markdown }),
    [],
  );

  return {
    files: state.files,
    selected: state.files.find((f) => f.id === state.selectedId) ?? null,
    busy: state.files.some((f) => f.status === 'working' || f.status === 'queued'),
    add,
    stop,
    remove,
    retry,
    select,
    clear,
    edit,
  };
}

export type Converter = ReturnType<typeof useConverter>;
