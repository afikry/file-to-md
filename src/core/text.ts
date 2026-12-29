/** Small text, byte and name helpers. */

/** jsdom and older Safari lack Blob.text and Blob.arrayBuffer. */
export function readBlob(blob: Blob): Promise<ArrayBuffer> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as ArrayBuffer);
    reader.onerror = () => reject(reader.error ?? new Error('The file could not be read'));
    reader.readAsArrayBuffer(blob);
  });
}

export const readBlobText = async (blob: Blob): Promise<string> =>
  new TextDecoder().decode(await readBlob(blob));

export function blobUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error ?? new Error('The file could not be read'));
    reader.readAsDataURL(blob);
  });
}

/** UTF-8 or UTF-16 by byte order mark, else UTF-8, else windows-1252. */
export function decodeText(buffer: ArrayBuffer | Uint8Array): string {
  const u = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
  if (u[0] === 0xff && u[1] === 0xfe) return new TextDecoder('utf-16le').decode(u);
  if (u[0] === 0xfe && u[1] === 0xff) return new TextDecoder('utf-16be').decode(u);
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(u);
  } catch {
    return new TextDecoder('windows-1252').decode(u);
  }
}

/** Decodes with a named character set, falling back to UTF-8 for unknown names. */
export function tdec(bytes: Uint8Array, charset?: string): string {
  try {
    return new TextDecoder(charset || 'utf-8').decode(bytes);
  } catch {
    return new TextDecoder('utf-8').decode(bytes);
  }
}

export function b64bytes(text: string): Uint8Array<ArrayBuffer> {
  const clean = text.replace(/[^A-Za-z0-9+/]/g, '');
  const binary = atob(clean.length % 4 === 1 ? clean.slice(0, -1) : clean);
  return Uint8Array.from(binary, (c) => c.charCodeAt(0));
}

/** A media type without parameters, spaces or capitals. */
export const mimeType = (type: string): string => (type.split(';')[0] ?? '').trim().toLowerCase();

export function dataBlob(url: string): Blob | null {
  const match = /^data:([^,]*?)(;base64)?,(.*)$/is.exec(url);
  if (!match) return null;
  const [, type = '', base64, data = ''] = match;
  try {
    const bytes = base64 ? b64bytes(data) : new TextEncoder().encode(decodeURIComponent(data));
    return new Blob([bytes], { type: mimeType(type) || 'application/octet-stream' });
  } catch {
    return null;
  }
}

/** decodeURIComponent that leaves a malformed "%" as it is instead of throwing. */
export const safeDecodeUri = (text: string): string =>
  text.replace(/(%[\da-f]{2})+/gi, (run) => {
    try {
      return decodeURIComponent(run);
    } catch {
      return run;
    }
  });

export const stem = (name: string): string =>
  (name || 'file').split('/').pop()!.replace(/\.[^.]+$/, '');

export const slug = (name: string): string =>
  name
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+/, '')
    .slice(0, 40)
    .replace(/-+$/, '') || 'file';

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1_048_576) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1_048_576).toFixed(1)} MB`;
}

export const natural = (a: string, b: string): number =>
  a.localeCompare(b, undefined, { numeric: true });

/** Single line without brackets, angle brackets or backticks, safe inside ![...]. */
export const cleanAlt = (alt: string): string =>
  alt
    .replace(/[[\]<>`\\\r\n]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 200);
