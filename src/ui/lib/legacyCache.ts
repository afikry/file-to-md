/** The old single-file app cached itself under this name. */
export function deleteLegacyCache(): void {
  if (!('caches' in globalThis)) return;
  caches.delete('f2md-v3').catch((error: unknown) => {
    console.warn('Could not delete the old cache', error);
  });
}
