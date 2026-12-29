import { useRef, useState } from 'react';
import { useRegisterSW } from '../lib/pwa';

export function UpdateBanner() {
  // Accepting an update in one tab takes over every tab. Only the tab that asked
  // may reload by itself; reloading the others would throw away their results.
  const chosen = useRef(false);
  const [elsewhere, setElsewhere] = useState(false);
  const {
    needRefresh: [needRefresh, setNeedRefresh],
    offlineReady: [offlineReady, setOfflineReady],
    updateServiceWorker,
  } = useRegisterSW({
    onNeedReload: () => (chosen.current ? window.location.reload() : setElsewhere(true)),
  });
  const reload = () => {
    if (elsewhere) return window.location.reload();
    chosen.current = true;
    void updateServiceWorker(true);
  };
  const later = () => {
    setElsewhere(false);
    setNeedRefresh(false);
    setOfflineReady(false);
  };

  return (
    <div role="status" className="banner-slot">
      {needRefresh || elsewhere ? (
        <div className="banner">
          <p>
            {elsewhere ? 'The app was updated in another tab.' : 'A new version is ready.'} Reloading
            clears the files in the list.
          </p>
          <button type="button" className="btn primary" onClick={reload}>
            Reload
          </button>
          <button type="button" className="btn" onClick={later}>
            Later
          </button>
        </div>
      ) : (
        offlineReady && (
          <div className="banner">
            <p>Ready to work offline.</p>
            <button type="button" className="btn" onClick={later}>
              Dismiss
            </button>
          </div>
        )
      )}
    </div>
  );
}
