import { describe, expect, it } from 'vitest';
import { readPcmChunks, readPcmInfo, PcmFormatError } from '../src/shared/audio/pcm.ts';
import { sniffBlob } from '../src/shared/audio/formats.ts';
import { makeAiff, makeWav, sineSegments } from './helpers.ts';

async function readAll(blob: Blob, chunkBytes?: number): Promise<Float32Array[]> {
  const info = await readPcmInfo(blob);
  const out = Array.from({ length: info.channels }, () => new Float32Array(info.frames));
  let at = 0;
  for await (const c of readPcmChunks(blob, info, chunkBytes)) {
    c.planar.forEach((p, i) => out[i].set(p, at));
    at += c.frames;
  }
  expect(at).toBe(info.frames);
  return out;
}

const signal = () => {
  const s = sineSegments(48000, 2, [{ seconds: 0.25, dbfs: -3, freq: 440 }]);
  s[1] = s[1].map((v) => -v * 0.5); // make channels differ
  return s;
};

function expectClose(a: Float32Array[], b: Float32Array[], tol: number): void {
  expect(a.length).toBe(b.length);
  for (let c = 0; c < a.length; c++) {
    let max = 0;
    for (let i = 0; i < a[c].length; i++) max = Math.max(max, Math.abs(a[c][i] - b[c][i]));
    expect(max).toBeLessThan(tol);
  }
}

describe('WAV', () => {
  it('reads 24-bit PCM with extra chunks (like FL Studio exports)', async () => {
    const s = signal();
    const blob = makeWav(s, 48000, { bits: 24 }, { extraChunks: true });
    const info = await readPcmInfo(blob);
    expect(info).toMatchObject({ sampleRate: 48000, channels: 2, bits: 24, float: false, codec: 'pcm_s24le', frames: 12000 });
    expect(info.chunks).toEqual(['JUNK', 'fmt ', 'data']);
    expectClose(await readAll(blob, 1000), s, 1e-6);
  });

  it('reads 16-bit, 32-bit int, and 32-bit float', async () => {
    const s = signal();
    expectClose(await readAll(makeWav(s, 48000, { bits: 16 })), s, 1e-4);
    expectClose(await readAll(makeWav(s, 48000, { bits: 32 })), s, 1e-8);
    expectClose(await readAll(makeWav(s, 48000, { bits: 32, float: true })), s, 1e-9);
  });

  it('reads WAVE_FORMAT_EXTENSIBLE', async () => {
    const s = signal();
    const info = await readPcmInfo(makeWav(s, 44100, { bits: 24 }, { extensible: true }));
    expect(info).toMatchObject({ sampleRate: 44100, bits: 24, float: false });
  });

  it('rejects non-PCM', async () => {
    await expect(readPcmInfo(new Blob([new Uint8Array(64)]))).rejects.toBeInstanceOf(PcmFormatError);
  });
});

describe('AIFF', () => {
  it('reads 24-bit big-endian AIFF', async () => {
    const s = signal();
    const blob = makeAiff(s, 48000, { bits: 24 });
    const info = await readPcmInfo(blob);
    expect(info).toMatchObject({ container: 'aiff', sampleRate: 48000, channels: 2, bits: 24, bigEndian: true });
    expectClose(await readAll(blob, 999), s, 1e-6);
  });

  it('reads AIFF-C sowt and fl32', async () => {
    const s = signal();
    expectClose(await readAll(makeAiff(s, 44100, { bits: 16, compression: 'sowt' })), s, 1e-4);
    expectClose(await readAll(makeAiff(s, 44100, { bits: 32, compression: 'fl32' })), s, 1e-9);
  });
});

describe('format sniffing', () => {
  it('detects by magic bytes, not extension', async () => {
    const s = signal();
    expect(await sniffBlob(makeWav(s, 48000, { bits: 16 }), 'song.mp3')).toBe('wav');
    expect(await sniffBlob(makeAiff(s, 48000, { bits: 16 }), 'x')).toBe('aiff');
    expect(await sniffBlob(new Blob([new TextEncoder().encode('fLaC\0\0\0\0\0\0\0\0')]))).toBe('flac');
    expect(await sniffBlob(new Blob([new Uint8Array([0, 0, 0, 0x20, 0x66, 0x74, 0x79, 0x70, 0x4d, 0x34, 0x41, 0x20])]))).toBe('m4a');
    expect(await sniffBlob(new Blob([new TextEncoder().encode('ID3\x04\0\0\0\0\0\0\0\0')]))).toBe('mp3');
  });
});
