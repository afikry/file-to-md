/** Reads named streams from an OLE2 compound file, the container of .doc and .ppt. */

const END = 0xfffffffa;
/** Legacy documents are small; this bounds work on a hostile sector table. */
const MAX_STREAM = 256 * 1024 * 1024;

export type ReadStream = (name: string) => Uint8Array | null;

export function openOle(data: Uint8Array): ReadStream | null {
  if (data.length < 512 || data[0] !== 0xd0 || data[1] !== 0xcf) return null;
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const u32 = (at: number) => (at + 4 <= data.length ? view.getUint32(at, true) : 0xffffffff);
  const shift = view.getUint16(30, true);
  if (shift !== 9 && shift !== 12) return null;
  const size = 1 << shift;
  const offset = (sector: number) => (sector + 1) * size;

  const fatSectors: number[] = [];
  for (let i = 0; i < 109; i++) fatSectors.push(u32(76 + i * 4));
  let difat = u32(68);
  for (let n = 0; difat < END && n < data.length / size; n++) {
    for (let i = 0; i < size / 4 - 1; i++) fatSectors.push(u32(offset(difat) + i * 4));
    difat = u32(offset(difat) + size - 4);
  }
  const fat: number[] = [];
  for (const sector of fatSectors.slice(0, u32(44))) {
    for (let i = 0; i < size / 4; i++) fat.push(u32(offset(sector) + i * 4));
  }

  const chain = (start: number, table: number[], unit: number, slice: (s: number) => Uint8Array) => {
    const parts: Uint8Array[] = [];
    const seen = new Set<number>();
    let total = 0;
    for (let s = start; s < END && !seen.has(s) && total < MAX_STREAM; s = table[s] ?? END) {
      seen.add(s);
      parts.push(slice(s));
      total += unit;
    }
    const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
    let at = 0;
    for (const part of parts) {
      out.set(part, at);
      at += part.length;
    }
    return out;
  };
  const sectors = (start: number) =>
    chain(start, fat, size, (s) => data.subarray(offset(s), offset(s) + size));

  const directory = sectors(u32(48));
  const dir = new DataView(directory.buffer);
  const entries = new Map<string, { start: number; length: number }>();
  let root = { start: END, length: 0 };
  for (let at = 0; at + 128 <= directory.length; at += 128) {
    const nameLength = Math.min(64, dir.getUint16(at + 64, true));
    if (nameLength < 2) continue;
    const name = new TextDecoder('utf-16le').decode(directory.subarray(at, at + nameLength - 2));
    const entry = { start: dir.getUint32(at + 116, true), length: dir.getUint32(at + 120, true) };
    if (directory[at + 66] === 5) root = entry;
    else if (!entries.has(name)) entries.set(name, entry);
  }

  const miniData = sectors(root.start);
  const miniTableBytes = sectors(u32(60));
  const miniTable = Array.from({ length: miniTableBytes.length / 4 }, (_, i) =>
    new DataView(miniTableBytes.buffer).getUint32(i * 4, true),
  );
  return (name) => {
    const entry = entries.get(name);
    if (!entry) return null;
    const bytes =
      entry.length < u32(56)
        ? chain(entry.start, miniTable, 64, (s) => miniData.subarray(s * 64, s * 64 + 64))
        : sectors(entry.start);
    return bytes.subarray(0, entry.length);
  };
}
