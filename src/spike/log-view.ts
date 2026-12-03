// Event log section, plus launch and lifecycle logging.

import { clearLog, error, fmtEntry, getLog, log, logText, onLog, takeMarkers, warn } from './log.ts';
import { copyText } from './results.ts';
import { button, errText, h, isStandalone, section } from './ui.ts';

const MARKER_TEXT: Record<string, string> = {
  measuring: 'The app was closed or reloaded while measuring',
  decoding: 'The app was closed or reloaded during decodeAudioData (ALAC fallback)',
  sharing: 'The app was closed or reloaded while the share sheet had the file',
  restoring: 'The app was closed or reloaded during a restore',
  exporting: 'The app was closed or reloaded while preparing a backup',
  canvas: 'The app was closed or reloaded while converting a canvas',
};

/** Log the launch, leftover crash markers, and page lifecycle events. Returns the leftover markers. */
export function logLaunch(): { name: string; detail: string }[] {
  const nav = navigator as Navigator & { audioSession?: { type: string } };
  log(`── Launch · build ${__BUILD__} · ${isStandalone() ? 'Home Screen app' : 'Safari tab'} · ${new Date().toLocaleString()}`);
  log(`UA: ${navigator.userAgent}`);
  log(`APIs: mediaSession=${'mediaSession' in navigator} audioSession=${!!nav.audioSession} AudioWorklet=${typeof AudioWorkletNode !== 'undefined'} AudioDecoder=${typeof AudioDecoder !== 'undefined'} VideoEncoder=${typeof VideoEncoder !== 'undefined'} share=${'share' in navigator}`);
  const markers = takeMarkers();
  for (const m of markers) warn(`${MARKER_TEXT[m.name] ?? m.name}: ${m.detail} (started ${new Date(m.t).toLocaleTimeString()})`);

  document.addEventListener('visibilitychange', () => log(`Page ${document.visibilityState}`));
  window.addEventListener('pagehide', (e) => log(`pagehide (persisted=${e.persisted})`));
  window.addEventListener('pageshow', (e) => { if (e.persisted) log('pageshow from back-forward cache'); });
  document.addEventListener('freeze', () => log('Page frozen'));
  document.addEventListener('resume', () => log('Page resumed'));
  window.addEventListener('error', (e) => error(`Uncaught: ${e.message} at ${e.filename}:${e.lineno}`));
  window.addEventListener('unhandledrejection', (e) => error(`Unhandled rejection: ${errText(e.reason)}`));
  return markers;
}

export function logSection(): HTMLElement {
  const pre = h('pre', { class: 'log' });
  const fallback = h('div');
  const render = (): void => {
    pre.textContent = getLog().slice(-400).map(fmtEntry).join('\n');
    pre.scrollTop = pre.scrollHeight;
  };
  onLog((e) => {
    if (!e) { pre.textContent = ''; return; }
    pre.textContent += (pre.textContent ? '\n' : '') + fmtEntry(e);
    pre.scrollTop = pre.scrollHeight;
  });
  render();
  return section('log', 'Event log',
    h('p', { class: 'hint' }, 'Kept across force-quits (last 2000 lines).'),
    pre,
    h('div', { class: 'row' },
      button('Copy log', () => void copyText(logText(), fallback)),
      button('Clear log', () => { clearLog(); log('Log cleared'); }, 'danger'),
    ),
    fallback,
  );
}
