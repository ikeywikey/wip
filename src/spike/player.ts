// Phase 0 player (DESIGN.md §5). Two modes, switched only by the user:
//   Original          — a plain <audio> element, never connected to Web Audio.
//   Loudness preview  — <audio> → MediaElementSource → Gain → limiter worklet → output.
// Every switch builds a new element at the same position and play/pause state.
// Elements (and the audio context) are only ever created inside a tap.

import { dbToGain, preset as presetById, trackGainDb, type PresetId } from '../shared/loudness/presets.ts';
import { findItem, getItems, getSlot, onLibrary, type Item } from './library.ts';
import { error, log, warn } from './log.ts';
import { errText } from './ui.ts';
import limiterUrl from './limiter-worklet.ts?worker&url';

export type Mode = 'original' | 'preview';
export type Status = 'idle' | 'starting' | 'playing' | 'paused' | 'failed';
export type ArtworkSource = 'blob' | 'data' | 'file';
type WorkletState = 'none' | 'loading' | 'slow' | 'ready' | 'failed';

interface Saved { trackId: string | null; positionSec: number; mode: Mode; preset: PresetId; artwork: ArtworkSource }
const KEY = 'wip-spike-playback';
const ARTIST = 'ikewyd';

let saved: Saved = { trackId: null, positionSec: 0, mode: 'original', preset: 'spotify-normal', artwork: 'blob' };
try { saved = { ...saved, ...(JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<Saved>) }; } catch { /* ignore */ }

let mode: Mode = saved.mode;
let presetId: PresetId = saved.preset;
let artworkSource: ArtworkSource = saved.artwork;
let currentId: string | null = saved.trackId;
/** Where the next element for the current track starts (restored position, or a seek with no element). */
let resumeAt = saved.positionSec;
let abOff = false;

let el: HTMLAudioElement | null = null;
let elMode: Mode | null = null;
let elTrackId: string | null = null;
let elEvents: AbortController | null = null;
let pendingSeek: number | null = null;
let status: Status = 'idle';
let failReason = '';
let startTimer = 0;
let tapAt = 0;

let ctx: AudioContext | null = null;
let gainNode: GainNode | null = null;
let limiterNode: AudioWorkletNode | null = null;
let sourceNode: MediaElementAudioSourceNode | null = null;
let outputTarget: AudioNode | null = null;
let worklet: WorkletState = 'none';
let limiterMinGain = 1;

let lastSlot = getSlot();
const urls = new Map<string, string>();
const art = new Map<string, { data: string; blob: string | null }>();
const subs = new Set<() => void>();
const emit = (): void => { for (const s of subs) s(); };

export function onPlayer(fn: () => void): void {
  subs.add(fn);
}

function current(): Item | undefined {
  let it = findItem(currentId);
  if (!it && getItems().length) {
    it = getItems()[0];
    currentId = it.track.id;
    resumeAt = 0;
  }
  return it;
}

function urlFor(it: Item): string {
  let u = urls.get(it.track.id);
  if (!u) {
    u = URL.createObjectURL(it.blob);
    urls.set(it.track.id, u);
  }
  return u;
}

// ---------- artwork (generated, so there is always something to show) ----------
function makeArt(it: Item, index: number): void {
  if (art.has(it.track.id)) return;
  const c = document.createElement('canvas');
  c.width = c.height = 512;
  const g = c.getContext('2d')!;
  const hue = (index * 137 + 150) % 360;
  const grad = g.createLinearGradient(0, 0, 512, 512);
  grad.addColorStop(0, `hsl(${hue} 70% 45%)`);
  grad.addColorStop(1, `hsl(${(hue + 60) % 360} 70% 18%)`);
  g.fillStyle = grad;
  g.fillRect(0, 0, 512, 512);
  g.fillStyle = '#fff';
  g.font = 'bold 120px system-ui, sans-serif';
  g.fillText(String(index + 1), 36, 150);
  g.font = 'bold 40px system-ui, sans-serif';
  const title = it.track.title.length > 22 ? `${it.track.title.slice(0, 21)}…` : it.track.title;
  g.fillText(title, 36, 440);
  g.font = '28px system-ui, sans-serif';
  g.fillText('wip test', 36, 480);
  const entry = { data: c.toDataURL('image/png'), blob: null as string | null };
  art.set(it.track.id, entry);
  c.toBlob((b) => {
    if (!b) return;
    entry.blob = URL.createObjectURL(b);
    if (it.track.id === currentId) updateMetadata();
  }, 'image/png');
}

function artworkUrl(it: Item): string {
  if (artworkSource === 'file') return new URL('icons/icon-512.png', location.href).href;
  const a = art.get(it.track.id);
  if (!a) return new URL('icons/icon-512.png', location.href).href;
  return artworkSource === 'data' ? a.data : (a.blob ?? a.data);
}

// ---------- Media Session ----------
function updateMetadata(): void {
  if (!('mediaSession' in navigator)) return;
  const it = current();
  try {
    navigator.mediaSession.metadata = it
      ? new MediaMetadata({ title: it.track.title, artist: ARTIST, album: 'wip test', artwork: [{ src: artworkUrl(it), sizes: '512x512', type: 'image/png' }] })
      : null;
  } catch (e) {
    error(`MediaMetadata failed: ${errText(e)}`);
  }
}

function positionState(): void {
  const ms = navigator.mediaSession;
  if (!el || !ms || !('setPositionState' in ms)) return;
  const d = el.duration;
  if (!isFinite(d) || d <= 0) return;
  try {
    ms.setPositionState({ duration: d, playbackRate: el.playbackRate || 1, position: Math.min(Math.max(0, el.currentTime), d) });
  } catch (e) {
    warn(`setPositionState failed: ${errText(e)}`);
  }
}

function setupMediaSession(): void {
  if (!('mediaSession' in navigator)) {
    warn('Media Session API not available');
    return;
  }
  const ms = navigator.mediaSession;
  const set = (action: MediaSessionAction, handler: MediaSessionActionHandler | null): void => {
    try { ms.setActionHandler(action, handler); } catch (e) { warn(`setActionHandler(${action}) failed: ${errText(e)}`); }
  };
  set('play', () => { log('Remote: play'); play(); });
  set('pause', () => { log('Remote: pause'); pause(); });
  set('previoustrack', () => { log('Remote: previous'); prev(); });
  set('nexttrack', () => { log('Remote: next'); next(); });
  set('seekto', (d) => { log(`Remote: seekto ${d.seekTime?.toFixed(2)}`); if (d.seekTime != null) seek(d.seekTime); });
  // No seek-forward/back handlers, so iOS shows track-skip buttons (DESIGN.md §5.5).
  set('seekbackward', null);
  set('seekforward', null);
}

// ---------- audio context and limiter ----------
function closeContext(): void {
  if (!ctx) return;
  const old = ctx;
  ctx = null;
  gainNode = null;
  limiterNode = null;
  outputTarget = null;
  worklet = 'none';
  old.close().then(() => log('Old AudioContext closed'), (e) => warn(`AudioContext.close() failed: ${errText(e)}`));
}

/** Create or resume the context. Call inside a tap. */
function ensureContext(): AudioContext {
  if (!ctx || ctx.state === 'closed') {
    const c = new AudioContext({ latencyHint: 'playback' });
    ctx = c;
    log(`AudioContext created: ${c.sampleRate} Hz, state ${c.state}, baseLatency ${(c.baseLatency * 1000).toFixed(1)} ms`);
    c.addEventListener('statechange', () => log(`AudioContext state → ${c.state}`));
    gainNode = c.createGain();
    limiterNode = null;
    outputTarget = null;
    loadWorklet(c);
  }
  resumeContext(ctx);
  return ctx;
}

function resumeContext(c: AudioContext): void {
  if (c.state === 'running') return;
  const t0 = performance.now();
  const from = c.state;
  let settled = false;
  c.resume().then(
    () => { settled = true; log(`resume() from ${from} resolved in ${(performance.now() - t0).toFixed(0)} ms → ${c.state}`); },
    (e) => { settled = true; if (ctx === c) fail(`AudioContext.resume() rejected: ${errText(e)}`); },
  );
  setTimeout(() => { if (!settled && ctx === c) fail(`AudioContext.resume() from ${from} did not resolve within 1 s`); }, 1000);
}

function loadWorklet(c: AudioContext): void {
  worklet = 'loading';
  const t0 = performance.now();
  const timer = setTimeout(() => {
    if (ctx !== c || worklet !== 'loading') return;
    worklet = 'slow';
    warn('Limiter worklet still loading after 3 s: playing without it for now');
    connectOutput();
    emit();
  }, 3000);
  c.audioWorklet.addModule(limiterUrl).then(() => {
    clearTimeout(timer);
    if (ctx !== c) return;
    const node = new AudioWorkletNode(c, 'wip-limiter', {
      numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [2],
      channelCount: 2, channelCountMode: 'explicit', channelInterpretation: 'speakers',
    });
    node.port.onmessage = (e: MessageEvent) => {
      const d = e.data as { minGain?: number; ready?: boolean; latency?: number; sampleRate?: number };
      if (typeof d.minGain === 'number') limiterMinGain = d.minGain;
      else if (d.ready) log(`Limiter running: ${d.latency} frames lookahead at ${d.sampleRate} Hz`);
    };
    node.connect(c.destination);
    const late = worklet === 'slow';
    limiterNode = node;
    worklet = 'ready';
    log(`Limiter worklet loaded in ${(performance.now() - t0).toFixed(0)} ms${late ? ' (late: spliced in now)' : ''}`);
    connectOutput();
    applyGain();
  }, (e) => {
    clearTimeout(timer);
    if (ctx !== c) return;
    worklet = 'failed';
    error(`Limiter worklet failed to load: ${errText(e)}. Spotify Loud would be disabled.`);
    connectOutput();
    emit();
  });
}

/** Gain → limiter → output once the limiter is ready. While it loads the output stays silent (the "short gap"). */
function connectOutput(): void {
  if (!ctx || !gainNode) return;
  const target: AudioNode | null = limiterNode ?? (worklet === 'loading' ? null : ctx.destination);
  if (!target || target === outputTarget) return;
  gainNode.disconnect();
  gainNode.connect(target);
  outputTarget = target;
  log(`Preview output connected ${limiterNode ? 'through the limiter' : 'WITHOUT the limiter'}`);
}

export function requestedGainDb(it: Item | undefined = current()): number {
  if (abOff) return 0;
  const m = it?.track.measure;
  return trackGainDb(presetId, m?.integratedLufs ?? null, m?.truePeakDbtp ?? null);
}

function applyGain(instant = false): void {
  if (!ctx || !gainNode) return;
  const g = dbToGain(requestedGainDb());
  if (instant) {
    gainNode.gain.cancelScheduledValues(0);
    gainNode.gain.value = g;
  } else {
    gainNode.gain.setTargetAtTime(g, ctx.currentTime, 0.01);
  }
  const limit = !abOff && presetById(presetId).limiter;
  limiterNode?.port.postMessage({ ceilingDb: limit ? -1 : null });
  emit();
}

// ---------- elements ----------
const EVENTS_LOGGED = ['loadedmetadata', 'canplay', 'waiting', 'stalled', 'emptied', 'seeked', 'abort'];

function attach(a: HTMLAudioElement): void {
  elEvents?.abort();
  elEvents = new AbortController();
  const opt = { signal: elEvents.signal };
  const tag = (): string => `[${elMode}] "${findItem(elTrackId)?.track.title ?? '?'}" @${a.currentTime.toFixed(2)}`;
  for (const ev of EVENTS_LOGGED) a.addEventListener(ev, () => log(`audio ${ev} ${tag()}`), opt);
  a.addEventListener('loadedmetadata', () => {
    if (pendingSeek !== null) {
      if (Math.abs(a.currentTime - pendingSeek) > 0.25) {
        log(`Seek set before metadata did not stick (at ${a.currentTime.toFixed(2)}); seeking to ${pendingSeek.toFixed(2)} now`);
        a.currentTime = pendingSeek;
      } else {
        log('Seek set before metadata stuck');
      }
      pendingSeek = null;
    }
    positionState();
    emit();
  }, opt);
  a.addEventListener('durationchange', positionState, opt);
  a.addEventListener('play', () => {
    log(`audio play ${tag()}`);
    if ('mediaSession' in navigator) navigator.mediaSession.playbackState = 'playing';
    positionState();
  }, opt);
  a.addEventListener('playing', () => {
    status = 'playing';
    log(`audio playing ${tag()}${tapAt ? ` · ${(performance.now() - tapAt).toFixed(0)} ms after the tap` : ''}`);
    tapAt = 0;
    positionState();
    emit();
  }, opt);
  a.addEventListener('pause', () => {
    if (status !== 'failed') status = 'paused';
    log(`audio pause ${tag()}`);
    if ('mediaSession' in navigator) navigator.mediaSession.playbackState = 'paused';
    positionState();
    save();
    emit();
  }, opt);
  a.addEventListener('ended', () => {
    log(`audio ended ${tag()} → next`);
    // Set the next source and play() in this same handler: needed for auto-advance while locked.
    go(1, true);
  }, opt);
  a.addEventListener('error', () => {
    const e = a.error;
    if (!e) return;
    fail(`Media error ${e.code}${e.message ? `: ${e.message}` : ''}`);
  }, opt);
}

function teardownElement(): void {
  clearTimeout(startTimer);
  if (!el) return;
  const a = el;
  el = null;
  elMode = null;
  elTrackId = null;
  elEvents?.abort();
  elEvents = null;
  a.pause();
  if (sourceNode) {
    sourceNode.disconnect();
    sourceNode = null;
  }
  a.removeAttribute('src');
  a.load();
}

function loadInto(a: HTMLAudioElement, it: Item, at: number): void {
  a.src = urlFor(it);
  elTrackId = it.track.id;
  pendingSeek = at > 0 ? at : null;
  if (at > 0) {
    try { a.currentTime = at; } catch (e) { log(`Seek before metadata threw: ${errText(e)}`); }
  }
  if (mode === 'preview') applyGain(!(el && !el.paused));
  updateMetadata();
}

/** A new element for the current mode. Call inside a tap. */
function buildElement(it: Item, at: number): void {
  teardownElement();
  const a = new Audio();
  a.preload = 'auto';
  el = a;
  elMode = mode;
  attach(a);
  if (mode === 'preview') {
    const c = ensureContext();
    sourceNode = c.createMediaElementSource(a);
    sourceNode.connect(gainNode!);
    connectOutput();
  }
  loadInto(a, it, at);
  log(`New ${mode} element for "${it.track.title}" at ${at.toFixed(2)} s`);
}

function startElement(): void {
  const a = el;
  if (!a) return;
  status = 'starting';
  failReason = '';
  emit();
  const t0 = a.currentTime;
  let p: Promise<void>;
  try {
    p = a.play();
  } catch (e) {
    fail(`play() threw ${errText(e)}`);
    return;
  }
  p.then(
    () => { if (el === a) log('play() resolved'); },
    (e: unknown) => {
      if (el !== a) return;
      if ((e as DOMException)?.name === 'AbortError') warn(`play() interrupted: ${errText(e)}`);
      else fail(`play() rejected: ${errText(e)}`);
    },
  );
  clearTimeout(startTimer);
  startTimer = window.setTimeout(() => {
    if (el !== a || a.paused || status === 'failed') return;
    if (a.currentTime === t0) fail('currentTime did not move within 2 s');
    else if (mode === 'preview' && ctx && ctx.state !== 'running') fail(`AudioContext is "${ctx.state}" 2 s after play`);
    else log(`Start check OK (${mode})`);
  }, 2000);
}

function fail(reason: string): void {
  clearTimeout(startTimer);
  if (status === 'failed') return;
  status = 'failed';
  failReason = reason;
  error(`Playback failed: ${reason} → "Tap to retry"`);
  emit();
}

// ---------- public controls (call these from taps) ----------
export function play(): void {
  tapAt = performance.now();
  const it = current();
  if (!it) { warn('Nothing to play: add files first'); return; }
  const retry = status === 'failed' || !!el?.error;
  if (!el || retry || elMode !== mode) {
    const at = el && elTrackId === it.track.id ? el.currentTime : resumeAt;
    if (retry) log(`Retry: fresh element${mode === 'preview' ? ' and audio context' : ''} (was: ${failReason || 'media error'})`);
    teardownElement();
    if (retry && mode === 'preview') closeContext();
    buildElement(it, at);
  } else {
    if (elTrackId !== it.track.id) loadInto(el, it, resumeAt);
    // Resume a suspended or interrupted context inside the tap.
    if (mode === 'preview') ensureContext();
  }
  startElement();
}

export function pause(): void {
  el?.pause();
}

export function togglePlay(): void {
  if (el && !el.paused) pause();
  else play();
}

function go(delta: number, autoplay: boolean | null): void {
  const list = getItems();
  if (!list.length) return;
  const idx = Math.max(0, list.findIndex((i) => i.track.id === currentId));
  const it = list[(idx + delta + list.length) % list.length];
  const shouldPlay = autoplay ?? (!!el && !el.paused);
  currentId = it.track.id;
  resumeAt = 0;
  log(`Track → "${it.track.title}"`);
  if (el && status !== 'failed') {
    loadInto(el, it, 0);
    if (shouldPlay) startElement();
  } else {
    updateMetadata();
    if (shouldPlay) play();
  }
  save();
  emit();
}

export const next = (): void => go(1, null);

export function prev(): void {
  if (el && el.currentTime > 3) seek(0);
  else go(-1, null);
}

export function playTrack(id: string): void {
  if (id !== currentId) {
    currentId = id;
    resumeAt = 0;
  }
  play();
}

export function seek(t: number): void {
  if (el && elTrackId === currentId) {
    el.currentTime = Math.max(0, t);
    positionState();
  } else {
    resumeAt = Math.max(0, t);
  }
  emit();
}

/** Start the current track at t (lyrics sync). Call inside a tap. */
export function playFrom(t: number): void {
  if (el && elTrackId === currentId) el.currentTime = t;
  else resumeAt = t;
  if (!el || el.paused || status === 'failed') play();
}

export function setMode(m: Mode): void {
  if (m === mode) return;
  tapAt = performance.now();
  const wasPlaying = !!el && !el.paused;
  const at = el && elTrackId === currentId ? el.currentTime : resumeAt;
  log(`Mode switch ${mode} → ${m} at ${at.toFixed(2)} s, ${wasPlaying ? 'playing' : 'paused'}`);
  mode = m;
  const it = current();
  if (el && it) {
    buildElement(it, at);
    if (wasPlaying) startElement();
    else { status = 'paused'; resumeAt = at; }
  }
  save();
  emit();
}

export function setPreset(id: PresetId): void {
  presetId = id;
  abOff = false;
  log(`Preset → ${presetById(id).label}`);
  applyGain();
  save();
  emit();
}

export function toggleAB(): void {
  abOff = !abOff;
  log(`A/B → ${abOff ? 'Off (unity)' : presetById(presetId).label}`);
  applyGain();
  emit();
}

export function setArtwork(src: ArtworkSource): void {
  artworkSource = src;
  log(`Artwork source → ${src}`);
  updateMetadata();
  save();
  emit();
}

/** Re-apply gain after a measurement finished (the requested gain may have changed). */
export function refreshGain(): void {
  if (mode === 'preview') applyGain();
  else emit();
}

// ---------- state ----------
export interface PlayerState {
  mode: Mode;
  status: Status;
  failReason: string;
  item: Item | undefined;
  time: number;
  duration: number;
  presetId: PresetId;
  abOff: boolean;
  gainDb: number;
  limiterDb: number | null;
  worklet: WorkletState;
  ctxState: string | null;
  artwork: ArtworkSource;
  playing: boolean;
}

export function getState(): PlayerState {
  const it = current();
  const onTrack = !!el && elTrackId === currentId;
  return {
    mode, status, failReason, item: it,
    time: onTrack ? el!.currentTime : resumeAt,
    duration: onTrack && isFinite(el!.duration) ? el!.duration : it?.track.measure?.durationSec ?? NaN,
    presetId, abOff,
    gainDb: requestedGainDb(it),
    limiterDb: limiterNode ? 20 * Math.log10(Math.max(limiterMinGain, 1e-6)) : null,
    worklet,
    ctxState: ctx?.state ?? null,
    artwork: artworkSource,
    playing: !!el && !el.paused,
  };
}

export const currentTime = (): number => (el && elTrackId === currentId ? el.currentTime : resumeAt);
export const isPlaying = (): boolean => !!el && !el.paused;
export const currentItem = (): Item | undefined => current();

function save(): void {
  const pos = el && elTrackId === currentId ? el.currentTime : resumeAt;
  saved = { trackId: currentId, positionSec: isFinite(pos) ? pos : 0, mode, preset: presetId, artwork: artworkSource };
  try { localStorage.setItem(KEY, JSON.stringify(saved)); } catch { /* ignore */ }
}

function stop(): void {
  teardownElement();
  status = 'idle';
}

// ---------- init ----------
export function initPlayer(): void {
  const nav = navigator as Navigator & { audioSession?: { type: string; state?: string } & EventTarget };
  if (nav.audioSession) {
    const before = nav.audioSession.type;
    try { nav.audioSession.type = 'playback'; } catch (e) { error(`audioSession.type = 'playback' failed: ${errText(e)}`); }
    log(`audioSession.type "${before}" → "${nav.audioSession.type}"`);
    nav.audioSession.addEventListener('statechange', () => log(`audioSession state → ${nav.audioSession?.state}`));
  } else {
    warn('navigator.audioSession not available');
  }
  setupMediaSession();

  onLibrary(() => {
    if (getSlot() !== lastSlot) {
      lastSlot = getSlot();
      stop();
      for (const u of urls.values()) URL.revokeObjectURL(u);
      urls.clear();
      for (const a of art.values()) if (a.blob) URL.revokeObjectURL(a.blob);
      art.clear();
      currentId = null;
    }
    const ids = new Set(getItems().map((i) => i.track.id));
    for (const [id, u] of urls) if (!ids.has(id)) { URL.revokeObjectURL(u); urls.delete(id); }
    getItems().forEach((it, i) => makeArt(it, i));
    if (currentId && !ids.has(currentId)) {
      if (elTrackId === currentId) stop();
      currentId = null;
    }
    current();
    updateMetadata();
    emit();
  });
  getItems().forEach((it, i) => makeArt(it, i));
  const it = current();
  if (it) {
    log(`Restored "${it.track.title}" at ${resumeAt.toFixed(1)} s, ${mode} mode, paused`);
    updateMetadata();
  }

  setInterval(() => { if (el && !el.paused) save(); }, 5000);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') save();
    else log(`Back in front: ${el ? (el.paused ? 'paused' : 'playing') : 'no element'} @${currentTime().toFixed(2)}${ctx ? `, context ${ctx.state}` : ''}`);
  });
  window.addEventListener('pagehide', save);
}
