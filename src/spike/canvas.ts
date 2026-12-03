// Canvas test: convert a phone video in a worker, store it with its poster, and loop it muted
// while audio plays (only while the page is visible). The original stays in memory so colors
// can be compared (HDR → H.264 may look washed out).

import type { CanvasReply, CanvasRequest, VideoInfo } from './canvas-worker.ts';
import { del, done, get, newId, type CanvasRec, type FileRec } from './db.ts';
import { getDb, onLibrary } from './library.ts';
import { clearMarker, error, log, setMarker, warn } from './log.ts';
import { isPlaying, onPlayer } from './player.ts';
import { addReport, mdTable } from './results.ts';
import { button, errText, fmtBytes, fmtMs, fmtNum, h, replace, section } from './ui.ts';

const TARGET = { maxLong: 1280, maxShort: 720, bitrate: 2_000_000 };

let rec: CanvasRec | null = null;
let videoBlob: Blob | null = null;
let posterBlob: Blob | null = null;
let original: File | null = null;
let showOriginal = false;
let inInfo: VideoInfo | null = null;
let outInfo: VideoInfo | null = null;
let lastResult = '';

const video = h('video', { muted: true, playsInline: true, loop: true, preload: 'auto', disableRemotePlayback: true, class: 'canvas-video' });
video.setAttribute('muted', '');
video.setAttribute('playsinline', '');
video.setAttribute('x-webkit-airplay', 'deny');
const posterImg = h('img', { class: 'canvas-poster', alt: 'Poster frame' });
let videoUrl = '';
let posterUrl = '';

function setSources(): void {
  if (videoUrl) URL.revokeObjectURL(videoUrl);
  if (posterUrl) URL.revokeObjectURL(posterUrl);
  const src = showOriginal && original ? original : videoBlob;
  videoUrl = src ? URL.createObjectURL(src) : '';
  posterUrl = posterBlob ? URL.createObjectURL(posterBlob) : '';
  if (videoUrl) video.src = videoUrl;
  else video.removeAttribute('src');
  video.load();
  posterImg.src = posterUrl;
  posterImg.hidden = !posterUrl;
  syncPlayback();
}

/** The canvas runs only while audio plays and the page is visible. */
function syncPlayback(): void {
  const run = !!videoUrl && isPlaying() && document.visibilityState === 'visible';
  if (run && video.paused) video.play().catch((e) => warn(`Canvas video play() failed: ${errText(e)}`));
  else if (!run && !video.paused) video.pause();
}

async function loadStored(): Promise<void> {
  try {
    const db = getDb();
    rec = (await get<CanvasRec>(db, 'kv', 'canvas')) ?? null;
    videoBlob = rec ? (await get<FileRec>(db, 'files', rec.fileId))?.blob ?? null : null;
    posterBlob = rec ? (await get<FileRec>(db, 'files', rec.posterFileId))?.blob ?? null : null;
  } catch (e) {
    error(`Loading the canvas failed: ${errText(e)}`);
  }
  setSources();
  render();
}

async function store(v: Blob, p: Blob, ms: number): Promise<void> {
  const db = getDb();
  const old = rec;
  const next: CanvasRec = {
    fileId: newId(), posterFileId: newId(), width: outInfo!.width, height: outInfo!.height, durationSec: outInfo!.durationSec,
    size: v.size, originalSize: inInfo!.size, originalCodec: inInfo!.codec ?? '?', originalHdr: inInfo!.hdr, ms,
  };
  const t = db.transaction(['files', 'kv'], 'readwrite');
  t.objectStore('files').put({ id: next.fileId, kind: 'canvas', blob: v, size: v.size } satisfies FileRec);
  t.objectStore('files').put({ id: next.posterFileId, kind: 'poster', blob: p, size: p.size } satisfies FileRec);
  t.objectStore('kv').put(next, 'canvas');
  if (old) {
    t.objectStore('files').delete(old.fileId);
    t.objectStore('files').delete(old.posterFileId);
  }
  await done(t);
  rec = next;
}

let worker: Worker | null = null;
let jobSeq = 0;
const statusLine = h('p', { class: 'hint' });
const bar = h('progress', { max: 1, value: 0, hidden: true });
const infoBox = h('div', { class: 'scroll-x' });

function convert(file: File): void {
  original = file;
  showOriginal = false;
  inInfo = null;
  outInfo = null;
  worker ??= new Worker(new URL('./canvas-worker.ts', import.meta.url), { type: 'module' });
  const w = worker;
  const jobId = ++jobSeq;
  log(`Canvas: converting "${file.name}" (${fmtBytes(file.size)}, ${file.type || 'no type'})`);
  setMarker('canvas', `${file.name} (${fmtBytes(file.size)})`);
  statusLine.textContent = 'Reading video…';
  bar.hidden = false;
  bar.value = 0;
  const finish = (): void => {
    clearMarker('canvas');
    bar.hidden = true;
    w.onmessage = null;
    render();
  };
  w.onerror = (e) => {
    error(`Canvas worker crashed: ${e.message}`);
    worker?.terminate();
    worker = null;
    statusLine.textContent = 'Failed (worker crashed).';
    finish();
  };
  w.onmessage = (e: MessageEvent<CanvasReply>) => {
    const d = e.data;
    if (d.jobId !== jobId) return;
    if (d.type === 'info') {
      inInfo = d.info;
      log(`Canvas source: ${describe(d.info)}`);
      statusLine.textContent = 'Compressing… 0%';
      render();
    } else if (d.type === 'progress') {
      bar.value = d.progress;
      statusLine.textContent = `Compressing… ${(d.progress * 100).toFixed(0)}%`;
    } else if (d.type === 'done') {
      outInfo = d.out;
      lastResult = `${fmtBytes(file.size)} → ${fmtBytes(d.video.size)} in ${fmtMs(d.ms)}`;
      log(`Canvas output: ${describe(d.out)} · ${lastResult}`);
      store(d.video, d.poster, d.ms).then(() => {
        videoBlob = d.video;
        posterBlob = d.poster;
        statusLine.textContent = lastResult;
        setSources();
        finish();
      }, (err) => {
        error(`Saving the canvas failed: ${errText(err)}`);
        statusLine.textContent = 'Saving failed.';
        finish();
      });
    } else {
      error(`Canvas conversion failed: ${d.error}`);
      statusLine.textContent = `Failed: ${d.error}`;
      lastResult = `failed: ${d.error}`;
      finish();
    }
  };
  const req: CanvasRequest = { jobId, blob: file, ...TARGET };
  w.postMessage(req);
}

const describe = (i: VideoInfo): string =>
  `${i.codec ?? '?'} ${i.width}×${i.height} rot ${i.rotation}° ${i.hdr ? 'HDR' : 'SDR'} (${i.colorSpace}), ` +
  `${fmtNum(i.durationSec)} s, ${i.bitrate ? `${(i.bitrate / 1e6).toFixed(1)} Mbps` : '? Mbps'}, ${fmtBytes(i.size)}${i.hasAudio ? ', has audio' : ''}`;

const toggle = button('Show: converted', () => {
  if (!original) return;
  showOriginal = !showOriginal;
  log(`Canvas showing ${showOriginal ? 'original' : 'converted'}`);
  setSources();
  render();
});

function render(): void {
  toggle.textContent = `Show: ${showOriginal ? 'original' : 'converted'}`;
  toggle.disabled = !original || !videoBlob;
  const rows: [string, string, string][] = [];
  if (inInfo || outInfo || rec) {
    const a = inInfo;
    const b = outInfo;
    rows.push(
      ['Codec', a?.codec ?? rec?.originalCodec ?? '', b?.codec ?? ''],
      ['Display size', a ? `${a.width}×${a.height}` : '', b ? `${b.width}×${b.height}` : rec ? `${rec.width}×${rec.height}` : ''],
      ['Rotation', a ? `${a.rotation}°` : '', b ? `${b.rotation}°` : ''],
      ['HDR', a ? (a.hdr ? 'yes' : 'no') : rec ? (rec.originalHdr ? 'yes' : 'no') : '', b ? (b.hdr ? 'yes' : 'no') : ''],
      ['Color space', a?.colorSpace ?? '', b?.colorSpace ?? ''],
      ['Duration', a ? `${fmtNum(a.durationSec)} s` : '', b ? `${fmtNum(b.durationSec)} s` : rec ? `${fmtNum(rec.durationSec)} s` : ''],
      ['Bitrate', a?.bitrate ? `${(a.bitrate / 1e6).toFixed(1)} Mbps` : '', b?.bitrate ? `${(b.bitrate / 1e6).toFixed(1)} Mbps` : ''],
      ['Audio track', a ? (a.hasAudio ? 'yes' : 'no') : '', b ? (b.hasAudio ? 'yes' : 'no') : ''],
      ['Size', a ? fmtBytes(a.size) : rec ? fmtBytes(rec.originalSize) : '', b ? fmtBytes(b.size) : rec ? fmtBytes(rec.size) : ''],
    );
  }
  replace(infoBox, rows.length
    ? h('table', null, h('tr', null, h('th', null, ''), h('th', null, 'Original'), h('th', null, 'Converted')),
      ...rows.map((r) => h('tr', null, ...r.map((c) => h('td', null, c)))))
    : h('p', { class: 'hint' }, 'No canvas yet.'));
}

export function initCanvas(): void {
  onPlayer(syncPlayback);
  document.addEventListener('visibilitychange', syncPlayback);
  onLibrary(() => { void loadStored(); });
  video.addEventListener('error', () => error(`Canvas video error ${video.error?.code} ${video.error?.message ?? ''}`));
  void loadStored();
}

export function canvasSection(): HTMLElement {
  const input = h('input', { type: 'file', accept: 'video/*' });
  input.addEventListener('change', () => {
    const f = input.files?.[0];
    input.value = '';
    if (f) convert(f);
  });
  render();
  return section('canvas', 'Canvas',
    h('p', { class: 'hint' }, 'Pick a portrait iPhone clip with sound (HDR if you have one). It loops muted behind the stage while a song plays.'),
    h('div', { class: 'row' },
      button('Pick video', () => input.click(), 'primary'), input,
      toggle,
      button('Remove canvas', () => {
        const old = rec;
        if (!old) return;
        const db = getDb();
        Promise.all([del(db, 'files', old.fileId), del(db, 'files', old.posterFileId), del(db, 'kv', 'canvas')]).then(() => {
          rec = null; videoBlob = null; posterBlob = null; original = null; inInfo = null; outInfo = null;
          log('Canvas removed');
          setSources();
          render();
        }, (e) => error(`Removing the canvas failed: ${errText(e)}`));
      }, 'danger'),
    ),
    statusLine,
    bar,
    h('div', { class: 'stage' }, video, posterImg),
    infoBox,
  );
}

addReport(40, () => {
  if (!inInfo && !rec) return '';
  const rows: string[][] = [];
  if (inInfo) rows.push(['Original', describe(inInfo)]);
  if (outInfo) rows.push(['Converted', describe(outInfo)]);
  else if (rec) rows.push(['Stored', `${rec.width}×${rec.height}, ${fmtBytes(rec.size)} (from ${fmtBytes(rec.originalSize)} ${rec.originalCodec}${rec.originalHdr ? ' HDR' : ''})`]);
  if (lastResult) rows.push(['Result', lastResult]);
  return ['## Canvas', '', mdTable(['', 'Details'], rows)].join('\n');
});

