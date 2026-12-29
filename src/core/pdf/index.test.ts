import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createContext } from '../context';
import { convertPdf } from './index';

const destroy = vi.fn(async () => {});
let load: () => Promise<unknown>;

vi.mock('../libs', () => ({
  loadPdf: async () => ({
    OPS: {},
    getDocument: () => ({ promise: load(), destroy }),
  }),
}));

function run(abort = new AbortController()) {
  const { ctx } = createContext({
    options: { compress: true, vector: true, markers: false },
    signal: abort.signal,
    base: 'x',
    dispatch: async () => ({ markdown: '', verbatim: false }),
  });
  return convertPdf({ name: 'a.pdf', ext: 'pdf', buffer: new ArrayBuffer(1) }, ctx);
}

describe('convertPdf cleanup and errors', () => {
  beforeEach(() => destroy.mockClear());

  it('reports a password-protected file and destroys the task', async () => {
    load = () => Promise.reject(Object.assign(new Error('No password given'), { name: 'PasswordException' }));
    await expect(run()).rejects.toMatchObject({ code: 'password' });
    expect(destroy).toHaveBeenCalled();
  });

  it('destroys the document when a page fails', async () => {
    load = async () => ({ numPages: 1, getPage: () => Promise.reject(new Error('broken page')) });
    await expect(run()).rejects.toThrow('broken page');
    expect(destroy).toHaveBeenCalled();
  });

  it('destroys at once when stopped and rejects as aborted', async () => {
    const abort = new AbortController();
    load = async () => ({
      numPages: 1,
      getPage: async () => {
        abort.abort();
        expect(destroy).toHaveBeenCalled();
        throw new Error('destroyed');
      },
    });
    await expect(run(abort)).rejects.toMatchObject({ name: 'AbortError' });
  });
});
