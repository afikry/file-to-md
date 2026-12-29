import type { Asset } from '../../core/types';
import { formatBytes, isViewable } from '../lib/core';

interface Props {
  assets: readonly Asset[];
  urls: ReadonlyMap<string, string>;
}

export function Gallery({ assets, urls }: Props) {
  if (!assets.length) {
    return <p className="panel-message">No pictures were found in this file.</p>;
  }
  return (
    <div className="gallery">
      {assets.map((asset) => (
        <figure key={asset.name}>
          <div className="thumb">
            {isViewable(asset.ext) ? (
              <img src={urls.get(asset.name)} alt={asset.alt} loading="lazy" />
            ) : (
              <span>.{asset.ext} file, no browser preview</span>
            )}
          </div>
          <figcaption>
            <b>images/{asset.name}</b>
            <span>{formatBytes(asset.blob.size)}</span>
            <span>{asset.alt}</span>
          </figcaption>
        </figure>
      ))}
    </div>
  );
}
