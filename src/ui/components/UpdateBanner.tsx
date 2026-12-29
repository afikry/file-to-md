import { useRegisterSW } from '../lib/pwa';

export function UpdateBanner() {
  const {
    needRefresh: [needRefresh, setNeedRefresh],
    offlineReady: [offlineReady, setOfflineReady],
    updateServiceWorker,
  } = useRegisterSW();
  const later = () => {
    setNeedRefresh(false);
    setOfflineReady(false);
  };

  return (
    <div role="status" className="banner-slot">
      {needRefresh ? (
        <div className="banner">
          <p>A new version is ready. Reloading clears the files in the list.</p>
          <button type="button" className="btn primary" onClick={() => void updateServiceWorker(true)}>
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
