/** The only door to the heavy libraries: each is loaded once, on first use. */
import { ConversionError } from './types';

function lazy<T>(label: string, load: () => Promise<T>): () => Promise<T> {
  let pending: Promise<T> | undefined;
  return () => {
    pending ??= load().catch((cause: unknown) => {
      pending = undefined;
      throw new ConversionError(
        'library-load',
        `Could not load the ${label} library. Check your connection and try again.`,
        { cause },
      );
    });
    return pending;
  };
}

export const loadPdf = lazy('PDF', async () => {
  const [pdf, worker] = await Promise.all([
    import('pdfjs-dist/legacy/build/pdf.mjs'),
    import('pdfjs-dist/legacy/build/pdf.worker.min.mjs?url'),
  ]);
  pdf.GlobalWorkerOptions.workerSrc = worker.default;
  return pdf;
});

export const loadMammoth = lazy('Word', async () => (await import('mammoth')).default);

export const loadTurndown = lazy('Markdown', async () => {
  const [service, plugin] = await Promise.all([import('turndown'), import('turndown-plugin-gfm')]);
  return { TurndownService: service.default, gfm: plugin };
});

export const loadXlsx = lazy('spreadsheet', () => import('@e965/xlsx'));

export const loadJszip = lazy('ZIP', async () => (await import('jszip')).default);

export const loadMarked = lazy('preview', async () => (await import('marked')).marked);

export const loadPurify = lazy('sanitiser', async () => (await import('dompurify')).default);
