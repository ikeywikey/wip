// Backup test (DESIGN.md §9). Export slot A to one store-only ZIP (CRCs computed in a worker),
// then save it with a separate tap via the share sheet or a download. Restore goes into slot B
// (a stand-in for a fresh install): read the directory and wip.json, check every reference and
// every CRC first, then write; any failure or cancel deletes slot B so nothing is half-written.

import { buildZip, crc32Update, entryBlob, readZipDirectory, type ZipInput } from '../shared/zip/zip.ts';
import type { CrcReply, CrcRequest } from './crc-worker.ts';
import { DB_NAMES, count, deleteDb, done, getAll, kvEntries, openDb, put, type AnalysisRec, type FileRec, type TrackRec } from './db.ts';
import { closeSlot } from './library.ts';
import { downloadBlob, shareBlob } from './library-view.ts';
import { clearMarker, error, log, setMarker, warn } from './log.ts';
import { addReport, mdTable } from './results.ts';
import { refreshStorage } from './storage.ts';
import { button, errText, fmtBytes, fmtMs, h, section } from './ui.ts';

const FORMAT = 1;

interface Manifest {
  format: number;
  app: string;
  createdAt: number;
  copies: number;
  damaged: string | null;
  tracks: TrackRec[];
  kv: [string, unknown][];
  files: { id: string; kind: FileRec['kind']; size: number; type: string; name: string }[];
  analysis: { trackId: string; name: string }[];
  extra: { of: string; name: string }[];
  /** Slot A totals at export time, to check later that a restore didn't touch slot A. */
  summary: { files: number; bytes: number };
}

const abortError = (): DOMException => new DOMException('Canceled', 'AbortError');
const isAbort = (e: unknown): boolean => (e as DOMException)?.name === 'AbortError';
const enc = new TextEncoder();

// ---------- CRC worker ----------
let crcWorker: Worker | null = null;
let crcSeq = 0;

function crcOf(blob: Blob, onBytes: (n: number) => void, signal: AbortSignal): Promise<number> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) { reject(abortError()); return; }
    crcWorker ??= new Worker(new URL('./crc-worker.ts', import.meta.url), { type: 'module' });
    const w = crcWorker;
    const id = ++crcSeq;
    let reported = 0;
    const cleanup = (): void => {
      w.removeEventListener('message', onMsg);
      w.removeEventListener('error', onErr);
      signal.removeEventListener('abort', onAbort);
    };
    const kill = (): void => { w.terminate(); if (crcWorker === w) crcWorker = null; };
    const onAbort = (): void => { cleanup(); kill(); reject(abortError()); };
    const onErr = (e: ErrorEvent): void => { cleanup(); kill(); reject(new Error(`CRC worker crashed: ${e.message}`)); };
    const onMsg = (e: MessageEvent<CrcReply>): void => {
      const d = e.data;
      if (d.id !== id) return;
      if (d.type === 'progress') { onBytes(d.bytes - reported); reported = d.bytes; return; }
      cleanup();
      if (d.type === 'done') { onBytes(blob.size - reported); resolve(d.crc); }
      else reject(new Error(d.error));
    };
    w.addEventListener('message', onMsg);
    w.addEventListener('error', onErr);
    signal.addEventListener('abort', onAbort);
    const req: CrcRequest = { id, blob };
    w.postMessage(req);
  });
}

// ---------- export ----------
const AUDIO_EXT: Record<string, string> = { wav: 'wav', aiff: 'aif', mp3: 'mp3', m4a: 'm4a', flac: 'flac' };

interface Ready { zip: Blob; name: string; entries: number; ms: number; copies: number; damaged: string | null }
let ready: Ready | null = null;
const REPORT_KEY = 'wip-spike-backup-report';
let reportLines: string[][] = [];
try { reportLines = JSON.parse(localStorage.getItem(REPORT_KEY) ?? '[]') as string[][]; } catch { reportLines = []; }
/** Kept in localStorage so a step that crashes the app still shows up in the report. */
function note(what: string, result: string): void {
  reportLines.push([new Date().toLocaleString(), what, result]);
  try { localStorage.setItem(REPORT_KEY, JSON.stringify(reportLines)); } catch { /* ignore */ }
}

async function exportBackup(copies: number, damage: boolean, signal: AbortSignal, status: (s: string) => void): Promise<Ready> {
  const t0 = performance.now();
  const db = await openDb(DB_NAMES.A);
  let tracks: TrackRec[], files: FileRec[], analysis: AnalysisRec[], kv: [IDBValidKey, unknown][];
  try {
    [tracks, files, analysis, kv] = await Promise.all([
      getAll<TrackRec>(db, 'tracks'), getAll<FileRec>(db, 'files'), getAll<AnalysisRec>(db, 'analysis'), kvEntries(db),
    ]);
  } finally {
    db.close();
  }
  if (!files.length) throw new Error('Slot A is empty: add files first');
  const total = files.reduce((n, f) => n + f.size, 0);
  setMarker('exporting', `${files.length} files, ${fmtBytes(total)}`);
  try {
    let doneBytes = 0;
    const crcs = new Map<string, number>();
    for (const f of files) {
      crcs.set(f.id, await crcOf(f.blob, (n) => {
        doneBytes += n;
        status(`Preparing backup… ${Math.floor((doneBytes / total) * 100)}%`);
      }, signal));
    }
    const formatOf = new Map(tracks.map((t) => [t.fileId, t.format]));
    const ext = (f: FileRec): string => (f.kind === 'canvas' ? 'mp4' : f.kind === 'poster' ? 'jpg' : AUDIO_EXT[formatOf.get(f.id) ?? ''] ?? 'bin');
    const entries: ZipInput[] = [];
    const m: Manifest = {
      format: FORMAT, app: __BUILD__, createdAt: Date.now(), copies, damaged: null, tracks,
      kv: kv.map(([k, v]) => [String(k), v]), files: [], analysis: [], extra: [],
      summary: { files: files.length, bytes: total },
    };
    for (const f of files) {
      const name = `files/${f.id}.${ext(f)}`;
      let blob = f.blob;
      if (damage && !m.damaged && f.kind === 'audio') {
        // Flip one byte in the middle but keep the original CRC: restore must refuse this entry.
        const mid = Math.floor(f.size / 2);
        const b = new Uint8Array(await f.blob.slice(mid, mid + 1).arrayBuffer());
        blob = new Blob([f.blob.slice(0, mid), new Uint8Array([b[0] ^ 0xff]), f.blob.slice(mid + 1)]);
        m.damaged = name;
      }
      m.files.push({ id: f.id, kind: f.kind, size: f.size, type: f.blob.type, name });
      entries.push({ name, blob, crc32: crcs.get(f.id)! });
    }
    for (const a of analysis) {
      const bytes = new Uint8Array(a.blockPower.buffer, a.blockPower.byteOffset, a.blockPower.byteLength);
      const name = `analysis/${a.trackId}.bin`;
      m.analysis.push({ trackId: a.trackId, name });
      entries.push({ name, blob: new Blob([bytes.slice()]), crc32: crc32Update(0, bytes) });
    }
    // Size multiplier: repeat the audio entries (same Blobs, so no extra storage) to reach the real library's size.
    for (let k = 1; k < copies; k++) {
      for (const f of files) {
        if (f.kind !== 'audio') continue;
        const name = `extra/${f.id}-${k}.${ext(f)}`;
        m.extra.push({ of: f.id, name });
        entries.push({ name, blob: f.blob, crc32: crcs.get(f.id)! });
      }
    }
    const json = enc.encode(JSON.stringify(m));
    entries.unshift({ name: 'wip.json', blob: new Blob([json], { type: 'application/json' }), crc32: crc32Update(0, json) });
    const zip = buildZip(entries);
    const d = new Date();
    const date = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    const name = `wip-backup-${date}${copies > 1 ? `-x${copies}` : ''}${m.damaged ? '-damaged' : ''}.zip`;
    return { zip, name, entries: entries.length, ms: performance.now() - t0, copies, damaged: m.damaged };
  } finally {
    clearMarker('exporting');
  }
}

// ---------- restore ----------
async function slotBEmpty(): Promise<boolean> {
  const db = await openDb(DB_NAMES.B);
  try {
    return (await count(db, 'files')) + (await count(db, 'tracks')) + (await count(db, 'kv')) === 0;
  } finally {
    db.close();
  }
}

export async function clearSlotB(): Promise<void> {
  await closeSlot('B');
  await deleteDb(DB_NAMES.B);
  log('Slot B cleared');
  void refreshStorage();
}

async function restore(file: File, signal: AbortSignal, status: (s: string) => void): Promise<string> {
  const t0 = performance.now();
  await closeSlot('B');
  if (!(await slotBEmpty())) throw new Error('Slot B is not empty. Tap "Clear slot B" first.');

  status('Reading backup…');
  const entries = await readZipDirectory(file);
  const byName = new Map(entries.map((e) => [e.name, e]));
  const jsonEntry = byName.get('wip.json');
  if (!jsonEntry) throw new Error('Not a wip backup (no wip.json)');
  const m = JSON.parse(await (await entryBlob(file, jsonEntry)).text()) as Manifest;
  if (m.format !== FORMAT) throw new Error(`Unknown backup format ${m.format}`);
  for (const f of [...m.files, ...m.analysis, ...m.extra]) if (!byName.has(f.name)) throw new Error(`Backup is missing ${f.name}`);
  const fileIds = new Set(m.files.map((f) => f.id));
  for (const t of m.tracks) if (!fileIds.has(t.fileId)) throw new Error(`Track "${t.title}" points to a missing file`);
  log(`Backup ${file.name}: ${entries.length} entries, ${m.tracks.length} tracks, ${m.files.length} files, ${m.extra.length} extra copies, made by ${m.app}`);

  // Check every entry before writing anything.
  const total = entries.reduce((n, e) => n + e.size, 0);
  let checked = 0;
  for (const e of entries) {
    const blob = await entryBlob(file, e);
    const crc = await crcOf(blob, (n) => {
      checked += n;
      status(`Checking backup… ${Math.floor((checked / total) * 100)}%`);
    }, signal);
    if (crc !== e.crc32) throw new Error(`Backup damaged: ${e.name}. Nothing was restored.`);
  }
  const checkMs = performance.now() - t0;
  log(`All ${entries.length} entries passed the CRC check in ${fmtMs(checkMs)}`);

  setMarker('restoring', `${file.name} (${fmtBytes(file.size)})`);
  const db = await openDb(DB_NAMES.B);
  try {
    const n = m.files.length + m.extra.length;
    let i = 0;
    for (const f of m.files) {
      if (signal.aborted) throw abortError();
      status(`Restoring file ${++i} of ${n}`);
      const blob = await entryBlob(file, byName.get(f.name)!, f.type);
      await put(db, 'files', { id: f.id, kind: f.kind, blob, size: f.size } satisfies FileRec);
    }
    for (const x of m.extra) {
      if (signal.aborted) throw abortError();
      status(`Restoring file ${++i} of ${n}`);
      const e = byName.get(x.name)!;
      await put(db, 'files', { id: x.name, kind: 'copy', blob: await entryBlob(file, e), size: e.size } satisfies FileRec);
    }
    if (signal.aborted) throw abortError();
    // Read everything first: awaiting anything else inside a transaction would let it commit early.
    const analysis: AnalysisRec[] = [];
    for (const a of m.analysis) {
      const buf = await (await entryBlob(file, byName.get(a.name)!)).arrayBuffer();
      analysis.push({ trackId: a.trackId, blockPower: new Float32Array(buf) });
    }
    const t = db.transaction(['tracks', 'kv', 'analysis'], 'readwrite');
    for (const tr of m.tracks) t.objectStore('tracks').put(tr);
    for (const [k, v] of m.kv) t.objectStore('kv').put(v, k);
    for (const a of analysis) t.objectStore('analysis').put(a);
    await done(t);
  } catch (e) {
    db.close();
    await deleteDb(DB_NAMES.B);
    log('Slot B deleted after the failed restore: nothing was left half-written');
    throw e;
  } finally {
    clearMarker('restoring');
  }
  db.close();

  // Slot A untouched?
  const a = await openDb(DB_NAMES.A);
  let aFiles: FileRec[];
  try { aFiles = await getAll<FileRec>(a, 'files'); } finally { a.close(); }
  const aBytes = aFiles.reduce((s, f) => s + f.size, 0);
  const same = aFiles.length === m.summary.files && aBytes === m.summary.bytes;
  const aNote = same ? 'slot A unchanged' : `slot A differs from export time (${aFiles.length} files, ${fmtBytes(aBytes)} vs ${m.summary.files}, ${fmtBytes(m.summary.bytes)})`;
  const s = `restored ${m.tracks.length} tracks, ${m.files.length + m.extra.length} files, ${fmtBytes(file.size)} in ${fmtMs(performance.now() - t0)} (check ${fmtMs(checkMs)}); ${aNote}`;
  log(`Restore complete: ${s}`);
  if (!same) warn(aNote);
  return s;
}

// ---------- UI ----------
export function backupSection(): HTMLElement {
  const copiesSel = h('select', null, ...[1, 2, 5, 10, 20, 50].map((k) => h('option', { value: k }, `Size ×${k}`)));
  const damageBox = h('input', { type: 'checkbox' });
  const exportStatus = h('p', { class: 'hint num' });
  const saveRow = h('div', { class: 'row', hidden: true });
  const restoreStatus = h('p', { class: 'hint num' });
  const picker = h('input', { type: 'file', accept: '.zip,application/zip' });
  let busy: AbortController | null = null;
  const cancelBtn = button('Cancel', () => busy?.abort(), 'danger');
  cancelBtn.hidden = true;

  const setBusy = (c: AbortController | null): void => {
    busy = c;
    cancelBtn.hidden = !c;
    exportBtn.disabled = !!c;
    restoreBtn.disabled = !!c;
  };

  const exportBtn = button('Prepare backup', () => {
    const c = new AbortController();
    setBusy(c);
    ready = null;
    saveRow.hidden = true;
    exportStatus.textContent = 'Preparing backup… 0%';
    const copies = Number(copiesSel.value);
    exportBackup(copies, damageBox.checked, c.signal, (s) => { exportStatus.textContent = s; }).then((r) => {
      ready = r;
      const s = `Backup ready · ${fmtBytes(r.zip.size)} · ${r.entries} entries · ${fmtMs(r.ms)}${r.damaged ? ` · damaged: ${r.damaged}` : ''}`;
      exportStatus.textContent = s;
      log(`${s} (${r.name})`);
      note(`Export ×${copies}${r.damaged ? ' (damaged)' : ''}`, `${fmtBytes(r.zip.size)}, ${r.entries} entries, ${fmtMs(r.ms)}`);
      saveRow.hidden = false;
    }, (e) => {
      exportStatus.textContent = isAbort(e) ? 'Canceled.' : `Failed: ${errText(e)}`;
      if (isAbort(e)) log('Export canceled');
      else { error(`Export failed: ${errText(e)}`); note('Export', `failed: ${errText(e)}`); }
    }).finally(() => setBusy(null));
  }, 'primary');

  saveRow.append(
    button('Save via share sheet', () => {
      if (!ready) return;
      const r = ready;
      void shareBlob(r.zip, r.name, 'application/zip').then((s) => note(`Save ${fmtBytes(r.zip.size)} via share sheet`, s));
    }),
    button('Save via download', () => {
      if (!ready) return;
      downloadBlob(ready.zip, ready.name);
      note(`Save ${fmtBytes(ready.zip.size)} via download`, 'download started (check Files → Downloads)');
    }),
  );

  picker.addEventListener('change', () => {
    const f = picker.files?.[0];
    picker.value = '';
    if (!f) return;
    log(`Restore picked "${f.name}" (${fmtBytes(f.size)})`);
    const c = new AbortController();
    setBusy(c);
    restoreStatus.textContent = 'Reading backup…';
    restore(f, c.signal, (s) => { restoreStatus.textContent = s; }).then((s) => {
      restoreStatus.textContent = `Done: ${s}. Switch the Library to slot B to play it.`;
      note(`Restore ${f.name}`, s);
    }, (e) => {
      const msg = isAbort(e) ? 'Canceled. Slot B left empty.' : `Failed: ${errText(e)}`;
      restoreStatus.textContent = msg;
      if (isAbort(e)) log('Restore canceled');
      else error(`Restore failed: ${errText(e)}`);
      note(`Restore ${f.name}`, msg);
    }).finally(() => { setBusy(null); void refreshStorage(); });
  });
  const restoreBtn = button('Restore into slot B', () => picker.click(), 'primary');

  return section('backup', 'Backup',
    h('h3', null, 'Export slot A'),
    h('p', { class: 'hint' }, 'Size ×N repeats the audio inside the ZIP (no extra storage) so the backup can match your real library size.'),
    h('div', { class: 'row' }, copiesSel, h('label', { class: 'row' }, damageBox, 'Damage one entry (restore test)')),
    h('div', { class: 'row' }, exportBtn, cancelBtn),
    exportStatus,
    saveRow,
    h('h3', null, 'Restore into slot B'),
    h('p', { class: 'hint' }, 'Slot B stands in for a fresh install. Everything is checked before anything is written.'),
    h('div', { class: 'row' }, restoreBtn, picker, button('Clear slot B', () => {
      clearSlotB().then(() => { restoreStatus.textContent = 'Slot B is empty.'; }, (e) => error(`Clearing slot B failed: ${errText(e)}`));
    }, 'danger')),
    restoreStatus,
  );
}

/** A restore that didn't finish (app killed) leaves a marker: wipe slot B at the next launch. */
export async function recoverInterruptedRestore(markers: { name: string }[]): Promise<void> {
  if (!markers.some((m) => m.name === 'restoring')) return;
  await deleteDb(DB_NAMES.B);
  warn('The last restore did not finish: slot B was wiped');
  note('Restore', 'interrupted (app closed or reloaded); slot B wiped at the next launch');
}

addReport(60, () => (reportLines.length ? ['## Backup', '', mdTable(['Time', 'Step', 'Result'], reportLines)].join('\n') : ''));
