// Test signal generators and in-memory WAV/AIFF writers.

export interface Segment {
  seconds: number;
  /** Peak amplitude in dBFS of the sine (−Infinity for silence). */
  dbfs: number;
  freq?: number;
  phase?: number;
}

/** Planar sine signal built from segments; same signal in every channel. */
export function sineSegments(fs: number, channels: number, segments: Segment[]): Float32Array[] {
  const total = segments.reduce((n, s) => n + Math.round(s.seconds * fs), 0);
  const out = Array.from({ length: channels }, () => new Float32Array(total));
  let at = 0;
  for (const s of segments) {
    const n = Math.round(s.seconds * fs);
    const amp = s.dbfs === -Infinity ? 0 : Math.pow(10, s.dbfs / 20);
    const w = (2 * Math.PI * (s.freq ?? 1000)) / fs;
    for (let i = 0; i < n; i++) {
      const v = amp * Math.sin(w * (at + i) + (s.phase ?? 0));
      for (const ch of out) ch[at + i] = v;
    }
    at += n;
  }
  return out;
}

export function chunked(planar: Float32Array[], chunkFrames: number): { planar: Float32Array[]; frames: number }[] {
  const total = planar[0].length;
  const chunks = [];
  for (let i = 0; i < total; i += chunkFrames) {
    const n = Math.min(chunkFrames, total - i);
    chunks.push({ planar: planar.map((c) => c.subarray(i, i + n)), frames: n });
  }
  return chunks;
}

type Encoding = { bits: 16 | 24 | 32; float?: boolean; bigEndian?: boolean };

function encodeInterleaved(planar: Float32Array[], enc: Encoding): Uint8Array<ArrayBuffer> {
  const C = planar.length;
  const n = planar[0].length;
  const bps = enc.bits / 8;
  const out = new Uint8Array(n * C * bps);
  const dv = new DataView(out.buffer);
  const le = !enc.bigEndian;
  let p = 0;
  for (let i = 0; i < n; i++) {
    for (let c = 0; c < C; c++) {
      const v = Math.max(-1, Math.min(1, planar[c][i]));
      if (enc.float) dv.setFloat32(p, v, le);
      else if (enc.bits === 16) dv.setInt16(p, Math.max(-32768, Math.min(32767, Math.round(v * 32768))), le);
      else if (enc.bits === 32) dv.setInt32(p, Math.max(-2147483648, Math.min(2147483647, Math.round(v * 2147483648))), le);
      else {
        const s = Math.max(-8388608, Math.min(8388607, Math.round(v * 8388608)));
        if (le) { out[p] = s & 0xff; out[p + 1] = (s >> 8) & 0xff; out[p + 2] = (s >> 16) & 0xff; }
        else { out[p + 2] = s & 0xff; out[p + 1] = (s >> 8) & 0xff; out[p] = (s >> 16) & 0xff; }
      }
      p += bps;
    }
  }
  return out;
}

function chunk(id: string, body: Uint8Array, bigEndian = false): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(8 + body.length + (body.length & 1));
  for (let i = 0; i < 4; i++) out[i] = id.charCodeAt(i);
  new DataView(out.buffer).setUint32(4, body.length, !bigEndian);
  out.set(body, 8);
  return out;
}

function concat(parts: Uint8Array[]): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
}

export function makeWav(planar: Float32Array[], fs: number, enc: Encoding, opts: { extensible?: boolean; extraChunks?: boolean } = {}): Blob {
  const C = planar.length;
  const bps = enc.bits / 8;
  const fmt = new Uint8Array(opts.extensible ? 40 : 16);
  const dv = new DataView(fmt.buffer);
  const tag = enc.float ? 3 : 1;
  dv.setUint16(0, opts.extensible ? 0xfffe : tag, true);
  dv.setUint16(2, C, true);
  dv.setUint32(4, fs, true);
  dv.setUint32(8, fs * C * bps, true);
  dv.setUint16(12, C * bps, true);
  dv.setUint16(14, enc.bits, true);
  if (opts.extensible) {
    dv.setUint16(16, 22, true);
    dv.setUint16(18, enc.bits, true);
    dv.setUint32(20, C === 2 ? 3 : 4, true);
    dv.setUint16(24, tag, true);
  }
  const parts = [
    ...(opts.extraChunks ? [chunk('JUNK', new Uint8Array(28))] : []),
    chunk('fmt ', fmt),
    chunk('data', encodeInterleaved(planar, enc)),
    ...(opts.extraChunks ? [chunk('smpl', new Uint8Array(60)), chunk('LIST', new Uint8Array(27))] : []),
  ];
  const body = concat(parts);
  const head = new Uint8Array(12);
  head.set([0x52, 0x49, 0x46, 0x46]); // RIFF
  new DataView(head.buffer).setUint32(4, 4 + body.length, true);
  head.set([0x57, 0x41, 0x56, 0x45], 8); // WAVE
  return new Blob([head, body]);
}

function extended(fs: number): Uint8Array {
  const out = new Uint8Array(10);
  const dv = new DataView(out.buffer);
  const exp = Math.floor(Math.log2(fs));
  dv.setUint16(0, exp + 16383);
  const mant = fs / 2 ** exp; // 1.x
  const hi = Math.floor(mant * 2 ** 31);
  dv.setUint32(2, hi);
  dv.setUint32(6, 0);
  return out;
}

export function makeAiff(planar: Float32Array[], fs: number, enc: Encoding & { compression?: 'NONE' | 'sowt' | 'fl32' }): Blob {
  const C = planar.length;
  const n = planar[0].length;
  const aifc = enc.compression !== undefined;
  const comm = new Uint8Array(aifc ? 24 : 18);
  const dv = new DataView(comm.buffer);
  dv.setUint16(0, C);
  dv.setUint32(2, n);
  dv.setUint16(6, enc.bits);
  comm.set(extended(fs), 8);
  if (aifc) for (let i = 0; i < 4; i++) comm[18 + i] = enc.compression!.charCodeAt(i);
  const data = encodeInterleaved(planar, { bits: enc.bits, float: enc.compression === 'fl32', bigEndian: enc.compression !== 'sowt' });
  const ssnd = concat([new Uint8Array(8), data]);
  const body = concat([chunk('COMM', comm, true), chunk('SSND', ssnd, true)]);
  const head = new Uint8Array(12);
  head.set([0x46, 0x4f, 0x52, 0x4d]); // FORM
  new DataView(head.buffer).setUint32(4, 4 + body.length);
  const kind = aifc ? 'AIFC' : 'AIFF';
  for (let i = 0; i < 4; i++) head[8 + i] = kind.charCodeAt(i);
  return new Blob([head, body]);
}
