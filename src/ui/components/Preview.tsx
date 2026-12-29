import { useEffect, useState } from 'react';
import type { PictureMode, SanitizedHtml } from '../../core/types';
import { renderPreview } from '../lib/core';

interface Props {
  markdown: string;
  /** Null while the picture URLs are still being made. */
  urls: ReadonlyMap<string, string> | null;
  mode: PictureMode;
}

type Rendered = { html: SanitizedHtml } | { failed: true } | null;

export function Preview({ markdown, urls, mode }: Props) {
  const [rendered, setRendered] = useState<Rendered>(null);

  useEffect(() => {
    if (!urls) return;
    let current = true;
    renderPreview(markdown, urls, mode).then(
      (html) => current && setRendered({ html }),
      (error: unknown) => {
        console.error(error);
        if (current) setRendered({ failed: true });
      },
    );
    return () => {
      current = false;
    };
  }, [markdown, urls, mode]);

  if (!rendered) return <p className="md">Preparing preview…</p>;
  if ('failed' in rendered) {
    return (
      <div className="md">
        <p>The preview could not be shown. This is the plain Markdown.</p>
        <pre className="plain">{markdown}</pre>
      </div>
    );
  }
  return <article className="md" dangerouslySetInnerHTML={{ __html: rendered.html }} />;
}
