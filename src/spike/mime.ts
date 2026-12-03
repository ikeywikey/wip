// MIME probe: which Blob MIME strings Safari plays for each format.
// For each candidate: canPlayType(), then a real load of the file with that type until
// loadedmetadata (or error / timeout).

import { MIME, MIME_CANDIDATES, type AudioFormat } from '../shared/audio/formats.ts';
import type { Item } from './library.ts';
import { log } from './log.ts';
import { addReport, mdTable } from './results.ts';

export interface ProbeRow {
  format: AudioFormat;
  file: string;
  mime: string;
  canPlay: string;
  loaded: boolean;
  detail: string;
  ms: number;
}

const KEY = 'wip-spike-mime';
let rows: ProbeRow[] = [];
try { rows = JSON.parse(localStorage.getItem(KEY) ?? '[]') as ProbeRow[]; } catch { rows = []; }

export const probeRows = (): readonly ProbeRow[] => rows;

/** The MIME to store new imports with: the first candidate that loaded in the last probe, else the default. */
export function chosenMime(format: AudioFormat): string {
  const ok = MIME_CANDIDATES[format].find((m) => rows.some((r) => r.format === format && r.mime === m && r.loaded));
  return ok ?? MIME[format];
}

/** Extra candidates: no type at all, and a generic binary type. */
const EXTRA = ['', 'application/octet-stream'];

/**
 * Start the probe. Call from a tap: every element is created and load() is called
 * synchronously, before the first await, in case iOS only loads media inside a gesture.
 */
export function runProbe(items: readonly Item[]): Promise<ProbeRow[]> {
  // The smallest file of each format, plus every M4A (AAC and ALAC share the container).
  const sample = new Map<string, Item>();
  for (const it of items) {
    const key = it.track.format === 'm4a' ? `m4a:${it.track.id}` : it.track.format;
    const cur = sample.get(key);
    if (!cur || it.blob.size < cur.blob.size) sample.set(key, it);
  }
  const tasks: Promise<ProbeRow>[] = [];
  for (const it of sample.values()) {
    const format = it.track.format;
    for (const mime of [...MIME_CANDIDATES[format], ...EXTRA]) {
      const a = document.createElement('audio');
      const canPlay = mime ? a.canPlayType(mime) || '""' : 'n/a';
      const url = URL.createObjectURL(new Blob([it.blob], { type: mime }));
      a.preload = 'metadata';
      a.src = url;
      a.load();
      const t0 = performance.now();
      tasks.push(new Promise<ProbeRow>((resolve) => {
        let settled = false;
        const finish = (loaded: boolean, detail: string): void => {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          a.removeAttribute('src');
          a.load();
          URL.revokeObjectURL(url);
          resolve({ format, file: it.track.fileName, mime: mime || '(none)', canPlay, loaded, detail, ms: performance.now() - t0 });
        };
        a.onloadedmetadata = () => finish(true, `duration ${a.duration.toFixed(2)} s`);
        a.onerror = () => finish(false, `error ${a.error?.code ?? '?'} ${a.error?.message ?? ''}`.trim());
        const timer = setTimeout(() => finish(false, 'no metadata within 10 s'), 10_000);
      }));
    }
  }
  return Promise.all(tasks).then((r) => {
    rows = r;
    try { localStorage.setItem(KEY, JSON.stringify(rows)); } catch { /* ignore */ }
    for (const x of r) log(`MIME ${x.file} as ${x.mime}: canPlayType=${x.canPlay}, ${x.loaded ? 'loads' : 'FAILS'} (${x.detail})`, x.loaded ? 'info' : 'warn');
    return r;
  });
}

addReport(30, () => {
  if (!rows.length) return '## MIME probe\n\nNot run.';
  return ['## MIME probe', '', mdTable(['Format', 'File', 'MIME', 'canPlayType', 'Loads', 'Detail'],
    rows.map((r) => [r.format, r.file ?? '', r.mime, r.canPlay, r.loaded ? 'yes' : 'NO', r.detail]))].join('\n');
});
