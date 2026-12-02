// WAV and AIFF/AIFC reader. Reads headers, then streams PCM as planar Float32 chunks
// using Blob.slice(), so memory stays at about one chunk regardless of file length.

export interface PcmInfo {
  container: 'wav' | 'aiff';
  sampleRate: number;
  channels: number;
  /** Container bits per sample (8/16/24/32/64). */
  bits: number;
  float: boolean;
  bigEndian: boolean;
  /** AIFF 8-bit is signed; WAV 8-bit is unsigned. */
  signed8: boolean;
  dataOffset: number;
  dataBytes: number;
  blockAlign: number;
  frames: number;
  durationSec: number;
  /** e.g. "pcm_s24le", "pcm_f32le", "pcm_s24be" */
  codec: string;
  chunks: string[];
}

export class PcmFormatError extends Error {}

const ascii = (dv: DataView, at: number, len: number): string => {
  let s = '';
  for (let i = 0; i < len; i++) s += String.fromCharCode(dv.getUint8(at + i));
  return s;
};

async function view(blob: Blob, start: number, len: number): Promise<DataView> {
  const buf = await blob.slice(start, start + len).arrayBuffer();
  return new DataView(buf);
}

/** IEEE 754 80-bit extended (AIFF sample rate). */
function readExtended(dv: DataView, at: number): number {
  const se = dv.getUint16(at);
  const sign = se & 0x8000 ? -1 : 1;
  const exp = se & 0x7fff;
  const hi = dv.getUint32(at + 2);
  const lo = dv.getUint32(at + 6);
  if (exp === 0 && hi === 0 && lo === 0) return 0;
  return sign * (hi * 2 ** 32 + lo) * 2 ** (exp - 16383 - 63);
}

export async function readPcmInfo(blob: Blob): Promise<PcmInfo> {
  const head = await view(blob, 0, 12);
  if (head.byteLength < 12) throw new PcmFormatError('File too short');
  const id = ascii(head, 0, 4);
  const kind = ascii(head, 8, 4);
  if ((id === 'RIFF' || id === 'RF64') && kind === 'WAVE') return readWav(blob, id === 'RF64');
  if (id === 'FORM' && (kind === 'AIFF' || kind === 'AIFC')) return readAiff(blob, kind === 'AIFC');
  throw new PcmFormatError('Not a WAV or AIFF file');
}

async function readWav(blob: Blob, rf64: boolean): Promise<PcmInfo> {
  let pos = 12;
  let fmt: DataView | null = null;
  let dataOffset = -1;
  let dataBytes = 0;
  let ds64Data = -1;
  const chunks: string[] = [];
  while (pos + 8 <= blob.size) {
    const h = await view(blob, pos, 8);
    const cid = ascii(h, 0, 4);
    let size = h.getUint32(4, true);
    chunks.push(cid);
    if (cid === 'ds64') {
      const d = await view(blob, pos + 8, Math.min(size, 28));
      ds64Data = Number(d.getBigUint64(8, true));
    } else if (cid === 'fmt ') {
      fmt = await view(blob, pos + 8, Math.min(size, 40));
    } else if (cid === 'data') {
      dataOffset = pos + 8;
      if (rf64 && size === 0xffffffff && ds64Data >= 0) size = ds64Data;
      dataBytes = Math.min(size, blob.size - dataOffset);
      if (fmt) break;
    }
    pos += 8 + size + (size & 1);
  }
  if (!fmt) throw new PcmFormatError('WAV has no fmt chunk');
  if (dataOffset < 0) throw new PcmFormatError('WAV has no data chunk');
  let tag = fmt.getUint16(0, true);
  const channels = fmt.getUint16(2, true);
  const sampleRate = fmt.getUint32(4, true);
  const blockAlign = fmt.getUint16(12, true);
  const bits = fmt.getUint16(14, true);
  if (tag === 0xfffe && fmt.byteLength >= 26) tag = fmt.getUint16(24, true); // subformat GUID
  let float: boolean;
  if (tag === 1) float = false;
  else if (tag === 3) float = true;
  else throw new PcmFormatError(`Unsupported WAV encoding (format tag 0x${tag.toString(16)})`);
  if (float && bits !== 32 && bits !== 64) throw new PcmFormatError(`Unsupported float bit depth ${bits}`);
  if (!float && ![8, 16, 24, 32].includes(bits)) throw new PcmFormatError(`Unsupported bit depth ${bits}`);
  if (!channels || !sampleRate || blockAlign !== channels * (bits / 8)) throw new PcmFormatError('Invalid WAV header');
  const frames = Math.floor(dataBytes / blockAlign);
  return {
    container: 'wav', sampleRate, channels, bits, float, bigEndian: false, signed8: false,
    dataOffset, dataBytes: frames * blockAlign, blockAlign, frames, durationSec: frames / sampleRate,
    codec: float ? `pcm_f${bits}le` : bits === 8 ? 'pcm_u8' : `pcm_s${bits}le`, chunks,
  };
}

async function readAiff(blob: Blob, aifc: boolean): Promise<PcmInfo> {
  let pos = 12;
  let comm: DataView | null = null;
  let dataOffset = -1;
  let ssndSize = 0;
  const chunks: string[] = [];
  while (pos + 8 <= blob.size) {
    const h = await view(blob, pos, 8);
    const cid = ascii(h, 0, 4);
    const size = h.getUint32(4, false);
    chunks.push(cid);
    if (cid === 'COMM') comm = await view(blob, pos + 8, Math.min(size, 64));
    else if (cid === 'SSND') {
      const s = await view(blob, pos + 8, 8);
      dataOffset = pos + 16 + s.getUint32(0, false);
      ssndSize = size - 8 - s.getUint32(0, false);
      if (comm) break;
    }
    pos += 8 + size + (size & 1);
  }
  if (!comm) throw new PcmFormatError('AIFF has no COMM chunk');
  if (dataOffset < 0) throw new PcmFormatError('AIFF has no SSND chunk');
  const channels = comm.getUint16(0, false);
  const numFrames = comm.getUint32(2, false);
  const sampleSize = comm.getUint16(6, false);
  const sampleRate = Math.round(readExtended(comm, 8));
  let compression = 'NONE';
  if (aifc && comm.byteLength >= 22) compression = ascii(comm, 18, 4);
  let float = false;
  let bigEndian = true;
  let bits = Math.ceil(sampleSize / 8) * 8;
  switch (compression) {
    case 'NONE': case 'twos': break;
    case 'sowt': bigEndian = false; break;
    case 'fl32': case 'FL32': float = true; bits = 32; break;
    case 'fl64': case 'FL64': float = true; bits = 64; break;
    default: throw new PcmFormatError(`Unsupported AIFF-C compression "${compression}"`);
  }
  if (!float && ![8, 16, 24, 32].includes(bits)) throw new PcmFormatError(`Unsupported bit depth ${bits}`);
  const blockAlign = channels * (bits / 8);
  if (!channels || !sampleRate) throw new PcmFormatError('Invalid AIFF header');
  const available = Math.floor(Math.min(ssndSize, blob.size - dataOffset) / blockAlign);
  const frames = Math.min(numFrames, available);
  const e = bigEndian ? 'be' : 'le';
  return {
    container: 'aiff', sampleRate, channels, bits, float, bigEndian, signed8: true,
    dataOffset, dataBytes: frames * blockAlign, blockAlign, frames, durationSec: frames / sampleRate,
    codec: float ? `pcm_f${bits}${e}` : bits === 8 ? 'pcm_s8' : `pcm_s${bits}${e}`, chunks,
  };
}

export interface PcmChunk {
  planar: Float32Array[];
  frames: number;
}

/** Stream the PCM data as planar Float32 chunks (~chunkBytes of source data each). */
export async function* readPcmChunks(blob: Blob, info: PcmInfo, chunkBytes = 1 << 20): AsyncGenerator<PcmChunk> {
  const framesPerChunk = Math.max(1, Math.floor(chunkBytes / info.blockAlign));
  const C = info.channels;
  const bps = info.bits / 8;
  const le = !info.bigEndian;
  for (let done = 0; done < info.frames; ) {
    const n = Math.min(framesPerChunk, info.frames - done);
    const start = info.dataOffset + done * info.blockAlign;
    const buf = await blob.slice(start, start + n * info.blockAlign).arrayBuffer();
    const u8 = new Uint8Array(buf);
    const dv = new DataView(buf);
    const planar = Array.from({ length: C }, () => new Float32Array(n));
    for (let c = 0; c < C; c++) {
      const out = planar[c];
      let p = c * bps;
      const step = info.blockAlign;
      if (info.float) {
        if (bps === 4) for (let i = 0; i < n; i++, p += step) out[i] = dv.getFloat32(p, le);
        else for (let i = 0; i < n; i++, p += step) out[i] = dv.getFloat64(p, le);
      } else if (bps === 3) {
        if (le) for (let i = 0; i < n; i++, p += step) out[i] = ((u8[p] | (u8[p + 1] << 8) | (u8[p + 2] << 16)) << 8 >> 8) / 8388608;
        else for (let i = 0; i < n; i++, p += step) out[i] = ((u8[p + 2] | (u8[p + 1] << 8) | (u8[p] << 16)) << 8 >> 8) / 8388608;
      } else if (bps === 2) {
        for (let i = 0; i < n; i++, p += step) out[i] = dv.getInt16(p, le) / 32768;
      } else if (bps === 4) {
        for (let i = 0; i < n; i++, p += step) out[i] = dv.getInt32(p, le) / 2147483648;
      } else {
        if (info.signed8) for (let i = 0; i < n; i++, p += step) out[i] = dv.getInt8(p) / 128;
        else for (let i = 0; i < n; i++, p += step) out[i] = (u8[p] - 128) / 128;
      }
    }
    done += n;
    yield { planar, frames: n };
  }
}
