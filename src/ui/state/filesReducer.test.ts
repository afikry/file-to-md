import { describe, expect, it, vi } from 'vitest';
import { ConversionError } from '../../core/types';
import { coreMock, result, textFile } from '../test/coreMock';
import { filesReducer, initialState, isEdited, type FilesState } from './filesReducer';

vi.mock('../lib/core', async () => (await import('../test/coreMock')).coreMock);
void coreMock;

const add = (state: FilesState, names: string[], isSample = false) =>
  filesReducer(state, {
    type: 'add',
    isSample,
    items: names.map((name) => ({ id: name, file: textFile(name) })),
  });
const status = (s: FilesState) => s.files.map((f) => f.status);

describe('filesReducer', () => {
  it('queues files with unique base names and selects the first', () => {
    const s = add(initialState, ['a.txt', 'a.pdf']);
    expect(status(s)).toEqual(['queued', 'queued']);
    expect(s.files.map((f) => f.base)).toEqual(['a', 'a-2']);
    expect(s.selectedId).toBe('a.txt');
  });

  it('drops the sample when the first real file is added', () => {
    const s = add(add(initialState, ['sample.html'], true), ['b.txt']);
    expect(s.files.map((f) => f.name)).toEqual(['b.txt']);
    expect(s.selectedId).toBe('b.txt');
  });

  it('keeps the selection when more files arrive', () => {
    expect(add(add(initialState, ['a']), ['b']).selectedId).toBe('a');
  });

  it('runs queued -> working -> done and keeps editable text', () => {
    let s = add(initialState, ['a']);
    s = filesReducer(s, { type: 'start', id: 'a' });
    s = filesReducer(s, { type: 'done', id: 'a', result: result('# A') });
    expect(s.files[0]).toMatchObject({ status: 'done', markdown: '# A' });
    expect(isEdited(s.files[0]!)).toBe(false);
    s = filesReducer(s, { type: 'edit', id: 'a', markdown: 'changed' });
    expect(isEdited(s.files[0]!)).toBe(true);
  });

  it('turns an aborted failure into stopped and keeps notes on error', () => {
    let s = filesReducer(add(initialState, ['a', 'b']), { type: 'start', id: 'a' });
    s = filesReducer(s, { type: 'note', id: 'a', note: 'careful' });
    s = filesReducer(s, { type: 'fail', id: 'a', error: new ConversionError('damaged', 'Bad') });
    s = filesReducer(s, { type: 'start', id: 'b' });
    s = filesReducer(s, { type: 'fail', id: 'b', error: new ConversionError('aborted', 'x') });
    expect(status(s)).toEqual(['error', 'stopped']);
    expect(s.files[0]!.notes).toEqual(['careful']);
  });

  it('stop marks queued files stopped and the working one as stopping', () => {
    let s = filesReducer(add(initialState, ['a', 'b']), { type: 'start', id: 'a' });
    s = filesReducer(s, { type: 'stop' });
    expect(status(s)).toEqual(['working', 'stopped']);
    expect(s.files[0]).toMatchObject({ progress: { label: 'Stopping' } });
  });

  it('never removes a working file, and moves selection on remove', () => {
    let s = filesReducer(add(initialState, ['a', 'b']), { type: 'start', id: 'a' });
    expect(filesReducer(s, { type: 'remove', id: 'a' }).files).toHaveLength(2);
    s = filesReducer(add(initialState, ['a', 'b']), { type: 'remove', id: 'a' });
    expect(s.selectedId).toBe('b');
    expect(filesReducer(s, { type: 'clear' })).toEqual(initialState);
  });

  it('requeues finished files and clears their notes', () => {
    let s = filesReducer(add(initialState, ['a']), { type: 'start', id: 'a' });
    s = filesReducer(s, { type: 'note', id: 'a', note: 'n' });
    s = filesReducer(s, { type: 'done', id: 'a', result: result() });
    s = filesReducer(s, { type: 'requeue', id: 'a' });
    expect(s.files[0]).toMatchObject({ status: 'queued', notes: [] });
  });

  it('warns about very large files', () => {
    const file = textFile('big');
    Object.defineProperty(file, 'size', { value: 301 * 1048576 });
    const s = filesReducer(initialState, { type: 'add', items: [{ id: '1', file }] });
    expect(s.files[0]!.notes[0]).toMatch(/very large/i);
  });
});
