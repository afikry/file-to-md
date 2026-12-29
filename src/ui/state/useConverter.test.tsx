import { cleanup } from '@testing-library/react';
import { afterEach as cleanupAfter } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';
import { StrictMode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ConversionError, DEFAULT_SETTINGS, type ConvertRequest } from '../../core/types';
import { coreMock, result, textFile } from '../test/coreMock';
import { useConverter } from './useConverter';

cleanupAfter(cleanup);

vi.mock('../lib/core', async () => (await import('../test/coreMock')).coreMock);

interface Call {
  name: string;
  request: ConvertRequest;
  resolve: () => void;
}
let calls: Call[] = [];

beforeEach(() => {
  calls = [];
  coreMock.convertFile.mockReset().mockImplementation(
    (file: File, _options: unknown, request: ConvertRequest) =>
      new Promise((resolve, reject) => {
        calls.push({ name: file.name, request, resolve: () => resolve(result(file.name)) });
        request.signal.addEventListener('abort', () =>
          setTimeout(() => reject(new ConversionError('aborted', 'Stopped')), 5),
        );
      }),
  );
});

const setup = () =>
  renderHook(() => useConverter(DEFAULT_SETTINGS), { wrapper: StrictMode });

describe('useConverter', () => {
  it('converts one file at a time', async () => {
    const { result: hook } = setup();
    act(() => hook.current.add([textFile('a'), textFile('b')]));
    await waitFor(() => expect(calls).toHaveLength(1));
    expect(hook.current.busy).toBe(true);
    act(() => calls[0]!.resolve());
    await waitFor(() => expect(calls).toHaveLength(2));
    act(() => calls[1]!.resolve());
    await waitFor(() => expect(hook.current.busy).toBe(false));
    expect(hook.current.files.map((f) => f.status)).toEqual(['done', 'done']);
  });

  it('runs files added after Stop normally', async () => {
    const { result: hook } = setup();
    act(() => hook.current.add([textFile('a'), textFile('b')]));
    await waitFor(() => expect(calls).toHaveLength(1));
    act(() => hook.current.stop());
    act(() => hook.current.add([textFile('c')]));
    // The runner waits for the stopped conversion to settle.
    expect(calls).toHaveLength(1);
    await waitFor(() => expect(calls).toHaveLength(2));
    expect(calls[1]!.name).toBe('c');
    expect(calls[1]!.request.signal.aborted).toBe(false);
    act(() => calls[1]!.resolve());
    await waitFor(() =>
      expect(hook.current.files.map((f) => f.status)).toEqual(['stopped', 'stopped', 'done']),
    );
  });

  it('records the error and converts again on retry', async () => {
    coreMock.convertFile.mockRejectedValueOnce(new ConversionError('damaged', 'Broken'));
    const { result: hook } = setup();
    act(() => hook.current.add([textFile('a')]));
    await waitFor(() => expect(hook.current.files[0]?.status).toBe('error'));
    act(() => hook.current.retry(hook.current.files[0]!.id));
    await waitFor(() => expect(calls).toHaveLength(1));
    act(() => calls[0]!.resolve());
    await waitFor(() => expect(hook.current.files[0]?.status).toBe('done'));
  });

  it('loads the initial sample once', async () => {
    const sample = textFile('sample.html');
    const make = () => sample;
    const { result: hook } = renderHook(() => useConverter(DEFAULT_SETTINGS, make), {
      wrapper: StrictMode,
    });
    await waitFor(() => expect(calls).toHaveLength(1));
    expect(hook.current.files).toHaveLength(1);
    expect(hook.current.files[0]!.isSample).toBe(true);
  });
});
