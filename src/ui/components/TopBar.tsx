import { isTheme, type Theme } from '../state/useTheme';

interface Props {
  theme: Theme;
  onTheme: (theme: Theme) => void;
}

export function TopBar({ theme, onTheme }: Props) {
  return (
    <header className="topbar">
      <svg viewBox="0 0 24 24" className="logo" aria-hidden="true">
        <rect width="24" height="24" rx="5" />
        <path d="M4.5 16.5v-9l3.5 4.5 3.5-4.5v9M17.5 7.5v8m-2.8-2.8 2.8 2.8 2.8-2.8" />
      </svg>
      <h1>File to Markdown</h1>
      <p className="pill">Files stay in your browser</p>
      <label className="theme">
        <span>Theme</span>
        <select
          value={theme}
          onChange={(event) => {
            if (isTheme(event.target.value)) onTheme(event.target.value);
          }}
        >
          <option value="system">System</option>
          <option value="light">Light</option>
          <option value="dark">Dark</option>
        </select>
      </label>
    </header>
  );
}
