import { describe, expect, it } from 'vitest';
import { albumGainDb, trackGainDb, type PresetId } from '../src/shared/loudness/presets.ts';
import { lufsToPower } from '../src/shared/loudness/meter.ts';
import { PeakLimiter } from '../src/shared/limiter/limiter.ts';

describe('track gain', () => {
  const cases: [string, number, number, Partial<Record<PresetId, number>>][] = [
    // Ike's masters (ffmpeg/Youlean values)
    ['Master A (−8.5 / +0.4)', -8.5, 0.4, { off: 0, 'spotify-normal': -5.5, 'spotify-quiet': -10.5, 'spotify-loud': -2.5, apple: -7.5, youtube: -5.5, tidal: -5.5 }],
    ['Master B (−11.8 / +0.2)', -11.8, 0.2, { 'spotify-normal': -2.2, 'spotify-quiet': -7.2, 'spotify-loud': 0.8, apple: -4.2, youtube: -2.2 }],
    // Spotify's own example: −20 LUFS, −5 dBTP → lifted to −16 (+4 dB)
    ['quiet master (−20 / −5)', -20, -5, { 'spotify-normal': 4, 'spotify-loud': 9, apple: 4, youtube: 0, tidal: 0 }],
    ['quiet master with hot peaks (−20 / −0.5)', -20, -0.5, { 'spotify-normal': 0, 'spotify-quiet': 0 }],
  ];
  for (const [name, L, P, expected] of cases) {
    it(name, () => {
      for (const [id, db] of Object.entries(expected)) expect(trackGainDb(id as PresetId, L, P)).toBeCloseTo(db, 6);
    });
  }
  it('no loudness value → 0 dB', () => {
    expect(trackGainDb('spotify-normal', null, -3)).toBe(0);
  });
});

describe('album gain', () => {
  const blocks = (lufs: number, n = 100) => new Float32Array(n).fill(lufsToPower(lufs));
  it('Spotify pools blocks across tracks', () => {
    const g = albumGainDb('spotify-normal', [
      { lufs: -10, truePeak: 0, blockPower: blocks(-10) },
      { lufs: -10, truePeak: -0.5, blockPower: blocks(-10) },
    ]);
    expect(g).toBeCloseTo(-4, 4);
  });
  it('Tidal brings the loudest track down to −14, never up', () => {
    expect(albumGainDb('tidal', [{ lufs: -9, truePeak: 0, blockPower: null }, { lufs: -12, truePeak: 0, blockPower: null }])).toBeCloseTo(-5, 6);
    expect(albumGainDb('tidal', [{ lufs: -18, truePeak: -3, blockPower: null }])).toBe(0);
  });
  it('an unmeasurable track blocks positive album gain', () => {
    const g = albumGainDb('spotify-normal', [
      { lufs: -20, truePeak: -6, blockPower: blocks(-20) },
      { lufs: null, truePeak: null, blockPower: null, unmeasurable: true },
    ]);
    expect(g).toBe(0);
  });
  it('platforms without an album rule return null', () => {
    expect(albumGainDb('youtube', [{ lufs: -10, truePeak: 0, blockPower: null }])).toBeNull();
  });
});

describe('limiter', () => {
  const fs = 48000;
  const ceiling = Math.pow(10, -1 / 20);
  const run = (lim: PeakLimiter, input: Float32Array[]) => {
    const out = input.map((c) => new Float32Array(c.length));
    for (let i = 0; i < input[0].length; i += 128) {
      const n = Math.min(128, input[0].length - i);
      lim.process(input.map((c) => c.subarray(i, i + n)), out.map((c) => c.subarray(i, i + n)), n);
    }
    return out;
  };
  const maxAbs = (chs: Float32Array[]) => Math.max(...chs.map((c) => c.reduce((m, v) => Math.max(m, Math.abs(v)), 0)));

  it('catches a single-sample spike on either channel', () => {
    for (const ch of [0, 1]) {
      const x = [new Float32Array(4800).fill(0.1), new Float32Array(4800).fill(0.1)];
      x[ch][2000] = 3;
      const y = run(new PeakLimiter(fs, 2), x);
      expect(maxAbs(y)).toBeLessThanOrEqual(ceiling + 1e-6);
    }
  });

  it('holds the ceiling under sustained overload', () => {
    const n = fs;
    const x = [new Float32Array(n), new Float32Array(n)];
    for (let i = 0; i < n; i++) { x[0][i] = 2 * Math.sin(i * 0.05); x[1][i] = 1.5 * Math.sin(i * 0.031); }
    expect(maxAbs(run(new PeakLimiter(fs, 2), x))).toBeLessThanOrEqual(ceiling + 1e-6);
  });

  it('bypass passes audio through unchanged with the same latency', () => {
    const lim = new PeakLimiter(fs, 1);
    lim.setCeiling(Infinity);
    const x = [new Float32Array(2000)];
    for (let i = 0; i < 2000; i++) x[0][i] = Math.sin(i * 0.1) * 1.8;
    const y = run(lim, x);
    expect(lim.latency).toBe(240);
    for (let i = 240; i < 2000; i++) expect(y[0][i]).toBeCloseTo(x[0][i - 240], 6);
  });
});
