import { Component, type ErrorInfo, type ReactNode } from 'react';
import { SETTINGS_STORAGE_KEY } from '../../core/types';

function resetSettings() {
  try {
    localStorage.removeItem(SETTINGS_STORAGE_KEY);
  } catch (error) {
    console.warn('Could not reset settings', error);
  }
  location.reload();
}

export class ErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  override state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  override componentDidCatch(error: unknown, info: ErrorInfo) {
    console.error(error, info.componentStack);
  }

  override render() {
    if (!this.state.failed) return this.props.children;
    return (
      <main className="crash" role="alert">
        <h1>Something went wrong</h1>
        <p>
          Your files have not left this device. Reload to start again, then add your files. If it
          happens again, reset the settings.
        </p>
        <button type="button" className="btn primary" onClick={() => location.reload()}>
          Reload
        </button>
        <button type="button" className="btn" onClick={resetSettings}>
          Reset settings and reload
        </button>
      </main>
    );
  }
}
