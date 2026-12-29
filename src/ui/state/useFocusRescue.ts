import { useEffect } from 'react';

const FALLBACKS = ['.queue-select[aria-current="true"]', '[data-choose]', '#main'];

/**
 * Browsers drop focus to <body> when the focused control is removed. Adding the
 * first file, Stop, Remove, Later and the like all do that, so send focus to the
 * selected file, else the add button, else the main region.
 */
export function useFocusRescue(): void {
  useEffect(() => {
    let last: Element | null = document.activeElement;
    const listeners = new AbortController();
    const options = { capture: true, signal: listeners.signal };
    document.addEventListener('focusin', (event) => (last = event.target as Element), options);
    // A click elsewhere is the user leaving on purpose.
    document.addEventListener(
      'pointerdown',
      (event) => {
        if (!last?.contains(event.target as Node)) last = null;
      },
      options,
    );
    const observer = new MutationObserver(() => {
      if (!last || last === document.body || last.isConnected) return;
      last = null;
      if (document.activeElement !== document.body) return;
      for (const selector of FALLBACKS) {
        const target = document.querySelector<HTMLElement>(selector);
        if (target) return target.focus();
      }
    });
    observer.observe(document.body, { childList: true, subtree: true });
    return () => {
      listeners.abort();
      observer.disconnect();
    };
  }, []);
}
