import { useEffect, useState } from 'react';
import type { Asset } from '../../core/types';

const EMPTY: ReadonlyMap<string, string> = new Map();

/** Object URLs for the shown pictures, revoked when they change or unmount. */
export function useAssetUrls(assets: readonly Asset[]): ReadonlyMap<string, string> {
  const [state, setState] = useState({ assets, urls: EMPTY });
  useEffect(() => {
    const urls = new Map(assets.map((a) => [a.name, URL.createObjectURL(a.blob)]));
    // Creating a URL is an external side effect that must pair with its cleanup.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setState({ assets, urls });
    return () => urls.forEach((url) => URL.revokeObjectURL(url));
  }, [assets]);
  return state.assets === assets ? state.urls : EMPTY;
}
