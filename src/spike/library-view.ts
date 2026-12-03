// Library section: slot, Add files, track rows (play, "Plays?" mark, share, download, delete),
// plus the MIME probe section.

import { deleteTrack, getItems, getSlot, loadLibrary, onLibrary, type Item } from './library.ts';
import { AUDIO_ACCEPT, importFiles } from './import.ts';
import { clearMarker, error, log, setMarker, warn } from './log.ts';
import { probeRows, runProbe } from './mime.ts';
import { getState, onPlayer, playTrack } from './player.ts';
import { addReport, getResult, markPicker, mdTable } from './results.ts';
import { button, errText, fmtBytes, fmtMs, fmtNum, fmtTime, h, replace, section } from './ui.ts';

/**
 * Open the iOS share sheet with the file (Save to Files, AirDrop…). Call inside a tap.
 * Resolves with a one-line outcome for the report.
 */
export function shareBlob(blob: Blob, name: string, type: string): Promise<string> {
  const file = new File([blob], name, { type });
  if (!('share' in navigator)) {
    error('navigator.share is not available');
    return Promise.resolve('navigator.share not available');
  }
  if (navigator.canShare && !navigator.canShare({ files: [file] })) warn(`canShare() says no for "${name}" (${fmtBytes(file.size)}); trying anyway`);
  const t0 = performance.now();
  setMarker('sharing', `${name} (${fmtBytes(file.size)})`);
  log(`Share sheet: "${name}" (${fmtBytes(file.size)})`);
  return navigator.share({ files: [file] }).then(
    () => {
      const s = `shared after ${fmtMs(performance.now() - t0)}`;
      log(`Share finished: ${s}`);
      return s;
    },
    (e: unknown) => {
      if ((e as DOMException)?.name === 'AbortError') {
        log(`Share sheet closed without sharing (${fmtMs(performance.now() - t0)})`);
        return 'sheet closed without sharing (or the share was canceled)';
      }
      error(`Share failed: ${errText(e)}`);
      return `failed: ${errText(e)}`;
    },
  ).finally(() => clearMarker('sharing'));
}

/** Plain download through an <a download> link. */
export function downloadBlob(blob: Blob, name: string): void {
  const url = URL.createObjectURL(blob);
  const a = h('a', { href: url, download: name, style: 'display:none' });
  document.body.append(a);
  a.click();
  a.remove();
  log(`Download started: "${name}" (${fmtBytes(blob.size)})`);
  // Keep the URL alive long enough for a large file to be read.
  setTimeout(() => URL.revokeObjectURL(url), 15 * 60_000);
}

function measureText(it: Item): string {
  const m = it.track.measure;
  if (!m) return 'not measured';
  if (m.status === 'failed') return `measure failed: ${m.error ?? ''}`;
  return `${fmtNum(m.integratedLufs)} LUFS · TP ${fmtNum(m.truePeakDbtp)} · ${fmtTime(m.durationSec)} · ${m.decodePath} ${fmtMs(m.ms)}`;
}

function confirmButton(label: string, action: () => void): HTMLButtonElement {
  let armed = 0;
  const b = button(label, () => {
    if (armed) {
      clearTimeout(armed);
      armed = 0;
      b.textContent = label;
      action();
    } else {
      b.textContent = 'Tap again';
      armed = window.setTimeout(() => { armed = 0; b.textContent = label; }, 3000);
    }
  }, 'danger');
  return b;
}

function row(it: Item, playingId: string | undefined): HTMLElement {
  const t = it.track;
  const isCurrent = t.id === playingId;
  return h('div', { class: 'check' },
    h('div', { class: 'row' },
      button(`${isCurrent ? `▶${String.fromCharCode(0xfe0e)} ` : ''}${t.title}`, () => playTrack(t.id), `grow ${isCurrent ? 'on' : ''}`),
    ),
    h('div', { class: 'hint' }, `${t.format} · ${t.mime} · ${fmtBytes(t.size)}`),
    h('div', { class: 'hint' }, measureText(it)),
    h('div', { class: 'row' },
      h('span', { class: 'tag' }, 'Plays?'), markPicker(`file:${t.id}`, `${t.title} plays`),
      button('Share', () => void shareBlob(it.blob, t.fileName, t.mime)),
      button('Download', () => downloadBlob(it.blob, t.fileName)),
      confirmButton('Delete', () => { deleteTrack(t.id).then(() => log(`Deleted "${t.title}"`), (e) => error(`Delete failed: ${errText(e)}`)); }),
    ),
  );
}

export function librarySection(): HTMLElement {
  const list = h('div');
  const status = h('p', { class: 'hint' });
  const slotLine = h('p', { class: 'hint' });
  const input = h('input', { type: 'file', multiple: true, accept: AUDIO_ACCEPT });
  input.addEventListener('change', () => {
    const files = Array.from(input.files ?? []);
    input.value = '';
    if (!files.length) return;
    log(`Picked ${files.length} file(s): ${files.map((f) => `${f.name} (${fmtBytes(f.size)})`).join(', ')}`);
    importFiles(files, (s) => { status.textContent = s; }).catch((e) => error(`Import failed: ${errText(e)}`));
  });
  const slotA = button('Slot A (test library)', () => void loadLibrary('A'));
  const slotB = button('Slot B (restored)', () => void loadLibrary('B'));

  let lastKey = '';
  const render = (): void => {
    const playingId = getState().item?.track.id;
    // Re-render only when something shown changed (keeps open pickers stable).
    const key = `${getSlot()}|${playingId}|${getItems().map((i) => `${i.track.id}:${i.track.measure?.measuredAt ?? 0}`).join(',')}`;
    if (key === lastKey) return;
    lastKey = key;
    slotA.classList.toggle('on', getSlot() === 'A');
    slotB.classList.toggle('on', getSlot() === 'B');
    const total = getItems().reduce((n, i) => n + i.blob.size, 0);
    slotLine.textContent = `Slot ${getSlot()}: ${getItems().length} files, ${fmtBytes(total)}`;
    replace(list, ...(getItems().length
      ? getItems().map((it) => row(it, playingId))
      : [h('p', { class: 'hint' }, 'No files yet. Tap Add files and pick the test files (Files → iCloud Drive → wip-test).')]));
  };
  onLibrary(render);
  onPlayer(render);
  render();

  return section('library', 'Library',
    h('div', { class: 'row' }, slotA, slotB),
    slotLine,
    h('div', { class: 'row' }, button('Add files', () => input.click(), 'primary'), input),
    status,
    list,
  );
}

export function mimeSection(): HTMLElement {
  const out = h('div');
  const status = h('p', { class: 'hint' });
  const render = (): void => {
    const rows = probeRows();
    replace(out, rows.length
      ? h('div', { class: 'scroll-x' }, h('table', null,
        h('tr', null, ...['File', 'MIME', 'canPlayType', 'Loads', 'Detail'].map((x) => h('th', null, x))),
        ...rows.map((r) => h('tr', null, h('td', null, r.file ?? r.format), h('td', null, r.mime), h('td', null, r.canPlay),
          h('td', { class: r.loaded ? 'good' : 'bad' }, r.loaded ? 'yes' : 'no'), h('td', null, r.detail))),
      ))
      : h('p', { class: 'hint' }, 'Not run yet.'));
  };
  render();
  return section('mime', 'MIME probe',
    h('p', { class: 'hint' }, 'Loads the smallest file of each format (and every M4A) with each candidate MIME type. Import the test files first.'),
    h('div', { class: 'row' },
      button('Run MIME probe', () => {
        if (!getItems().length) { status.textContent = 'Add files first.'; return; }
        status.textContent = 'Probing…';
        runProbe(getItems()).then(() => { status.textContent = 'Done.'; render(); }, (e) => error(`Probe failed: ${errText(e)}`));
      }, 'primary'),
    ),
    status,
    out,
  );
}

addReport(20, () => {
  const items = getItems();
  if (!items.length) return '## Files\n\nNo files in the active slot.';
  const mark: Record<string, string> = { pass: 'yes', fail: 'NO', na: 'n/a', '': '' };
  return ['## Files (slot ' + getSlot() + ')', '', mdTable(
    ['File', 'Format', 'MIME', 'Size', 'Plays', 'Decode path', 'Time', 'Integrated', 'M max', 'S max', 'Sample peak', 'True peak', 'Note'],
    items.map(({ track: t }) => {
      const m = t.measure;
      const ok = m?.status === 'done';
      return [
        t.fileName, t.format, t.mime, fmtBytes(t.size), mark[getResult(`file:${t.id}`)] ?? '',
        m ? m.decodePath : 'not measured', m ? fmtMs(m.ms) : '',
        ok ? fmtNum(m.integratedLufs, 2) : '', ok ? fmtNum(m.momentaryMaxLufs, 2) : '', ok ? fmtNum(m.shortTermMaxLufs, 2) : '',
        ok ? fmtNum(m.samplePeakDbfs, 2) : '', ok ? fmtNum(m.truePeakDbtp, 2) : '',
        m?.status === 'failed' ? (m.error ?? '') : '',
      ];
    }),
  )].join('\n');
});
