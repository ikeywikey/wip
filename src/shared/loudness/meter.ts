// ITU-R BS.1770-4/5 loudness meter (EBU R128 gating).
// Feed planar Float32 chunks of any size with push(); call finish() once.
// Results do not depend on chunk size: all filter and window state carries across chunks.

export interface LoudnessResult {
  integratedLufs: number | null;
  momentaryMaxLufs: number | null;
  shortTermMaxLufs: number | null;
  samplePeakDbfs: number | null;
  truePeakDbtp: number | null;
  /** K-weighted, channel-weighted mean square of each 400 ms block, 100 ms hop. */
  blockPower: Float32Array;
  frames: number;
  sampleRate: number;
  channels: number;
}

export interface MeterOptions {
  /** Treat a mono file as dual mono (+3 dB). Default false, like ffmpeg's ebur128. */
  dualMono?: boolean;
  /** Compute true peak (oversampled). Default true. */
  truePeak?: boolean;
}

export const ABSOLUTE_GATE_LUFS = -70;
export const RELATIVE_GATE_LU = 10;

export const powerToLufs = (p: number): number => -0.691 + 10 * Math.log10(p);
export const lufsToPower = (l: number): number => Math.pow(10, (l + 0.691) / 10);
const toDb = (amp: number): number | null => (amp > 0 ? 20 * Math.log10(amp) : null);

type Coeffs = [b0: number, b1: number, b2: number, a1: number, a2: number];

/** K-weighting filter coefficients for any sample rate (libebur128 formulation). */
export function kWeighting(fs: number): { pre: Coeffs; rlb: Coeffs } {
  // Stage 1: high shelf
  let f0 = 1681.974450955533;
  const G = 3.999843853973347;
  let Q = 0.7071752369554196;
  let K = Math.tan((Math.PI * f0) / fs);
  const Vh = Math.pow(10, G / 20);
  const Vb = Math.pow(Vh, 0.4996667741545416);
  let a0 = 1 + K / Q + K * K;
  const pre: Coeffs = [
    (Vh + (Vb * K) / Q + K * K) / a0,
    (2 * (K * K - Vh)) / a0,
    (Vh - (Vb * K) / Q + K * K) / a0,
    (2 * (K * K - 1)) / a0,
    (1 - K / Q + K * K) / a0,
  ];
  // Stage 2: RLB high pass
  f0 = 38.13547087602444;
  Q = 0.5003270373238773;
  K = Math.tan((Math.PI * f0) / fs);
  a0 = 1 + K / Q + K * K;
  const rlb: Coeffs = [1, -2, 1, (2 * (K * K - 1)) / a0, (1 - K / Q + K * K) / a0];
  return { pre, rlb };
}

export function channelWeights(channels: number, dualMono: boolean): number[] {
  if (channels === 1) return [dualMono ? 2 : 1];
  if (channels === 6) return [1, 1, 1, 0, 1.41, 1.41]; // L R C LFE Ls Rs
  return new Array(channels).fill(1);
}

/** BS.1770 gating over a list of 400 ms block powers. Exported for album loudness. */
export function gatedLoudness(blocks: ArrayLike<number>): number | null {
  const absGate = lufsToPower(ABSOLUTE_GATE_LUFS);
  let sum = 0;
  let n = 0;
  for (let i = 0; i < blocks.length; i++) {
    const p = blocks[i];
    if (p > absGate) {
      sum += p;
      n++;
    }
  }
  if (n === 0) return null;
  const relGate = lufsToPower(powerToLufs(sum / n) - RELATIVE_GATE_LU);
  const gate = Math.max(absGate, relGate);
  sum = 0;
  n = 0;
  for (let i = 0; i < blocks.length; i++) {
    const p = blocks[i];
    if (p > gate) {
      sum += p;
      n++;
    }
  }
  return n === 0 ? null : powerToLufs(sum / n);
}

/** Polyphase true-peak detector for one channel. */
class TruePeakChannel {
  private readonly hist: Float64Array; // doubled ring: window always contiguous
  private pos = 0;
  private n = 0;
  private lastLoud = -Infinity;
  private readonly coef: Float64Array[]; // [phase][tap], phases 1..L-1
  private readonly taps: number; // 2K
  private readonly l1: number;
  peak = 0;

  constructor(coef: Float64Array[], taps: number, l1: number) {
    this.coef = coef;
    this.taps = taps;
    this.l1 = l1;
    this.hist = new Float64Array(taps * 2);
  }

  push(x: number): void {
    const taps = this.taps;
    // newest sample at the end of the window [pos, pos + taps)
    this.pos = this.pos === 0 ? taps - 1 : this.pos - 1;
    this.hist[this.pos] = x;
    this.hist[this.pos + taps] = x;
    const a = Math.abs(x);
    if (a > this.peak) this.peak = a;
    if (a * this.l1 >= this.peak) this.lastLoud = this.n;
    this.n++;
    // If every sample in the window is too quiet to beat the current peak, skip (exact bound).
    if (this.n - this.lastLoud > taps) return;
    const h = this.hist;
    const p0 = this.pos;
    for (let p = 0; p < this.coef.length; p++) {
      const c = this.coef[p];
      let acc = 0;
      for (let t = 0; t < taps; t++) acc += h[p0 + t] * c[t];
      const v = acc < 0 ? -acc : acc;
      if (v > this.peak) this.peak = v;
    }
  }
}

function besselI0(x: number): number {
  let sum = 1;
  let term = 1;
  const q = (x * x) / 4;
  for (let k = 1; k < 50; k++) {
    term *= q / (k * k);
    sum += term;
    if (term < 1e-12 * sum) break;
  }
  return sum;
}

/** Windowed-sinc polyphase interpolator coefficients. Phase 0 (the original samples) is omitted. */
export function truePeakFilter(factor: number, halfTaps = 16, beta = 8): { coef: Float64Array[]; taps: number; l1: number } {
  const K = halfTaps;
  const taps = 2 * K;
  const span = K * factor;
  const i0b = besselI0(beta);
  const g = (m: number): number => {
    if (Math.abs(m) >= span) return 0;
    const x = m / factor;
    const sinc = x === 0 ? 1 : Math.sin(Math.PI * x) / (Math.PI * x);
    const r = m / span;
    const w = besselI0(beta * Math.sqrt(Math.max(0, 1 - r * r))) / i0b;
    return sinc * w;
  };
  const coef: Float64Array[] = [];
  let l1 = 1;
  for (let p = 1; p < factor; p++) {
    const c = new Float64Array(taps);
    let s = 0;
    // hist[a] = x[n - a]; output time i = n - K; x[i - j] with a = K + j; j in [-K, K-1]
    // We store the window oldest-last, so tap index t corresponds to age a = t.
    for (let a = 0; a < taps; a++) {
      const j = a - K;
      c[a] = g(j * factor + p);
      s += c[a];
    }
    let abs = 0;
    for (let a = 0; a < taps; a++) {
      c[a] /= s;
      abs += Math.abs(c[a]);
    }
    l1 = Math.max(l1, abs);
    coef.push(c);
  }
  return { coef, taps, l1 };
}

export function oversampleFactor(fs: number): number {
  if (fs < 96000) return 4;
  if (fs < 192000) return 2;
  return 1;
}

export class LoudnessMeter {
  private readonly weights: number[];
  private readonly pre: Coeffs;
  private readonly rlb: Coeffs;
  // per channel biquad state (transposed direct form II)
  private readonly s1a: Float64Array;
  private readonly s2a: Float64Array;
  private readonly s1b: Float64Array;
  private readonly s2b: Float64Array;
  private readonly subFrames: number;
  private subCount = 0; // frames in current 100 ms sub-block
  private subSum = 0; // weighted sum of squares in current sub-block
  private readonly ring = new Float64Array(30); // last 30 sub-block sums
  private subIndex = 0; // number of completed sub-blocks
  private blocks: number[] = [];
  private mMax = 0;
  private sMax = 0;
  private frames = 0;
  private samplePeak = 0;
  private readonly tp: TruePeakChannel[] | null;
  private readonly halfTaps: number;
  readonly sampleRate: number;
  readonly channels: number;

  constructor(sampleRate: number, channels: number, opts: MeterOptions = {}) {
    this.sampleRate = sampleRate;
    this.channels = channels;
    this.weights = channelWeights(channels, opts.dualMono ?? false);
    const k = kWeighting(sampleRate);
    this.pre = k.pre;
    this.rlb = k.rlb;
    this.s1a = new Float64Array(channels);
    this.s2a = new Float64Array(channels);
    this.s1b = new Float64Array(channels);
    this.s2b = new Float64Array(channels);
    this.subFrames = Math.round(sampleRate * 0.1);
    const factor = oversampleFactor(sampleRate);
    this.halfTaps = 16;
    if ((opts.truePeak ?? true) && factor > 1) {
      const f = truePeakFilter(factor, this.halfTaps);
      this.tp = Array.from({ length: channels }, () => new TruePeakChannel(f.coef, f.taps, f.l1));
    } else {
      this.tp = null;
    }
  }

  /** planar[c] holds at least `frames` samples for channel c. */
  push(planar: ArrayLike<number>[], frames: number): void {
    const [pb0, pb1, pb2, pa1, pa2] = this.pre;
    const [rb0, rb1, rb2, ra1, ra2] = this.rlb;
    const C = this.channels;
    let f = 0;
    while (f < frames) {
      const n = Math.min(frames - f, this.subFrames - this.subCount);
      for (let c = 0; c < C; c++) {
        const w = this.weights[c];
        const x = planar[c];
        let s1a = this.s1a[c], s2a = this.s2a[c], s1b = this.s1b[c], s2b = this.s2b[c];
        let sq = 0;
        let peak = this.samplePeak;
        const tp = this.tp ? this.tp[c] : null;
        for (let i = f; i < f + n; i++) {
          const v = x[i];
          const av = v < 0 ? -v : v;
          if (av > peak) peak = av;
          if (tp) tp.push(v);
          // stage 1
          const y1 = pb0 * v + s1a;
          s1a = pb1 * v - pa1 * y1 + s2a;
          s2a = pb2 * v - pa2 * y1;
          // stage 2
          const y2 = rb0 * y1 + s1b;
          s1b = rb1 * y1 - ra1 * y2 + s2b;
          s2b = rb2 * y1 - ra2 * y2;
          sq += y2 * y2;
        }
        this.s1a[c] = s1a; this.s2a[c] = s2a; this.s1b[c] = s1b; this.s2b[c] = s2b;
        this.samplePeak = peak;
        if (w !== 0) this.subSum += w * sq;
      }
      f += n;
      this.subCount += n;
      this.frames += n;
      if (this.subCount === this.subFrames) this.completeSubBlock();
    }
  }

  private completeSubBlock(): void {
    this.ring[this.subIndex % 30] = this.subSum;
    this.subIndex++;
    this.subSum = 0;
    this.subCount = 0;
    const k = this.subIndex;
    if (k >= 4) {
      let s = 0;
      for (let i = 1; i <= 4; i++) s += this.ring[(k - i) % 30];
      const p = s / (4 * this.subFrames);
      this.blocks.push(p);
      if (p > this.mMax) this.mMax = p;
    }
    if (k >= 30) {
      let s = 0;
      for (let i = 0; i < 30; i++) s += this.ring[i];
      const p = s / (30 * this.subFrames);
      if (p > this.sMax) this.sMax = p;
    }
  }

  finish(): LoudnessResult {
    let truePeak = this.samplePeak;
    if (this.tp) {
      // flush: feed zeros so the last real samples get interpolated
      for (const ch of this.tp) {
        for (let i = 0; i < this.halfTaps; i++) ch.push(0);
        if (ch.peak > truePeak) truePeak = ch.peak;
      }
    }
    return {
      integratedLufs: gatedLoudness(this.blocks),
      momentaryMaxLufs: this.mMax > 0 ? powerToLufs(this.mMax) : null,
      shortTermMaxLufs: this.sMax > 0 ? powerToLufs(this.sMax) : null,
      samplePeakDbfs: toDb(this.samplePeak),
      truePeakDbtp: this.tp ? toDb(truePeak) : null,
      blockPower: Float32Array.from(this.blocks),
      frames: this.frames,
      sampleRate: this.sampleRate,
      channels: this.channels,
    };
  }
}
