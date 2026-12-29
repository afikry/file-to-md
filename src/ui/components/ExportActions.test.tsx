import { cleanup } from '@testing-library/react';
import { afterEach as cleanupAfter } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { coreMock, result, textFile } from '../test/coreMock';
import type { DoneFile } from '../../core/types';
import * as download from '../lib/download';
import { ExportActions } from './ExportActions';

cleanupAfter(cleanup);

vi.mock('../lib/core', async () => (await import('../test/coreMock')).coreMock);
vi.mock('../lib/download', () => ({ downloadBlob: vi.fn(), copyText: vi.fn(async () => true) }));

const file: DoneFile = {
  id: '1',
  name: 'Report.docx',
  size: 10,
  base: 'report',
  file: textFile('Report.docx'),
  isSample: false,
  notes: [],
  status: 'done',
  result: result('orig'),
  markdown: 'edited',
};
const toast = vi.fn();
const click = async (name: RegExp) => userEvent.click(screen.getByRole('button', { name }));

beforeEach(() => vi.clearAllMocks());

describe('ExportActions', () => {
  it('copies the edited text using the picture setting', async () => {
    render(<ExportActions file={file} mode="none" onToast={toast} />);
    await click(/copy/i);
    expect(coreMock.exportMarkdown).toHaveBeenCalledWith('edited', [], 'none');
    expect(download.copyText).toHaveBeenCalledWith('edited');
    await waitFor(() => expect(toast).toHaveBeenCalledWith('Markdown copied.'));
  });

  it('says so when copying is blocked', async () => {
    vi.mocked(download.copyText).mockResolvedValueOnce(false);
    render(<ExportActions file={file} mode="files" onToast={toast} />);
    await click(/copy/i);
    await waitFor(() => expect(toast).toHaveBeenCalledWith(expect.stringMatching(/blocked/i)));
  });

  it('downloads .md and .zip with names from the base', async () => {
    render(<ExportActions file={file} mode="files" onToast={toast} />);
    await click(/\.md/);
    await click(/\.zip/);
    await waitFor(() => expect(download.downloadBlob).toHaveBeenCalledTimes(2));
    expect(vi.mocked(download.downloadBlob).mock.calls.map((c) => c[0])).toEqual([
      'report.md',
      'report-markdown.zip',
    ]);
  });

  it('reports a failed export', async () => {
    coreMock.buildZip.mockRejectedValueOnce(new Error('no'));
    render(<ExportActions file={file} mode="files" onToast={toast} />);
    await click(/\.zip/);
    await waitFor(() => expect(toast).toHaveBeenCalledWith(expect.stringMatching(/could not/i)));
  });
});
