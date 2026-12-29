import { cleanup } from '@testing-library/react';
import { afterEach as cleanupAfter } from 'vitest';
import { fireEvent, renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { useFileIntake } from './useFileIntake';

cleanupAfter(cleanup);

const file = new File(['a'], 'a.txt');
const files = { types: ['Files'], files: [file] };
const text = { types: ['text/plain'], files: [] };

const drag = (type: 'dragEnter' | 'dragOver' | 'drop' | 'dragLeave', data: object) =>
  fireEvent[type](document.body, { dataTransfer: data });

describe('useFileIntake', () => {
  it('ignores drags that carry no files', () => {
    const add = vi.fn();
    const { result } = renderHook(() => useFileIntake(add));
    drag('dragEnter', text);
    // fireEvent returns true when the default was not prevented.
    expect(drag('dragOver', text)).toBe(true);
    expect(drag('drop', text)).toBe(true);
    expect(result.current).toBe(false);
    expect(add).not.toHaveBeenCalled();
  });

  it('accepts file drops anywhere and tracks the drag', () => {
    const add = vi.fn();
    const { result, rerender } = renderHook(() => useFileIntake(add));
    drag('dragEnter', files);
    drag('dragEnter', files);
    drag('dragLeave', files);
    rerender();
    expect(result.current).toBe(true);
    expect(drag('dragOver', files)).toBe(false);
    expect(drag('drop', files)).toBe(false);
    rerender();
    expect(result.current).toBe(false);
    expect(add).toHaveBeenCalledWith([file]);
  });

  it('adds pasted files and names pasted screenshots', () => {
    const add = vi.fn();
    renderHook(() => useFileIntake(add));
    const image = new File(['x'], 'image.png', { type: 'image/png' });
    fireEvent.paste(document.body, { clipboardData: { files: [image] } });
    expect(add.mock.calls[0]![0][0].name).toMatch(/^pasted-\d+-1\.png$/);
  });

  it('leaves paste inside a text field alone', () => {
    const add = vi.fn();
    renderHook(() => useFileIntake(add));
    const area = document.body.appendChild(document.createElement('textarea'));
    fireEvent.paste(area, { clipboardData: { files: [file] } });
    area.remove();
    expect(add).not.toHaveBeenCalled();
  });
});
