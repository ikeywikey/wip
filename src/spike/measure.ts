// Measurement queue: one job at a time in the worker; ALAC falls back to decodeAudioData on
// the main thread (decoded at the file's own sample rate, so nothing is resampled).
// A crash marker is set during each job: if iOS reloads the app, the next launch says which file did it.

import { LoudnessMeter } from '../shared/loudness/meter.ts';
import { DB_NAMES, put, type Measure } from './db.ts';
import { onImported } from './import.ts';
import { findItem, getDb, getItems, getSlot, onLibrary, saveTrack, type Item } from './library.ts';
import { clearMarker, error, log, setMarker } from './log.ts';
import type { MeasureReply, MeasureRequest } from './measure-worker.ts';
import { refreshGain } from './player.ts';
import { button, errText, fmtBytes, fmtMs, fmtNum, h, replace, section } from './ui.ts';

interface Outcome { measure: Measure; blockPower: Float32Array | null }

const queue: string[] = [];
let running: Item | null = null;
let progress = 0;
let worker: Worker | null = null;
let jobSeq = 0;
const subs = new Set<() => void>();
const emit = (): void => { for (const s of subs) s(); };

function getWorker(): Worker {
  if (!worker) {
    worker = new Worker(new URL('./measure-worker.ts', import.meta.url), { type: 'module' });
    log('Measurement worker started');
  }
  return worker;
}

export function enqueue(ids: string[]): void {
  for (const id of ids) if (!queue.includes(id) && running?.track.id !== id) queue.push(id);
  emit();
  void pump();
}

const failed = (msg: string, decodePath: string, ms: number): Outcome => ({
  measure: {
    status: 'failed', decodePath, ms, error: msg, integratedLufs: null, momentaryMaxLufs: null, shortTermMaxLufs: null,
    samplePeakDbfs: null, truePeakDbtp: null, durationSec: 0, sampleRate: 0, channels: 0, codec: '', measuredAt: Date.now(),
  },
  blockPower: null,
});

async function pump(): Promise<void> {
  if (running || !queue.length) return;
  const id = queue.shift()!;
  const it = findItem(id);
  if (!it) { void pump(); return; }
  running = it;
  progress = 0;
  emit();
  const slot = getSlot();
  setMarker('measuring', `${it.track.fileName} (${fmtBytes(it.track.size)})`);
  try {
    const out = await measureOne(it);
    // Discard late results: the track was deleted or the slot switched meanwhile.
    const still = findItem(id);
    if (!still || getSlot() !== slot) {
      log(`Measurement of "${it.track.title}" discarded (track gone or slot changed)`);
    } else {
      await saveTrack({ ...still.track, measure: out.measure });
      if (out.blockPower) await put(getDb(), 'analysis', { trackId: id, blockPower: out.blockPower });
      const m = out.measure;
      if (m.status === 'done') {
        log(`Measured "${it.track.title}": I ${fmtNum(m.integratedLufs, 2)} LUFS, TP ${fmtNum(m.truePeakDbtp, 2)} dBTP, SP ${fmtNum(m.samplePeakDbfs, 2)}, ` +
          `M ${fmtNum(m.momentaryMaxLufs, 2)}, S ${fmtNum(m.shortTermMaxLufs, 2)} · ${m.decodePath} · ${fmtMs(m.ms)}`);
      } else {
        error(`Measuring "${it.track.title}" failed (${m.decodePath}): ${m.error}`);
      }
      refreshGain();
    }
  } catch (e) {
    error(`Measuring "${it.track.title}" failed: ${errText(e)}`);
  } finally {
    clearMarker('measuring');
    running = null;
    emit();
    void pump();
  }
}

function measureOne(it: Item): Promise<Outcome> {
  return new Promise((resolve) => {
    const w = getWorker();
    const jobId = ++jobSeq;
    const t0 = performance.now();
    const cleanup = (): void => {
      w.removeEventListener('message', onMsg);
      w.removeEventListener('error', onErr);
    };
    const onMsg = (e: MessageEvent<MeasureReply>): void => {
      const d = e.data;
      if (d.jobId !== jobId) return;
      if (d.type === 'progress') { progress = d.progress; emit(); return; }
      cleanup();
      if (d.type === 'done') {
        const v = d.values;
        resolve({
          measure: {
            status: 'done', decodePath: d.info.decodePath, ms: d.ms, codec: d.info.codec,
            integratedLufs: v.integratedLufs, momentaryMaxLufs: v.momentaryMaxLufs, shortTermMaxLufs: v.shortTermMaxLufs,
            samplePeakDbfs: v.samplePeakDbfs, truePeakDbtp: v.truePeakDbtp,
            durationSec: d.info.durationSec, sampleRate: d.info.sampleRate, channels: d.info.channels, measuredAt: Date.now(),
          },
          blockPower: d.blockPower,
        });
      } else if (d.type === 'fallback') {
        log(`"${it.track.title}": ${d.reason} → decodeAudioData on the main thread`);
        decodeFallback(it, d.sampleRate, d.channels, d.codec).then(resolve, (err) => resolve(failed(errText(err), 'decodeAudioData', performance.now() - t0)));
      } else {
        resolve(failed(d.error, 'worker', performance.now() - t0));
      }
    };
    const onErr = (e: ErrorEvent): void => {
      cleanup();
      w.terminate();
      worker = null;
      resolve(failed(`Worker crashed: ${e.message || 'unknown error'}`, 'worker', performance.now() - t0));
    };
    w.addEventListener('message', onMsg);
    w.addEventListener('error', onErr);
    const req: MeasureRequest = { jobId, dbName: DB_NAMES[getSlot()], trackId: it.track.id };
    w.postMessage(req);
  });
}

async function decodeFallback(it: Item, sampleRate: number | null, channels: number | null, codec: string | null): Promise<Outcome> {
  const t0 = performance.now();
  setMarker('decoding', `${it.track.fileName} (${fmtBytes(it.track.size)})`);
  try {
    const buf = await it.blob.arrayBuffer();
    const ctx = new OfflineAudioContext(channels ?? 2, 1, sampleRate ?? 48000);
    const audio = await ctx.decodeAudioData(buf);
    const decodeMs = performance.now() - t0;
    log(`decodeAudioData: ${fmtBytes(it.track.size)} → ${audio.numberOfChannels} ch × ${audio.length} frames at ${audio.sampleRate} Hz ` +
      `(${fmtBytes(audio.length * audio.numberOfChannels * 4)} decoded) in ${fmtMs(decodeMs)}`);
    const meter = new LoudnessMeter(audio.sampleRate, audio.numberOfChannels);
    const chans = Array.from({ length: audio.numberOfChannels }, (_, c) => audio.getChannelData(c));
    const step = audio.sampleRate * 2;
    for (let i = 0; i < audio.length; i += step) {
      const n = Math.min(step, audio.length - i);
      meter.push(chans.map((c) => c.subarray(i, i + n)), n);
      progress = i / audio.length;
      emit();
      await new Promise((r) => setTimeout(r, 0));
    }
    const { blockPower, ...v } = meter.finish();
    return {
      measure: {
        status: 'done', decodePath: 'decodeAudioData', ms: performance.now() - t0, codec: codec ?? 'alac',
        integratedLufs: v.integratedLufs, momentaryMaxLufs: v.momentaryMaxLufs, shortTermMaxLufs: v.shortTermMaxLufs,
        samplePeakDbfs: v.samplePeakDbfs, truePeakDbtp: v.truePeakDbtp,
        durationSec: v.frames / v.sampleRate, sampleRate: v.sampleRate, channels: v.channels, measuredAt: Date.now(),
      },
      blockPower,
    };
  } finally {
    clearMarker('decoding');
  }
}

export function initMeasure(): void {
  onImported((ids) => enqueue(ids));
  onLibrary(() => {
    // Drop queued jobs for tracks that are gone.
    for (let i = queue.length - 1; i >= 0; i--) if (!findItem(queue[i])) queue.splice(i, 1);
  });
}

export function measureSection(): HTMLElement {
  const statusLine = h('p', { class: 'hint num' });
  const bar = h('progress', { max: 1, value: 0 });
  const table = h('div', { class: 'scroll-x' });

  const render = (): void => {
    if (running) {
      statusLine.textContent = `Measuring "${running.track.title}" ${(progress * 100).toFixed(0)}%${queue.length ? ` · ${queue.length} waiting` : ''}`;
      bar.value = progress;
      bar.hidden = false;
    } else {
      statusLine.textContent = queue.length ? `${queue.length} waiting` : 'Idle';
      bar.hidden = true;
    }
  };
  const renderTable = (): void => {
    replace(table, h('table', null,
      h('tr', null, ...['File', 'Path', 'Time', 'I', 'TP', 'SP', 'M', 'S', ''].map((x) => h('th', null, x))),
      ...getItems().map((it) => {
        const m = it.track.measure;
        const ok = m?.status === 'done';
        return h('tr', null,
          h('td', null, it.track.title),
          h('td', { class: m?.status === 'failed' ? 'bad' : '' }, m ? (m.status === 'failed' ? `${m.decodePath}: ${m.error}` : m.decodePath) : '—'),
          h('td', { class: 'num' }, m ? fmtMs(m.ms) : ''),
          ...[m?.integratedLufs, m?.truePeakDbtp, m?.samplePeakDbfs, m?.momentaryMaxLufs, m?.shortTermMaxLufs]
            .map((v) => h('td', { class: 'num' }, ok ? fmtNum(v, 2) : '')),
          h('td', null, button('Measure', () => enqueue([it.track.id]))),
        );
      }),
    ));
  };
  subs.add(render);
  subs.add(() => { if (!running) renderTable(); });
  onLibrary(renderTable);
  render();
  renderTable();

  return section('measure', 'Measurement',
    h('p', { class: 'hint' }, 'New files are measured automatically, one at a time. If the app reloads during a file, the log says which one at the next launch.'),
    statusLine,
    bar,
    h('div', { class: 'row' },
      button('Measure unmeasured', () => enqueue(getItems().filter((i) => !i.track.measure).map((i) => i.track.id))),
      button('Re-measure all', () => enqueue(getItems().map((i) => i.track.id))),
    ),
    table,
  );
}
