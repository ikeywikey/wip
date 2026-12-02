// Streaming-platform loudness presets (DESIGN.md §5.6).
// Spotify values are from its artist help page; Apple and Tidal are dated assumptions.

import { gatedLoudness } from './meter.ts';

export const PRESETS_LAST_CHECKED = '2026-12-02';

export type PresetId = 'off' | 'spotify-quiet' | 'spotify-normal' | 'spotify-loud' | 'apple' | 'youtube' | 'tidal';

export interface Preset {
  id: PresetId;
  label: string;
  target: number | null;
  /** How quiet masters are treated. */
  up: 'capped' | 'none' | 'full';
  limiter: boolean;
  /** Album rule. */
  album: 'none' | 'pooled' | 'loudest';
  /** Album gain applies in shuffle too. */
  albumAlways: boolean;
  assumed: boolean;
}

export const PRESETS: Preset[] = [
  { id: 'off', label: 'Off', target: null, up: 'none', limiter: false, album: 'none', albumAlways: false, assumed: false },
  { id: 'spotify-quiet', label: 'Spotify Quiet', target: -19, up: 'capped', limiter: false, album: 'pooled', albumAlways: false, assumed: false },
  { id: 'spotify-normal', label: 'Spotify Normal', target: -14, up: 'capped', limiter: false, album: 'pooled', albumAlways: false, assumed: false },
  { id: 'spotify-loud', label: 'Spotify Loud', target: -11, up: 'full', limiter: true, album: 'pooled', albumAlways: false, assumed: false },
  { id: 'apple', label: 'Apple Music', target: -16, up: 'capped', limiter: false, album: 'none', albumAlways: false, assumed: true },
  { id: 'youtube', label: 'YouTube', target: -14, up: 'none', limiter: false, album: 'none', albumAlways: false, assumed: false },
  { id: 'tidal', label: 'Tidal', target: -14, up: 'none', limiter: false, album: 'loudest', albumAlways: true, assumed: true },
];

export const preset = (id: PresetId): Preset => PRESETS.find((p) => p.id === id)!;

/** Peak ceiling for positive gain (Spotify leaves 1 dB headroom). */
export const PEAK_CEILING_DBTP = -1;

export const dbToGain = (db: number): number => Math.pow(10, db / 20);

function applyRule(p: Preset, desired: number, peak: number | null): number {
  if (desired <= 0) return desired;
  if (p.up === 'none') return 0;
  if (p.up === 'full') return desired;
  if (peak === null) return 0; // unknown peak: no boost
  return Math.max(0, Math.min(desired, PEAK_CEILING_DBTP - peak));
}

/** Requested track gain in dB (before any limiting). L/P null → 0 dB. */
export function trackGainDb(id: PresetId, lufs: number | null, truePeak: number | null): number {
  const p = preset(id);
  if (p.target === null || lufs === null) return 0;
  return applyRule(p, p.target - lufs, truePeak);
}

export interface AlbumTrack {
  lufs: number | null;
  truePeak: number | null;
  blockPower: ArrayLike<number> | null;
  /** Measurement failed entirely (no peak known). */
  unmeasurable?: boolean;
}

/** Requested album gain in dB, or null if this preset has no album rule. */
export function albumGainDb(id: PresetId, tracks: AlbumTrack[]): number | null {
  const p = preset(id);
  if (p.target === null || p.album === 'none') return null;
  const measured = tracks.filter((t) => t.lufs !== null);
  if (measured.length === 0) return 0;
  const anyUnknownPeak = tracks.some((t) => t.unmeasurable || (t.lufs !== null && t.truePeak === null));
  const maxPeak = Math.max(...tracks.filter((t) => t.truePeak !== null).map((t) => t.truePeak!));
  if (p.album === 'loudest') {
    const loudest = Math.max(...measured.map((t) => t.lufs!));
    return applyRule(p, p.target - loudest, isFinite(maxPeak) ? maxPeak : null);
  }
  // pooled gating over all blocks (Spotify estimate)
  const blocks: number[] = [];
  for (const t of tracks) if (t.blockPower) for (let i = 0; i < t.blockPower.length; i++) blocks.push(t.blockPower[i]);
  const L = gatedLoudness(blocks);
  if (L === null) return 0;
  return applyRule(p, p.target - L, anyUnknownPeak || !isFinite(maxPeak) ? null : maxPeak);
}
