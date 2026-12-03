// Lyrics test (DESIGN.md §7.3–7.4, minimal): paste lines, tap along to stamp each line on
// pointer-down, undo, shift all, and highlighted playback. The Phase 0 question: lines synced on
// the phone speaker — are they still in time over AirPods?

import type { Lyrics } from './db.ts';
import { getItems, onLibrary, saveTrack, type Item } from './library.ts';
import { error, log } from './log.ts';
import { currentItem, currentTime, onPlayer, playFrom, seek } from './player.ts';
import { addReport, mdTable } from './results.ts';
import { button, errText, fmtNum, h, replace, section, whileVisible } from './ui.ts';

let item: Item | undefined;
let syncing = false;
let idx = 0;
let times: (number | null)[] = [];
let lines: string[] = [];
let offset = 0;
let lineEls: HTMLElement[] = [];
let currentLine = -1;

const title = h('p', { class: 'hint' });
const text = h('textarea', { rows: 8, placeholder: 'One lyric line per line' });
const syncPanel = h('div', { class: 'sync', hidden: true });
const prevLine = h('div', { class: 'sync-prev' });
const nextLine = h('div', { class: 'sync-next' });
const afterLine = h('div', { class: 'sync-prev' });
const tap = h('button', { type: 'button', class: 'tap' }, 'TAP');
const list = h('div', { class: 'lyrics' });
const offsetText = h('span', { class: 'hint num' });

const parse = (s: string): string[] => s.split('\n').map((l) => l.trim()).filter(Boolean);

function load(): void {
  const it = currentItem();
  if (syncing && it?.track.id !== item?.track.id) {
    syncing = false;
    log('Sync canceled: the track changed');
  }
  item = it;
  const l: Lyrics | undefined = item?.track.lyrics;
  lines = l?.lines ?? [];
  times = l?.times ?? lines.map(() => null);
  offset = l?.offsetSec ?? 0;
  text.value = lines.join('\n');
  title.textContent = item ? `For: ${item.track.title}` : 'Load a track first.';
  render();
}

async function save(reason: string): Promise<void> {
  if (!item) return;
  const lyrics: Lyrics = { lines, times, offsetSec: offset, updatedAt: Date.now() };
  try {
    await saveTrack({ ...item.track, lyrics });
    const n = times.filter((t) => t !== null).length;
    log(`Lyrics saved (${reason}): ${n}/${lines.length} lines timed, offset ${offset.toFixed(1)} s`);
  } catch (e) {
    error(`Saving lyrics failed: ${errText(e)}`);
  }
}

function render(): void {
  syncPanel.hidden = !syncing;
  if (syncing) {
    prevLine.textContent = idx > 0 ? lines[idx - 1] : '';
    nextLine.textContent = idx < lines.length ? lines[idx] : 'All lines stamped. Tap Done.';
    afterLine.textContent = lines[idx + 1] ?? '';
  }
  offsetText.textContent = `Shift all: ${offset >= 0 ? '+' : ''}${offset.toFixed(1)} s`;
  lineEls = lines.map((l, i) => h('div', {
    class: 'line',
    onclick: () => { const t = times[i]; if (t !== null) seek(Math.max(0, t + offset)); },
  }, h('span', { class: 'stamp num' }, times[i] === null ? '–' : fmtNum(times[i]! + offset, 2)), ' ', l));
  currentLine = -1;
  replace(list, ...(lineEls.length ? lineEls : [h('p', { class: 'hint' }, 'No lyrics saved.')]));
}

/** Highlight: the last line whose start (stamp + offset) ≤ currentTime. Repaints only the lines that change. */
function highlight(): void {
  if (!lineEls.length) return;
  const t = currentTime();
  let cur = -1;
  for (let i = 0; i < times.length; i++) {
    const s = times[i];
    if (s !== null && s + offset <= t) cur = i;
  }
  if (cur === currentLine) return;
  // Only lines between the old and the new current line change.
  const lo = Math.max(0, Math.min(cur, currentLine));
  const hi = Math.min(lineEls.length - 1, Math.max(cur, currentLine));
  for (let i = lo; i <= hi; i++) {
    lineEls[i].classList.toggle('sung', i <= cur);
    lineEls[i].classList.toggle('current', i === cur);
  }
  currentLine = cur;
}

tap.addEventListener('pointerdown', (e) => {
  e.preventDefault();
  if (!syncing || idx >= lines.length) return;
  const t = currentTime();
  times[idx] = t;
  log(`Stamp line ${idx + 1} at ${t.toFixed(2)} s`);
  idx++;
  render();
});

export function initLyrics(): void {
  onPlayer(() => { if (currentItem()?.track.id !== item?.track.id) load(); });
  onLibrary(() => { if (!syncing) load(); });
  load();
}

export function lyricsSection(): HTMLElement {
  const sec = section('lyrics', 'Lyrics',
    h('p', { class: 'hint' }, 'Paste a verse, Save, then Sync on the phone speaker. Afterwards connect AirPods, play from the start, and check the highlight is still in time.'),
    title,
    text,
    h('div', { class: 'row' },
      button('Save words', () => {
        const next = parse(text.value);
        // Same words → keep timings; otherwise timings start over (the real app diffs lines, §7.2).
        if (next.join('\n') !== lines.join('\n')) { lines = next; times = lines.map(() => null); }
        void save('words');
        render();
      }),
      button('Sync from start', () => {
        lines = parse(text.value);
        if (!lines.length || !item) return;
        times = lines.map(() => null);
        idx = 0;
        syncing = true;
        log(`Sync started: ${lines.length} lines`);
        playFrom(0);
        render();
      }, 'primary'),
    ),
    syncPanel,
    h('div', { class: 'row' },
      button('−0.1 s', () => { offset = Math.round((offset - 0.1) * 10) / 10; void save('shift'); render(); }),
      button('+0.1 s', () => { offset = Math.round((offset + 0.1) * 10) / 10; void save('shift'); render(); }),
      offsetText,
    ),
    list,
  );
  buildSyncPanel(syncPanel);
  whileVisible(list, highlight);
  return sec;
}

function buildSyncPanel(panel: HTMLElement): void {
  panel.append(
    prevLine, nextLine, afterLine,
    h('div', { class: 'row' },
      button('Undo', () => {
        if (idx === 0) return;
        idx--;
        const t = times[idx];
        times[idx] = null;
        const back = Math.max(0, (t ?? 0) - 3);
        log(`Undo line ${idx + 1}; back to ${back.toFixed(2)} s`);
        seek(back);
        render();
      }),
      button('Done', () => {
        syncing = false;
        void save('sync');
        render();
      }, 'primary'),
    ),
    tap,
  );
}

addReport(45, () => {
  const rows = getItems().filter((i) => i.track.lyrics?.lines.length).map((i) => {
    const l = i.track.lyrics!;
    return [i.track.title, `${l.times.filter((t) => t !== null).length}/${l.lines.length}`, `${l.offsetSec.toFixed(1)} s`];
  });
  return rows.length ? ['## Lyrics', '', mdTable(['Track', 'Lines timed', 'Shift all'], rows)].join('\n') : '';
});
