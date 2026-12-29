import { useEffect, useState } from 'react';
import type { Asset } from '../../core/types';

const EMPTY: ReadonlyMap<string, string> = new Map();

interface Made {
  assets: readonly Asset[];
  urls: ReadonlyMap<string, string>;
}

/**
 * Object URLs for the shown pictures, revoked when they change or unmount.
 * Null until the URLs exist, so nothing is rendered twice.
 */
export function useAssetUrls(assets: readonly Asset[]): ReadonlyMap<string, string> | null {
  const [made, setMade] = useState<Made | null>(null);
  useEffect(() => {
    if (!assets.length) return;
    const urls = new Map(assets.map((a) => [a.name, URL.createObjectURL(a.blob)]));
    // Creating a URL is an external side effect that must pair with its cleanup.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setMade({ assets, urls });
    return () => urls.forEach((url) => URL.revokeObjectURL(url));
  }, [assets]);
  if (!assets.length) return EMPTY;
  return made?.assets === assets ? made.urls : null;
}
