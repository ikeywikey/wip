// ffmpeg's ebur128 filter as the automated loudness reference (it matches Youlean on Ike's masters).
// Needs ffmpeg on PATH, or FFMPEG=<path to ffmpeg.exe>.

import { spawnSync } from 'node:child_process';

export const FFMPEG = process.env.FFMPEG ?? 'ffmpeg';

export interface Values { I: number | null; M: number | null; S: number | null; SP: number | null; TP: number | null }

export function ffmpegLoudness(file: string): Values {
  // framelog=info prints momentary/short-term per frame; ffmpeg writes its log to stderr.
  const r = spawnSync(
    FFMPEG,
    ['-hide_banner', '-nostats', '-i', file, '-filter_complex', 'ebur128=peak=true+sample:framelog=info', '-f', 'null', '-'],
    { encoding: 'utf8', maxBuffer: 1 << 28 },
  );
  if (r.status !== 0) throw new Error(`ffmpeg failed on ${file}: ${r.error ?? r.stderr.slice(-500)}`);
  return parse(r.stderr);
}

function parse(log: string): Values {
  let M = -Infinity, S = -Infinity;
  for (const m of log.matchAll(/ M:\s*(-?[\d.]+|-inf)\s+S:\s*(-?[\d.]+|-inf)/g)) {
    M = Math.max(M, parseFloat(m[1]));
    S = Math.max(S, parseFloat(m[2]));
  }
  const summary = log.slice(log.lastIndexOf('Summary:'));
  const num = (re: RegExp): number | null => { const m = summary.match(re); return m ? parseFloat(m[1]) : null; };
  return {
    I: num(/I:\s*(-?[\d.]+) LUFS/),
    M: isFinite(M) ? M : null,
    S: isFinite(S) ? S : null,
    SP: num(/Sample peak:\s*Peak:\s*(-?[\d.]+)/),
    TP: num(/True peak:\s*Peak:\s*(-?[\d.]+)/),
  };
}
