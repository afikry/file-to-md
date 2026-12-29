import { cleanup } from '@testing-library/react';
import { afterEach as cleanupAfter } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS, SETTINGS_STORAGE_KEY } from '../../core/types';
import { parseSettings, useSettings } from './useSettings';

cleanupAfter(cleanup);

beforeEach(() => localStorage.clear());

describe('settings', () => {
  it('falls back to defaults for missing or broken data', () => {
    for (const raw of [null, '', '{', '[]', 'null', '5']) {
      expect(parseSettings(raw)).toEqual(DEFAULT_SETTINGS);
    }
  });

  it('validates each field and ignores unknown ones', () => {
    expect(
      parseSettings('{"pics":"wat","compress":false,"vector":"no","markers":true,"ocr":true}'),
    ).toEqual({ pics: 'files', compress: false, vector: true, markers: true });
  });

  it('loads and saves under the legacy key', () => {
    localStorage.setItem(SETTINGS_STORAGE_KEY, '{"pics":"none"}');
    const { result } = renderHook(() => useSettings());
    expect(result.current[0].pics).toBe('none');
    act(() => result.current[1]({ markers: true }));
    expect(JSON.parse(localStorage.getItem(SETTINGS_STORAGE_KEY)!)).toMatchObject({
      pics: 'none',
      markers: true,
    });
  });
});
