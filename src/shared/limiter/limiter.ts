// Stereo-linked lookahead peak limiter on sample values.
// Guarantees |output| <= ceiling: the gain at each output sample is an average of
// envelope values that are all <= the gain that sample needs (min filter over the
// lookahead window, then a box filter of the same length).
// Latency is constant (= lookahead) whether or not the limiter is engaged, so A/B
// switching never shifts timing.

export interface LimiterOptions {
  ceilingDb?: number; // default −1 dBFS (Spotify Loud)
  lookaheadMs?: number; // default 5 ms (also the attack time)
  releaseMs?: number; // default 100 ms
}

export class PeakLimiter {
  readonly latency: number;
  private ceiling: number;
  private readonly channels: number;
  private readonly release: number;
  private readonly delay: Float32Array[];
  private dPos = 0;
  // sliding-minimum deque over the last latency + 1 required gains
  private readonly qVal: Float64Array;
  private readonly qIdx: Float64Array;
  private qHead = 0;
  private qTail = 0;
  private readonly qCap: number;
  // box filter over the envelope
  private readonly box: Float64Array;
  private bPos = 0;
  private boxSum: number;
  private env = 1;
  private n = 0;
  /** Lowest gain applied since the last read (for metering). */
  minGain = 1;

  constructor(sampleRate: number, channels: number, opts: LimiterOptions = {}) {
    this.channels = channels;
    this.latency = Math.max(1, Math.round(((opts.lookaheadMs ?? 5) / 1000) * sampleRate));
    this.ceiling = Math.pow(10, (opts.ceilingDb ?? -1) / 20);
    this.release = 1 - Math.exp(-1 / (((opts.releaseMs ?? 100) / 1000) * sampleRate));
    this.delay = Array.from({ length: channels }, () => new Float32Array(this.latency));
    this.qCap = this.latency + 2;
    this.qVal = new Float64Array(this.qCap);
    this.qIdx = new Float64Array(this.qCap);
    this.box = new Float64Array(this.latency).fill(1);
    this.boxSum = this.latency;
  }

  /** Linear ceiling; Infinity = never engage (bypass with the same latency). */
  setCeiling(linear: number): void {
    this.ceiling = linear;
  }

  setCeilingDb(db: number | null): void {
    this.ceiling = db === null ? Infinity : Math.pow(10, db / 20);
  }

  process(inputs: ArrayLike<number>[], outputs: Float32Array[], frames: number): void {
    const C = this.channels;
    const L = this.latency;
    for (let i = 0; i < frames; i++) {
      let peak = 0;
      for (let c = 0; c < C; c++) {
        const v = inputs[c] ? inputs[c][i] : 0;
        const a = v < 0 ? -v : v;
        if (a > peak) peak = a;
      }
      const r = peak > this.ceiling ? this.ceiling / peak : 1;
      // push r into the sliding-min deque
      while (this.qTail > this.qHead && this.qVal[(this.qTail - 1) % this.qCap] >= r) this.qTail--;
      this.qVal[this.qTail % this.qCap] = r;
      this.qIdx[this.qTail % this.qCap] = this.n;
      this.qTail++;
      while (this.qIdx[this.qHead % this.qCap] < this.n - L) this.qHead++;
      const m = this.qVal[this.qHead % this.qCap];
      // instant down, exponential release up
      this.env = m < this.env ? m : this.env + (m - this.env) * this.release;
      // box filter
      this.boxSum += this.env - this.box[this.bPos];
      this.box[this.bPos] = this.env;
      this.bPos = this.bPos + 1 === L ? 0 : this.bPos + 1;
      if ((this.n & 0xffff) === 0) {
        let s = 0;
        for (let k = 0; k < L; k++) s += this.box[k];
        this.boxSum = s; // avoid float drift
      }
      const g = Math.min(1, this.boxSum / L);
      if (g < this.minGain) this.minGain = g;
      // delayed output
      for (let c = 0; c < C; c++) {
        const d = this.delay[c];
        const delayed = d[this.dPos];
        d[this.dPos] = inputs[c] ? inputs[c][i] : 0;
        outputs[c][i] = delayed * g;
      }
      this.dPos = this.dPos + 1 === L ? 0 : this.dPos + 1;
      this.n++;
    }
  }
}
