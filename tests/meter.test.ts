import { describe, expect, it } from 'vitest';
import { LoudnessMeter, gatedLoudness, type LoudnessResult } from '../src/shared/loudness/meter.ts';
import { chunked, sineSegments, type Segment } from './helpers.ts';

function measure(fs: number, channels: number, segments: Segment[], chunkFrames = 4096, dualMono = false): LoudnessResult {
  const signal = sineSegments(fs, channels, segments);
  const m = new LoudnessMeter(fs, channels, { dualMono });
  for (const c of chunked(signal, chunkFrames)) m.push(c.planar, c.frames);
  return m.finish();
}

describe('integrated loudness (EBU Tech 3341 style)', () => {
  it.each([44100, 48000, 96000])('stereo 1 kHz sine at −23 dBFS reads −23.0 LUFS at %i Hz', (fs) => {
    const r = measure(fs, 2, [{ seconds: 20, dbfs: -23 }]);
    expect(r.integratedLufs!).toBeCloseTo(-23, 1);
    expect(r.momentaryMaxLufs!).toBeCloseTo(-23, 1);
    expect(r.shortTermMaxLufs!).toBeCloseTo(-23, 1);
  });

  it('stereo sine at −33 dBFS reads −33.0 LUFS', () => {
    expect(measure(48000, 2, [{ seconds: 20, dbfs: -33 }]).integratedLufs!).toBeCloseTo(-33, 1);
  });

  it('relative gate: −36 / −23 / −36 reads −23.0', () => {
    const r = measure(48000, 2, [
      { seconds: 10, dbfs: -36 },
      { seconds: 60, dbfs: -23 },
      { seconds: 10, dbfs: -36 },
    ]);
    expect(Math.abs(r.integratedLufs! - -23)).toBeLessThanOrEqual(0.1);
  });

  it('absolute gate: −72 then −26 reads −26.0', () => {
    const r = measure(48000, 2, [
      { seconds: 20, dbfs: -72 },
      { seconds: 20, dbfs: -26 },
    ]);
    expect(Math.abs(r.integratedLufs! - -26)).toBeLessThanOrEqual(0.1);
  });

  it('mono is a single channel by default (−3 dB), dual mono reads like stereo', () => {
    expect(measure(48000, 1, [{ seconds: 10, dbfs: -23 }]).integratedLufs!).toBeCloseTo(-26.01, 1);
    expect(measure(48000, 1, [{ seconds: 10, dbfs: -23 }], 4096, true).integratedLufs!).toBeCloseTo(-23, 1);
  });

  it('silence and clips shorter than one block have no integrated value', () => {
    expect(measure(48000, 2, [{ seconds: 5, dbfs: -Infinity }]).integratedLufs).toBeNull();
    expect(measure(48000, 2, [{ seconds: 0.3, dbfs: -10 }]).integratedLufs).toBeNull();
  });

  it('gives the same results for any chunk size (to floating-point rounding)', () => {
    const segs: Segment[] = [{ seconds: 3, dbfs: -30 }, { seconds: 4, dbfs: -12, freq: 7000, phase: 0.3 }];
    const a = measure(44100, 2, segs, 997);
    const b = measure(44100, 2, segs, 44100);
    expect(Math.abs(a.integratedLufs! - b.integratedLufs!)).toBeLessThan(1e-9);
    expect(a.truePeakDbtp).toBe(b.truePeakDbtp);
    expect(Math.abs(a.shortTermMaxLufs! - b.shortTermMaxLufs!)).toBeLessThan(1e-9);
    expect(a.blockPower.length).toBe(b.blockPower.length);
    a.blockPower.forEach((p, i) => expect(Math.abs(p - b.blockPower[i]) / p).toBeLessThan(1e-6));
  });
});

describe('peaks', () => {
  it('finds the inter-sample peak of a fs/4 sine sampled at 45°', () => {
    // 12 kHz at 48 kHz, phase π/4: samples land at ±0.707 of the amplitude.
    const r = measure(48000, 2, [{ seconds: 2, dbfs: -6.02, freq: 12000, phase: Math.PI / 4 }]);
    expect(r.samplePeakDbfs!).toBeCloseTo(-9.03, 1);
    expect(Math.abs(r.truePeakDbtp! - -6.02)).toBeLessThanOrEqual(0.2);
  });

  it('true peak equals sample peak for a low-frequency sine', () => {
    const r = measure(48000, 2, [{ seconds: 2, dbfs: -1, freq: 100 }]);
    expect(Math.abs(r.truePeakDbtp! - r.samplePeakDbfs!)).toBeLessThan(0.01);
    expect(r.samplePeakDbfs!).toBeCloseTo(-1, 2);
  });
});

describe('gatedLoudness (album pooling)', () => {
  it('pools blocks from several tracks', () => {
    const a = measure(48000, 2, [{ seconds: 10, dbfs: -20 }]);
    const b = measure(48000, 2, [{ seconds: 10, dbfs: -20 }]);
    const pooled = new Float32Array([...a.blockPower, ...b.blockPower]);
    expect(gatedLoudness(pooled)!).toBeCloseTo(-20, 1);
  });
});
