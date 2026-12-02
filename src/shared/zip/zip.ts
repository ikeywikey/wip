// Store-only ZIP (no compression) with ZIP64, built from Blobs.
// Writing never copies file data: the archive is a Blob of small headers plus the
// original Blobs. Reading returns Blob slices of the archive. CRC-32 is computed
// separately, in chunks (crc32Blob), so callers control memory and progress.

const SIG_LOCAL = 0x04034b50;
const SIG_CENTRAL = 0x02014b50;
const SIG_EOCD = 0x06054b50;
const SIG_ZIP64_EOCD = 0x06064b50;
const SIG_ZIP64_LOCATOR = 0x07064b50;
const MAX32 = 0xffffffff;
const MAX16 = 0xffff;

// ---------- CRC-32 ----------
const TABLE = (() => {
  const t = new Uint32Array(256 * 8);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  for (let n = 0; n < 256; n++) {
    let c = t[n];
    for (let k = 1; k < 8; k++) {
      c = t[c & 0xff] ^ (c >>> 8);
      t[k * 256 + n] = c >>> 0;
    }
  }
  return t;
})();

/** Update a running CRC (start with 0). Slice-by-8. */
export function crc32Update(crc: number, data: Uint8Array): number {
  let c = ~crc >>> 0;
  const T = TABLE;
  let i = 0;
  const n = data.length;
  const end8 = n - (n % 8);
  for (; i < end8; i += 8) {
    const a = (c ^ (data[i] | (data[i + 1] << 8) | (data[i + 2] << 16) | (data[i + 3] << 24))) >>> 0;
    const b = data[i + 4] | (data[i + 5] << 8) | (data[i + 6] << 16) | (data[i + 7] << 24);
    c =
      T[7 * 256 + (a & 0xff)] ^ T[6 * 256 + ((a >>> 8) & 0xff)] ^ T[5 * 256 + ((a >>> 16) & 0xff)] ^ T[4 * 256 + (a >>> 24)] ^
      T[3 * 256 + (b & 0xff)] ^ T[2 * 256 + ((b >>> 8) & 0xff)] ^ T[256 + ((b >>> 16) & 0xff)] ^ T[(b >>> 24) & 0xff];
  }
  for (; i < n; i++) c = T[(c ^ data[i]) & 0xff] ^ (c >>> 8);
  return ~c >>> 0;
}

/** CRC-32 of a Blob, read in chunks. */
export async function crc32Blob(blob: Blob, onBytes?: (n: number) => void, chunk = 1 << 20, signal?: AbortSignal): Promise<number> {
  let crc = 0;
  for (let at = 0; at < blob.size; at += chunk) {
    if (signal?.aborted) throw new DOMException('Canceled', 'AbortError');
    const buf = new Uint8Array(await blob.slice(at, at + chunk).arrayBuffer());
    crc = crc32Update(crc, buf);
    onBytes?.(buf.length);
  }
  return crc;
}

// ---------- writing ----------
export interface ZipInput {
  name: string;
  blob: Blob;
  crc32: number;
  modified?: Date;
}

function dosDateTime(d: Date): { time: number; date: number } {
  const year = Math.max(1980, d.getFullYear());
  return {
    time: (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1),
    date: ((year - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate(),
  };
}

const enc = new TextEncoder();

export function buildZip(entries: ZipInput[], opts: { forceZip64?: boolean } = {}): Blob {
  const parts: BlobPart[] = [];
  const central: Uint8Array[] = [];
  let offset = 0;
  for (const e of entries) {
    const name = enc.encode(e.name);
    const size = e.blob.size;
    const big = opts.forceZip64 || size >= MAX32 || offset >= MAX32;
    const { time, date } = dosDateTime(e.modified ?? new Date());
    // local header
    const localExtra = big ? 20 : 0;
    const lh = new DataView(new ArrayBuffer(30 + name.length + localExtra));
    lh.setUint32(0, SIG_LOCAL, true);
    lh.setUint16(4, big ? 45 : 20, true);
    lh.setUint16(6, 0x0800, true); // UTF-8 names
    lh.setUint16(8, 0, true); // stored
    lh.setUint16(10, time, true);
    lh.setUint16(12, date, true);
    lh.setUint32(14, e.crc32, true);
    lh.setUint32(18, big ? MAX32 : size, true);
    lh.setUint32(22, big ? MAX32 : size, true);
    lh.setUint16(26, name.length, true);
    lh.setUint16(28, localExtra, true);
    new Uint8Array(lh.buffer).set(name, 30);
    if (big) {
      const x = 30 + name.length;
      lh.setUint16(x, 0x0001, true);
      lh.setUint16(x + 2, 16, true);
      lh.setBigUint64(x + 4, BigInt(size), true);
      lh.setBigUint64(x + 12, BigInt(size), true);
    }
    parts.push(lh.buffer, e.blob);
    // central header
    const cExtra = big ? 28 : 0;
    const ch = new DataView(new ArrayBuffer(46 + name.length + cExtra));
    ch.setUint32(0, SIG_CENTRAL, true);
    ch.setUint16(4, 45, true);
    ch.setUint16(6, big ? 45 : 20, true);
    ch.setUint16(8, 0x0800, true);
    ch.setUint16(10, 0, true);
    ch.setUint16(12, time, true);
    ch.setUint16(14, date, true);
    ch.setUint32(16, e.crc32, true);
    ch.setUint32(20, big ? MAX32 : size, true);
    ch.setUint32(24, big ? MAX32 : size, true);
    ch.setUint16(28, name.length, true);
    ch.setUint16(30, cExtra, true);
    ch.setUint32(42, big ? MAX32 : offset, true);
    new Uint8Array(ch.buffer).set(name, 46);
    if (big) {
      const x = 46 + name.length;
      ch.setUint16(x, 0x0001, true);
      ch.setUint16(x + 2, 24, true);
      ch.setBigUint64(x + 4, BigInt(size), true);
      ch.setBigUint64(x + 12, BigInt(size), true);
      ch.setBigUint64(x + 20, BigInt(offset), true);
    }
    central.push(new Uint8Array(ch.buffer));
    offset += lh.byteLength + size;
  }
  const cdOffset = offset;
  const cdSize = central.reduce((n, c) => n + c.length, 0);
  parts.push(...central.map((c) => c.buffer as ArrayBuffer));
  const needs64 = opts.forceZip64 || entries.length >= MAX16 || cdOffset >= MAX32 || cdSize >= MAX32;
  if (needs64) {
    const z = new DataView(new ArrayBuffer(56 + 20));
    z.setUint32(0, SIG_ZIP64_EOCD, true);
    z.setBigUint64(4, 44n, true);
    z.setUint16(12, 45, true);
    z.setUint16(14, 45, true);
    z.setBigUint64(24, BigInt(entries.length), true);
    z.setBigUint64(32, BigInt(entries.length), true);
    z.setBigUint64(40, BigInt(cdSize), true);
    z.setBigUint64(48, BigInt(cdOffset), true);
    z.setUint32(56, SIG_ZIP64_LOCATOR, true);
    z.setBigUint64(64, BigInt(cdOffset + cdSize), true);
    z.setUint32(72, 1, true);
    parts.push(z.buffer);
  }
  const eocd = new DataView(new ArrayBuffer(22));
  eocd.setUint32(0, SIG_EOCD, true);
  eocd.setUint16(8, needs64 ? MAX16 : entries.length, true);
  eocd.setUint16(10, needs64 ? MAX16 : entries.length, true);
  eocd.setUint32(12, needs64 ? MAX32 : cdSize, true);
  eocd.setUint32(16, needs64 ? MAX32 : cdOffset, true);
  parts.push(eocd.buffer);
  return new Blob(parts, { type: 'application/zip' });
}

// ---------- reading ----------
export interface ZipEntry {
  name: string;
  crc32: number;
  size: number;
  method: number;
  localOffset: number;
}

export class ZipError extends Error {}

const dec = new TextDecoder();

export async function readZipDirectory(zip: Blob): Promise<ZipEntry[]> {
  const tailLen = Math.min(zip.size, 22 + 0xffff + 20);
  const tailStart = zip.size - tailLen;
  const tail = new DataView(await zip.slice(tailStart).arrayBuffer());
  let e = -1;
  for (let i = tail.byteLength - 22; i >= 0; i--) {
    if (tail.getUint32(i, true) === SIG_EOCD) { e = i; break; }
  }
  if (e < 0) throw new ZipError('Not a ZIP file (no end record)');
  let count = tail.getUint16(e + 10, true);
  let cdSize = tail.getUint32(e + 12, true);
  let cdOffset = tail.getUint32(e + 16, true);
  if (e >= 20 && tail.getUint32(e - 20, true) === SIG_ZIP64_LOCATOR) {
    const z64At = Number(tail.getBigUint64(e - 20 + 8, true));
    const z = new DataView(await zip.slice(z64At, z64At + 56).arrayBuffer());
    if (z.getUint32(0, true) !== SIG_ZIP64_EOCD) throw new ZipError('Broken ZIP64 record');
    count = Number(z.getBigUint64(32, true));
    cdSize = Number(z.getBigUint64(40, true));
    cdOffset = Number(z.getBigUint64(48, true));
  }
  const cd = new DataView(await zip.slice(cdOffset, cdOffset + cdSize).arrayBuffer());
  const u8 = new Uint8Array(cd.buffer);
  const entries: ZipEntry[] = [];
  let p = 0;
  for (let k = 0; k < count; k++) {
    if (cd.getUint32(p, true) !== SIG_CENTRAL) throw new ZipError('Broken central directory');
    const method = cd.getUint16(p + 10, true);
    const crc = cd.getUint32(p + 16, true);
    let size = cd.getUint32(p + 24, true);
    const nameLen = cd.getUint16(p + 28, true);
    const extraLen = cd.getUint16(p + 30, true);
    const commentLen = cd.getUint16(p + 32, true);
    let localOffset = cd.getUint32(p + 42, true);
    const name = dec.decode(u8.subarray(p + 46, p + 46 + nameLen));
    // ZIP64 extra: fields present only for values set to 0xFFFFFFFF, in fixed order
    let x = p + 46 + nameLen;
    const xEnd = x + extraLen;
    const compressed32 = cd.getUint32(p + 20, true);
    while (x + 4 <= xEnd) {
      const id = cd.getUint16(x, true);
      const len = cd.getUint16(x + 2, true);
      if (id === 0x0001) {
        let q = x + 4;
        if (size === MAX32) { size = Number(cd.getBigUint64(q, true)); q += 8; }
        if (compressed32 === MAX32) q += 8;
        if (localOffset === MAX32) { localOffset = Number(cd.getBigUint64(q, true)); q += 8; }
      }
      x += 4 + len;
    }
    entries.push({ name, crc32: crc, size, method, localOffset });
    p += 46 + nameLen + extraLen + commentLen;
  }
  return entries;
}

/** The stored bytes of an entry, as a slice of the archive (nothing is read). */
export async function entryBlob(zip: Blob, entry: ZipEntry, type = ''): Promise<Blob> {
  if (entry.method !== 0) throw new ZipError(`"${entry.name}" is compressed; only stored entries are supported`);
  const lh = new DataView(await zip.slice(entry.localOffset, entry.localOffset + 30).arrayBuffer());
  if (lh.getUint32(0, true) !== SIG_LOCAL) throw new ZipError(`Broken local header for "${entry.name}"`);
  const start = entry.localOffset + 30 + lh.getUint16(26, true) + lh.getUint16(28, true);
  if (start + entry.size > zip.size) throw new ZipError(`"${entry.name}" is cut off`);
  return zip.slice(start, start + entry.size, type);
}
