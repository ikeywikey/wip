// Compare wip's loudness meter with ffmpeg's ebur128 on real files.
// Usage: npm run compare -- <folder or files...>   (WAV/AIFF only; local files stay out of git)
// Needs ffmpeg on PATH, or FFMPEG=<path to ffmpeg.exe>.

import { openAsBlob, readdirSync, statSync } from 'node:fs';
import { basename, extname, join } from 'node:path';
import { LoudnessMeter } from '../src/shared/loudness/meter.ts';
import { readPcmChunks, readPcmInfo } from '../src/shared/audio/pcm.ts';
import { ffmpegLoudness as viaFfmpeg, type Values } from './ebur128.ts';

async function viaWip(file: string): Promise<Values & { ms: number }> {
  const t0 = performance.now();
  const blob = await openAsBlob(file);
  const info = await readPcmInfo(blob);
  const meter = new LoudnessMeter(info.sampleRate, info.channels);
  for await (const c of readPcmChunks(blob, info)) meter.push(c.planar, c.frames);
  const r = meter.finish();
  return { I: r.integratedLufs, M: r.momentaryMaxLufs, S: r.shortTermMaxLufs, SP: r.samplePeakDbfs, TP: r.truePeakDbtp, ms: performance.now() - t0 };
}

const fmt = (v: number | null) => (v === null ? '—' : v.toFixed(2).padStart(7));
const diff = (a: number | null, b: number | null) => (a === null || b === null ? '  —  ' : (a - b >= 0 ? '+' : '') + (a - b).toFixed(2));

const args = process.argv.slice(2);
const files = args.flatMap((p) =>
  statSync(p).isDirectory() ? readdirSync(p).map((f) => join(p, f)) : [p],
).filter((f) => ['.wav', '.wave', '.aif', '.aiff', '.aifc'].includes(extname(f).toLowerCase()));

if (files.length === 0) {
  console.error('No WAV/AIFF files given.');
  process.exit(1);
}

let worst = { I: 0, TP: 0 };
for (const f of files) {
  const a = await viaWip(f);
  const b = viaFfmpeg(f);
  console.log(`\n${basename(f)}  (wip measured in ${a.ms.toFixed(0)} ms)`);
  console.log('               wip    ffmpeg   diff');
  for (const k of ['I', 'M', 'S', 'SP', 'TP'] as const) {
    console.log(`  ${k.padEnd(3)}  ${fmt(a[k])}  ${fmt(b[k])}  ${diff(a[k], b[k])}`);
  }
  if (a.I !== null && b.I !== null) worst.I = Math.max(worst.I, Math.abs(a.I - b.I));
  if (a.TP !== null && b.TP !== null) worst.TP = Math.max(worst.TP, Math.abs(a.TP - b.TP));
}
console.log(`\nWorst difference: integrated ${worst.I.toFixed(2)} LU (target ≤ 0.1), true peak ${worst.TP.toFixed(2)} dB (target ≤ 0.2)`);
// ffmpeg prints one decimal, so differences up to 0.05 are rounding.
process.exit(worst.I <= 0.1 && worst.TP <= 0.2 ? 0 : 1);
