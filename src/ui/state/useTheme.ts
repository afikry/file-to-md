import { useEffect, useState } from 'react';
import { readStorage, writeStorage } from './useSettings';

export type Theme = 'system' | 'light' | 'dark';

const KEY = 'f2md-theme';
export const isTheme = (value: unknown): value is Theme =>
  value === 'system' || value === 'light' || value === 'dark';

export function applyTheme(theme: Theme): void {
  if (theme === 'system') delete document.documentElement.dataset.theme;
  else document.documentElement.dataset.theme = theme;
}

export function storedTheme(): Theme {
  const value = readStorage(KEY);
  return isTheme(value) ? value : 'system';
}

export function useTheme(): [Theme, (theme: Theme) => void] {
  const [theme, setTheme] = useState(storedTheme);
  useEffect(() => {
    applyTheme(theme);
    writeStorage(KEY, theme);
  }, [theme]);
  return [theme, setTheme];
}
