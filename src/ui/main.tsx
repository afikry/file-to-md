import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { ErrorBoundary } from './components/ErrorBoundary';
import { deleteLegacyCache } from './lib/legacyCache';
import { applyTheme, storedTheme } from './state/useTheme';
import './styles.css';

applyTheme(storedTheme());
deleteLegacyCache();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </StrictMode>,
);
