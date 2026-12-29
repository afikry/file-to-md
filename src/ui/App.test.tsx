import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from './App';
import { ErrorBoundary } from './components/ErrorBoundary';
import { deleteLegacyCache } from './lib/legacyCache';
import { coreMock, result, textFile } from './test/coreMock';

vi.mock('./lib/core', async () => (await import('./test/coreMock')).coreMock);
const pwa = vi.hoisted(() => ({ needRefresh: false, update: vi.fn() }));
vi.mock('./lib/pwa', () => ({
  useRegisterSW: () => ({
    needRefresh: [pwa.needRefresh, vi.fn()],
    offlineReady: [false, vi.fn()],
    updateServiceWorker: pwa.update,
  }),
}));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
beforeEach(() => {
  localStorage.clear();
  pwa.needRefresh = false;
  coreMock.convertFile.mockReset().mockImplementation(async (file: File) => result(file.name));
});

const upload = (...names: string[]) =>
  userEvent.upload(screen.getByTestId('file-input'), names.map((n) => textFile(n)));

describe('App', () => {
  it('shows the large drop area with the sample, then a compact bar for real files', async () => {
    render(<App />);
    expect(screen.getByRole('heading', { name: 'Drop files to convert' })).toBeInTheDocument();
    await upload('a.txt', 'b.txt');
    expect(screen.queryByRole('heading', { name: 'Drop files to convert' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Add files' })).toBeInTheDocument();
    expect(screen.queryByText('field-trial-notes.html')).toBeNull();
    expect(await screen.findByRole('button', { name: /download all/i })).toBeInTheDocument();
    expect(screen.getByTestId('announcer')).toHaveTextContent('2 files converted.');
  });

  it('asks before replacing edited text', async () => {
    render(<App />);
    await upload('a.txt');
    await userEvent.click(await screen.findByRole('tab', { name: 'Markdown' }));
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'mine' } });
    await userEvent.click(screen.getByRole('button', { name: 'Convert again' }));
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.getByRole('textbox')).toHaveValue('mine');
    expect(coreMock.convertFile.mock.calls.filter((c) => c[0].name === 'a.txt')).toHaveLength(1);
  });

  it('returns to the empty state after clear all', async () => {
    render(<App />);
    await upload('a.txt');
    await screen.findByRole('tab', { name: 'Preview' });
    await userEvent.click(screen.getByRole('button', { name: 'Clear all' }));
    const dialog = screen.getByRole('dialog');
    await userEvent.click(
      Array.from(dialog.querySelectorAll('button')).find((b) => b.textContent === 'Clear all')!,
    );
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Choose files' })).toHaveFocus(),
    );
  });

  it('offers to reload for an update', async () => {
    pwa.needRefresh = true;
    render(<App />);
    await userEvent.click(screen.getByRole('button', { name: 'Reload' }));
    expect(pwa.update).toHaveBeenCalledWith(true);
  });

  it('deletes the old cache', () => {
    const remove = vi.fn(async () => true);
    vi.stubGlobal('caches', { delete: remove });
    deleteLegacyCache();
    expect(remove).toHaveBeenCalledWith('f2md-v3');
  });

  it('explains how to recover from a crash', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const Broken = (): never => {
      throw new Error('boom');
    };
    render(
      <ErrorBoundary>
        <Broken />
      </ErrorBoundary>,
    );
    expect(screen.getByRole('alert')).toHaveTextContent('Reload to start again');
    vi.restoreAllMocks();
  });
});
