// Make the Phase 0 test files for the iPhone (DESIGN.md §15.1) from Ike's masters, plus a
// reference.md with ffmpeg's loudness values for each file. The output stays local:
// test-audio/ is git-ignored because the repo is public.
//
// Usage: npm run make-test-audio -- <main master.wav> [other master.wav ...] [--out <dir>] [--force]
// The first master is the source for every format. Needs ffmpeg (PATH or FFMPEG=...).

import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, openAsBlob, readdirSync, statSync, writeFileSync } from 'node:fs';
import { basename, extname, join } from 'node:path';
import { readPcmInfo } from '../src/shared/audio/pcm.ts';
import { FFMPEG, ffmpegLoudness } from './ebur128.ts';

const args = process.argv.slice(2);
let out = 'test-audio/phase0';
let force = false;
const inputs: string[] = [];
for (let i = 0; i < args.length; i++) {
  if (args[i] === '--out') out = args[++i];
  else if (args[i] === '--force') force = true;
  else inputs.push(args[i]);
}
if (!inputs.length) {
  console.error('Usage: npm run make-test-audio -- <main master.wav> [other masters...] [--out dir] [--force]');
  process.exit(1);
}

function ff(...a: string[]): void {
  const r = spawnSync(FFMPEG, ['-hide_banner', '-loglevel', 'error', '-y', ...a], { encoding: 'utf8' });
  if (r.status !== 0) throw new Error(`ffmpeg ${a.join(' ')} failed:\n${r.error ?? r.stderr}`);
}

function durationOf(file: string): string {
  const r = spawnSync(FFMPEG, ['-hide_banner', '-i', file], { encoding: 'utf8' });
  const m = r.stderr.match(/Duration: (\d+):(\d+):([\d.]+)/);
  if (!m) return '?';
  const s = Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]);
  return `${Math.floor(s / 60)}:${(s % 60).toFixed(1).padStart(4, '0')}`;
}

const MiB = 1024 * 1024;
const main = inputs[0];
const stem = basename(main, extname(main));
const info = await readPcmInfo(await openAsBlob(main));
const bytesPerSec24 = info.sampleRate * info.channels * 3;
const secsFor = (bytes: number): string => (bytes / bytesPerSec24).toFixed(2);
const loop = (seconds: string, codec: string[], dst: string): void =>
  ff('-stream_loop', '-1', '-i', main, '-t', seconds, ...codec, dst);

// Beeps every second (880 Hz), a longer high beep (1320 Hz) every 5 s: easy to tell apart when auto-advancing.
const BEEPS = 'aevalsrc=exprs=if(lt(mod(t\\,5)\\,0.5)\\,0.3*sin(2*PI*1320*t)\\,0.3*sin(2*PI*880*t)*lt(mod(t\\,1)\\,0.12)):s=48000:d=45';

const jobs: { name: string; make: (dst: string) => void }[] = [
  ...inputs.map((m) => ({ name: `00 ${basename(m)}`, make: (dst: string) => copyFileSync(m, dst) })),
  { name: `01 ${stem} - AIFF 24.aif`, make: (d) => ff('-i', main, '-c:a', 'pcm_s24be', d) },
  { name: `02 ${stem} - MP3 320.mp3`, make: (d) => ff('-i', main, '-c:a', 'libmp3lame', '-b:a', '320k', d) },
  { name: `03 ${stem} - AAC 256.m4a`, make: (d) => ff('-i', main, '-c:a', 'aac', '-b:a', '256k', d) },
  { name: `04 ${stem} - ALAC.m4a`, make: (d) => ff('-i', main, '-c:a', 'alac', d) },
  { name: `05 ${stem} - ALAC 8 min.m4a`, make: (d) => loop('480', ['-c:a', 'alac'], d) },
  { name: `06 ${stem} - ALAC 17 min.m4a`, make: (d) => loop('1020', ['-c:a', 'alac'], d) },
  { name: `07 ${stem} - FLAC 24.flac`, make: (d) => ff('-i', main, '-c:a', 'flac', '-sample_fmt', 's32', d) },
  { name: `08 ${stem} - WAV 16.wav`, make: (d) => ff('-i', main, '-c:a', 'pcm_s16le', d) },
  { name: `09 ${stem} - WAV 32 float.wav`, make: (d) => ff('-i', main, '-c:a', 'pcm_f32le', d) },
  { name: `10 ${stem} - 80 MB.wav`, make: (d) => loop(secsFor(80 * MiB), ['-c:a', 'pcm_s24le'], d) },
  { name: `11 ${stem} - 300 MB.wav`, make: (d) => loop(secsFor(300 * MiB), ['-c:a', 'pcm_s24le'], d) },
  { name: '12 beep track.wav', make: (d) => ff('-f', 'lavfi', '-i', BEEPS, '-ac', '2', '-c:a', 'pcm_s24le', d) },
];

mkdirSync(out, { recursive: true });
for (const j of jobs) {
  const dst = join(out, j.name);
  if (existsSync(dst) && !force) { console.log(`kept   ${j.name}`); continue; }
  const t0 = performance.now();
  j.make(dst);
  console.log(`made   ${j.name}  (${(statSync(dst).size / MiB).toFixed(1)} MB, ${((performance.now() - t0) / 1000).toFixed(1)} s)`);
}

console.log('\nMeasuring reference values with ffmpeg…');
const f2 = (v: number | null): string => (v === null ? '—' : v.toFixed(1));
const rows: string[] = [];
for (const name of readdirSync(out).filter((n) => /\.(wav|aif|mp3|m4a|flac)$/i.test(n)).sort()) {
  const file = join(out, name);
  const v = ffmpegLoudness(file);
  rows.push(`| ${name} | ${(statSync(file).size / MiB).toFixed(1)} MB | ${durationOf(file)} | ${f2(v.I)} | ${f2(v.M)} | ${f2(v.S)} | ${f2(v.SP)} | ${f2(v.TP)} |`);
  console.log(`  ${name}: I ${f2(v.I)}  TP ${f2(v.TP)}`);
}
writeFileSync(join(out, 'reference.md'), [
  '# Phase 0 test files — ffmpeg reference values',
  '',
  `Made ${new Date().toISOString().slice(0, 10)} from ${inputs.map((m) => basename(m)).join(', ')} with ${FFMPEG}. ffmpeg prints one decimal.`,
  '',
  '| File | Size | Length | Integrated (LUFS) | M max | S max | Sample peak (dBFS) | True peak (dBTP) |',
  '|---|---|---|---|---|---|---|---|',
  ...rows,
  '',
].join('\n'));
console.log(`\nWrote ${join(out, 'reference.md')}`);
