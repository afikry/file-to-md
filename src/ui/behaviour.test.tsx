import { act, cleanup, fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Asset, ConvertRequest } from '../core/types';
import { App } from './App';
import { useAssetUrls } from './state/useAssetUrls';
import { coreMock, result, textFile } from './test/coreMock';

vi.mock('./lib/core', async () => (await import('./test/coreMock')).coreMock);

const pwa = vi.hoisted(() => ({
  options: {} as { onNeedReload?: () => void },
  needRefresh: false,
  update: vi.fn(),
}));
vi.mock('./lib/pwa', async () => {
  const { useState } = await import('react');
  return {
    useRegisterSW: (options: { onNeedReload?: () => void } = {}) => {
      pwa.options = options;
      const [needRefresh, setNeedRefresh] = useState(pwa.needRefresh);
      return {
        needRefresh: [needRefresh, setNeedRefresh],
        offlineReady: [false, vi.fn()],
        updateServiceWorker: pwa.update,
      };
    },
  };
});

const reload = vi.fn();

beforeEach(() => {
  localStorage.clear();
  pwa.needRefresh = false;
  pwa.update.mockReset();
  reload.mockReset();
  coreMock.measureOutput.mockClear();
  coreMock.buildZip.mockReset().mockImplementation(async () => new Blob(['zip']));
  coreMock.convertFile.mockReset().mockImplementation(async (file: File) => result(`# ${file.name}`));
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const upload = (...names: string[]) =>
  userEvent.upload(screen.getByTestId('file-input'), names.map((n) => textFile(n)));
const row = (name: string) =>
  screen.getAllByTitle(name).map((el) => el.closest('button')).find(Boolean)!;
const announcer = () => screen.getByTestId('announcer');

/** Conversions that finish only when the test says so. */
function deferredConversions() {
  const pending: { name: string; request: ConvertRequest; done: () => void; fail: () => void }[] = [];
  coreMock.convertFile.mockImplementation(
    (file: File, _options: unknown, request: ConvertRequest) =>
      new Promise((resolve, reject) => {
        pending.push({
          name: file.name,
          request,
          done: () => resolve(result(`# ${file.name}`)),
          fail: () => reject(new Error('broken')),
        });
      }),
  );
  const settle = async (how: 'done' | 'fail' = 'done') => {
    await waitFor(() => expect(pending.length).toBeGreaterThan(0));
    await act(async () => pending.shift()![how]());
  };
  return { pending, settle };
}

describe('updates', () => {
  it('reloads only the tab that chose Reload', async () => {
    vi.stubGlobal('location', { reload });
    pwa.needRefresh = true;
    render(<App />);
    await userEvent.click(screen.getByRole('button', { name: 'Reload' }));
    act(() => pwa.options.onNeedReload?.());
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('keeps a banner in other tabs, which reload when asked', async () => {
    vi.stubGlobal('location', { reload });
    render(<App />);
    expect(pwa.options.onNeedReload).toBeTypeOf('function');
    act(() => pwa.options.onNeedReload!());
    expect(reload).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: 'Reload' }));
    expect(reload).toHaveBeenCalledTimes(1);
  });
});

describe('measuring', () => {
  const measured = () => coreMock.measureOutput.mock.calls.map((c) => c[0]);

  it('does not measure other files again on edits or progress', async () => {
    render(<App />);
    await upload('a.txt', 'b.txt');
    await screen.findByRole('button', { name: /download all/i });
    await userEvent.click(screen.getByRole('tab', { name: 'Markdown' }));
    coreMock.measureOutput.mockClear();
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'edited' } });
    await waitFor(() => expect(measured()).toContain('edited'));
    expect(measured()).not.toContain('# b.txt');

    const { pending } = deferredConversions();
    coreMock.measureOutput.mockClear();
    await upload('c.txt');
    await waitFor(() => expect(pending).toHaveLength(1));
    act(() => pending[0]!.request.onProgress?.({ fraction: 0.5, label: 'Half' }));
    await screen.findAllByText('Half');
    expect(measured()).toEqual([]);
  });
});

describe('picture URLs', () => {
  it('returns one stable empty map when there are no pictures', () => {
    const seen: unknown[] = [];
    const none: Asset[] = [];
    renderHook(() => seen.push(useAssetUrls(none)));
    expect(new Set(seen).size).toBe(1);
  });

  it('is null until the URLs for the pictures exist', () => {
    const create = vi.fn(() => 'blob:x');
    vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: create, revokeObjectURL: vi.fn() }));
    const assets = [{ name: 'p.png', blob: new Blob(['p']) }] as unknown as Asset[];
    const seen: (ReadonlyMap<string, string> | null)[] = [];
    renderHook(() => seen.push(useAssetUrls(assets)));
    expect(seen[0]).toBeNull();
    expect(seen.at(-1)?.get('p.png')).toBe('blob:x');
    expect(seen.every((urls) => urls === null || urls.size === 1)).toBe(true);
  });
});

describe('dialogs', () => {
  it('ignores dropped and pasted files while one is open', async () => {
    render(<App />);
    await upload('a.txt');
    await userEvent.click(screen.getByRole('button', { name: 'Clear all' }));
    const files = [textFile('late.txt')];
    const prevented = !fireEvent.drop(document.body, { dataTransfer: { types: ['Files'], files } });
    fireEvent.paste(document.body, { clipboardData: { files } });
    expect(prevented).toBe(true);
    expect(screen.queryAllByTitle('late.txt')).toHaveLength(0);
  });
});

describe('focus', () => {
  it('moves to the selected file when Choose files disappears', async () => {
    render(<App />);
    screen.getByRole('button', { name: 'Choose files' }).focus();
    fireEvent.change(screen.getByTestId('file-input'), { target: { files: [textFile('a.txt')] } });
    await waitFor(() => expect(row('a.txt')).toHaveFocus());
  });

  it('moves to the file when Stop disappears', async () => {
    deferredConversions();
    render(<App />);
    await upload('a.txt', 'b.txt');
    await userEvent.click(screen.getByRole('button', { name: 'Stop' }));
    await waitFor(() => expect(row('a.txt')).toHaveFocus());
  });

  it('is not lost when the update banner is dismissed', async () => {
    pwa.needRefresh = true;
    render(<App />);
    await userEvent.click(screen.getByRole('button', { name: 'Later' }));
    await waitFor(() => expect(row('field-trial-notes.html')).toHaveFocus());
  });
});

describe('export buttons', () => {
  it.each(['Download .zip', 'Download all as .zip (2 files)'])(
    '%s stays focusable and ignores clicks while working',
    async (name) => {
      render(<App />);
      await upload('a.txt', 'b.txt');
      await screen.findByRole('button', { name: /download all/i });
      coreMock.buildZip.mockImplementation(() => new Promise<Blob>(() => {}));
      const button = screen.getByRole('button', { name });
      await userEvent.click(button);
      expect(button).not.toHaveAttribute('disabled');
      expect(button).toHaveAttribute('aria-disabled', 'true');
      await userEvent.click(button);
      expect(coreMock.buildZip).toHaveBeenCalledTimes(1);
    },
  );
});

describe('announcements', () => {
  it('summarises a batch once the queue is empty', async () => {
    const { settle } = deferredConversions();
    render(<App />);
    await settle(); // the sample
    await upload('a.txt', 'b.txt', 'c.txt');
    vi.spyOn(console, 'error').mockImplementation(() => {});
    await settle();
    await settle('fail');
    expect(announcer()).toHaveTextContent('Added 3 files.');
    await settle();
    expect(announcer()).toHaveTextContent('2 files converted, 1 failed.');
    vi.mocked(console.error).mockRestore();
  });
});

describe('search engines', () => {
  it('keeps the workspace out of snippets', () => {
    render(<App />);
    expect(screen.getByRole('list').closest('[data-nosnippet]')).not.toBeNull();
  });
});
