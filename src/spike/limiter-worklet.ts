// AudioWorklet wrapper around PeakLimiter (DESIGN.md §5.6). Always in the chain:
// the ceiling is set to null (never engages) outside Spotify Loud, so latency never changes.
// Loaded with Vite's ?worker&url so it is bundled as its own file.

import { PeakLimiter } from '../shared/limiter/limiter.ts';

// AudioWorkletGlobalScope (not in TypeScript's DOM lib).
declare const sampleRate: number;
declare function registerProcessor(name: string, ctor: unknown): void;
declare class AudioWorkletProcessor {
  readonly port: MessagePort;
  constructor();
}

/** About 4 reports per second at 48 kHz with 128-frame blocks. */
const REPORT_EVERY = 94;

class LimiterProcessor extends AudioWorkletProcessor {
  private readonly lim: PeakLimiter;
  private blocks = 0;

  constructor() {
    super();
    this.lim = new PeakLimiter(sampleRate, 2);
    this.lim.setCeilingDb(null);
    this.port.onmessage = (e: MessageEvent) => {
      const d = e.data as { ceilingDb?: number | null };
      if (d && 'ceilingDb' in d) this.lim.setCeilingDb(d.ceilingDb ?? null);
    };
    this.port.postMessage({ ready: true, latency: this.lim.latency, sampleRate });
  }

  process(inputs: Float32Array[][], outputs: Float32Array[][]): boolean {
    const out = outputs[0];
    if (!out || out.length === 0) return true;
    this.lim.process(inputs[0] ?? [], out, out[0].length);
    if (++this.blocks >= REPORT_EVERY) {
      this.blocks = 0;
      this.port.postMessage({ minGain: this.lim.minGain });
      this.lim.minGain = 1;
    }
    return true;
  }
}

registerProcessor('wip-limiter', LimiterProcessor);
