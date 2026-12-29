import { describe, expect, it } from 'vitest';
import { b64bytes, cleanAlt, dataBlob, decodeText, formatBytes, safeDecodeUri, slug, tdec } from './text';
import { uniqueBaseName, createAssetStore } from './context';
import { extOf } from './detect';
import { isViewable } from './formats';

const bytes = (...n: number[]) => new Uint8Array(n);

describe('text helpers', () => {
  it('decodes by byte order mark, UTF-8, then windows-1252', () => {
    expect(decodeText(bytes(0xff, 0xfe, 65, 0))).toBe('A');
    expect(decodeText(bytes(0xfe, 0xff, 0, 65))).toBe('A');
    expect(decodeText(bytes(0xef, 0xbb, 0xbf, 65))).toBe('A');
    expect(decodeText(bytes(0xe9))).toBe('é');
    expect(tdec(bytes(65), 'no-such-charset')).toBe('A');
  });
  it('survives malformed base64, data URIs and percent escapes', () => {
    expect([...b64bytes('QU J D!')]).toEqual([65, 66, 67]);
    expect(dataBlob('data:image/png;base64,QUJD')?.size).toBe(3);
    expect(dataBlob('data:,a%20b')?.size).toBe(3);
    expect(dataBlob('data:,%E0%A4')).toBeNull();
    expect(dataBlob('nonsense')).toBeNull();
    expect(safeDecodeUri('100% sure%20thing %E0%A4')).toBe('100% sure thing %E0%A4');
  });
  it('makes safe names and alt text', () => {
    expect(slug('../Ünïcode Report!!')).toBe('u-ni-code-report');
    expect(slug('林檎')).toBe('file');
    expect(cleanAlt('a [b]\n<c>`d`')).toBe('a b c d');
    expect(uniqueBaseName('dir/A b.pdf', new Set(['a-b', 'a-b-2']))).toBe('a-b-3');
    expect([formatBytes(5), formatBytes(2048), formatBytes(3 * 1024 * 1024)]).toEqual([
      '5 B',
      '2.0 KB',
      '3.0 MB',
    ]);
  });
  it('does not treat object prototype names as extensions', () => {
    expect(extOf('a.constructor')).toBe('constructor');
    expect(extOf('src/Dockerfile')).toBe('dockerfile');
    expect(extOf('noext')).toBe('');
    expect(isViewable('PNG')).toBe(true);
    expect(isViewable('toString')).toBe(false);
  });
  it('sanitises asset extensions', () => {
    const store = createAssetStore('r');
    const a = store.add(new Blob([], { type: 'image/jpeg' }), { alt: '[]' });
    expect([a.name, a.alt]).toEqual(['r-01.jpg', 'Image 1']);
    expect(store.add(new Blob([]), { ext: '../x' }).name).toBe('r-02.bin');
    expect(store.ref(a)).toBe('![Image 1](images/r-01.jpg)');
  });
});
