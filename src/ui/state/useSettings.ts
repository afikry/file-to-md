import { useCallback, useState } from 'react';
import {
  DEFAULT_SETTINGS,
  SETTINGS_STORAGE_KEY,
  type PictureMode,
  type Settings,
} from '../../core/types';

const isMode = (value: unknown): value is PictureMode =>
  value === 'files' || value === 'embed' || value === 'none';

export function parseSettings(raw: string | null): Settings {
  let data: unknown;
  try {
    data = JSON.parse(raw ?? 'null');
  } catch {
    data = null;
  }
  const stored: Record<string, unknown> =
    typeof data === 'object' && data !== null ? { ...data } : {};
  const flag = (key: 'compress' | 'vector' | 'markers') => {
    const value = stored[key];
    return typeof value === 'boolean' ? value : DEFAULT_SETTINGS[key];
  };
  return {
    pics: isMode(stored.pics) ? stored.pics : DEFAULT_SETTINGS.pics,
    compress: flag('compress'),
    vector: flag('vector'),
    markers: flag('markers'),
  };
}

/** Storage can be blocked entirely, so every access is guarded. */
export function readStorage(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

export function writeStorage(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch (error) {
    console.warn('Settings were not saved', error);
  }
}

export function useSettings(): [Settings, (change: Partial<Settings>) => void] {
  const [settings, setSettings] = useState(() =>
    parseSettings(readStorage(SETTINGS_STORAGE_KEY)),
  );
  const change = useCallback((patch: Partial<Settings>) => {
    setSettings((current) => {
      const next = { ...current, ...patch };
      writeStorage(SETTINGS_STORAGE_KEY, JSON.stringify(next));
      return next;
    });
  }, []);
  return [settings, change];
}
