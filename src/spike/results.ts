// Phase 0 results checklist (DESIGN.md §15.1) and "Copy results as Markdown".
// Other sections add their own automatic tables through addReport().

import { getLog, logText } from './log.ts';
import { button, h, isStandalone, section } from './ui.ts';

export type Mark = '' | 'pass' | 'fail' | 'na';

interface Row { id: string; label: string; dual?: boolean }
interface Group { title: string; rows: Row[] }

/** `dual` rows are run once in Original mode and once in Loudness preview mode. */
export const GROUPS: Group[] = [
  {
    title: 'Playback',
    rows: [
      { id: 'cold', label: 'Cold launch → play', dual: true },
      { id: 'locked', label: 'Locked 10 min; auto-advance through all three tracks while locked', dual: true },
      { id: 'widget', label: 'Lock-screen widget shows artwork, title, artist, scrubber', dual: true },
      { id: 'widget-controls', label: 'Lock-screen play/pause, previous/next, scrub all work', dual: true },
      { id: 'background', label: 'Return from background → play/pause', dual: true },
      { id: 'relaunch', label: 'Force-quit and reopen ×5 → plays each time', dual: true },
      { id: 'silent', label: 'Silent switch on → still audible', dual: true },
      { id: 'switch', label: 'Switching modes keeps position and play/pause state', dual: true },
    ],
  },
  {
    title: 'Canvas with audio',
    rows: [
      { id: 'canvas-convert', label: 'Portrait iPhone HEVC/HDR clip with sound: orientation, colors, size, poster OK' },
      { id: 'canvas-locked', label: 'Canvas looping, lock, skip from lock screen: song stays audible, widget stays', dual: true },
    ],
  },
  {
    title: 'Files',
    rows: [
      { id: 'files-play', label: 'Every test file plays (mark each file in Library)' },
      { id: 'files-measure', label: 'Every test file measured, app never reloaded' },
      { id: 'alac-budget', label: 'ALAC fallback: largest file that measures without a reload is noted' },
    ],
  },
  {
    title: 'Lyrics',
    rows: [{ id: 'lyrics-airpods', label: 'Synced on the phone speaker, still in time over AirPods' }],
  },
  {
    title: 'Storage and backup',
    rows: [
      { id: 'persist', label: 'Persistent storage granted' },
      { id: 'export-share', label: 'Export full library → Save via share sheet' },
      { id: 'export-download', label: 'Export full library → Save via download' },
      { id: 'restore', label: 'Restore into slot B: everything plays, slot A untouched' },
      { id: 'restore-cancel', label: 'Restore canceled midway: slot B left empty' },
      { id: 'restore-damaged', label: 'Restore a damaged backup: refused, slot B left empty' },
      { id: 'restore-lowspace', label: 'Restore with low storage: refused, slot B left empty' },
      { id: 'zip-files', label: 'Backup ZIP opens in the iOS Files app' },
      { id: 'zip-pc', label: 'Backup ZIP opens in 7-Zip / Windows Explorer' },
      { id: 'download-wav', label: 'Download one 80 MB WAV via share sheet → Save to Files' },
    ],
  },
];

const KEY = 'wip-spike-results';
type Store = Record<string, string>;

let store: Store = {};
try { store = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Store; } catch { store = {}; }

const save = (): void => { try { localStorage.setItem(KEY, JSON.stringify(store)); } catch { /* ignore */ } };

export const getResult = (key: string): string => store[key] ?? '';
export function setResult(key: string, value: string): void {
  if (value) store[key] = value;
  else delete store[key];
  save();
}

const MARKS: [Mark, string][] = [['', '·'], ['pass', 'Pass'], ['fail', 'Fail'], ['na', 'N/A']];
const MARK_TEXT: Record<string, string> = { '': '', pass: '✅ Pass', fail: '❌ Fail', na: 'N/A' };

/** A small Pass / Fail / N/A selector bound to a result key. */
export function markPicker(key: string, label = ''): HTMLElement {
  const sel = h('select', {
    class: 'mark',
    'aria-label': label || key,
    onchange: () => { setResult(key, sel.value); sel.dataset.v = sel.value; },
  }, ...MARKS.map(([v, t]) => h('option', { value: v }, t)));
  sel.value = getResult(key);
  sel.dataset.v = sel.value;
  return sel;
}

function noteField(key: string): HTMLTextAreaElement {
  const t = h('textarea', { class: 'note', rows: 1, placeholder: 'Note', value: getResult(key) });
  t.addEventListener('input', () => setResult(key, t.value));
  return t;
}

// ---------- automatic report sections ----------
type ReportFn = () => string;
const reports: { order: number; fn: ReportFn }[] = [];

/** Register a Markdown block for the results report (lower order = earlier). */
export function addReport(order: number, fn: ReportFn): void {
  reports.push({ order, fn });
  reports.sort((a, b) => a.order - b.order);
}

const cell = (s: string): string => s.replace(/\|/g, '\\|').replace(/\n/g, ' ');

export function mdTable(head: string[], rows: string[][]): string {
  return [
    `| ${head.map(cell).join(' | ')} |`,
    `|${head.map(() => '---').join('|')}|`,
    ...rows.map((r) => `| ${r.map(cell).join(' | ')} |`),
  ].join('\n');
}

export function buildReport(): string {
  const ua = navigator.userAgent;
  const out: string[] = [
    '# wip Phase 0 results',
    '',
    `- Date: ${new Date().toISOString().slice(0, 16).replace('T', ' ')}`,
    `- Build: ${__BUILD__}`,
    `- Device: ${getResult('device') || '(not filled in)'}`,
    `- Opened from Home Screen: ${isStandalone() ? 'yes' : 'NO (Safari tab)'}`,
    `- User agent: ${ua}`,
    `- Screen: ${screen.width}×${screen.height} @${devicePixelRatio}x`,
    '',
    '## Original vs Loudness preview',
    '',
  ];
  const dual = GROUPS.flatMap((g) => g.rows.filter((r) => r.dual));
  out.push(mdTable(['Test', 'Original', 'Preview', 'Note'], dual.map((r) => [
    r.label, MARK_TEXT[getResult(`${r.id}:original`)], MARK_TEXT[getResult(`${r.id}:preview`)], getResult(`${r.id}:note`),
  ])));
  out.push('', '## Other checks', '');
  const single = GROUPS.flatMap((g) => g.rows.filter((r) => !r.dual));
  out.push(mdTable(['Test', 'Result', 'Note'], single.map((r) => [r.label, MARK_TEXT[getResult(r.id)], getResult(`${r.id}:note`)])));
  for (const r of reports) {
    const s = r.fn();
    if (s) out.push('', s);
  }
  const issues = getLog().filter((e) => e.level !== 'info').slice(-60);
  out.push('', '## Warnings and errors from the log (last 60)', '', '```', logText(issues) || '(none)', '```');
  return out.join('\n');
}

export async function copyText(text: string, fallbackHost: HTMLElement): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    // Clipboard refused: show the text so it can be selected by hand.
    const t = h('textarea', { class: 'copybox', readOnly: true, value: text });
    fallbackHost.replaceChildren(h('p', { class: 'hint' }, 'Copy was blocked. Select all in the box and copy:'), t);
    t.focus();
    t.select();
    return false;
  }
}

// ---------- UI ----------
export function resultsSection(): HTMLElement {
  const status = h('span', { class: 'hint' });
  const fallback = h('div');
  const device = h('input', {
    type: 'text', class: 'grow', placeholder: 'iPhone model, iOS version (e.g. iPhone 15, iOS 26.7.3)', value: getResult('device'),
  });
  device.addEventListener('input', () => setResult('device', device.value));

  const groups = GROUPS.map((g) => h('div', { class: 'group' },
    h('h3', null, g.title),
    ...g.rows.map((r) => h('div', { class: 'check' },
      h('div', { class: 'label' }, r.label),
      h('div', { class: 'marks' },
        ...(r.dual
          ? [h('span', { class: 'tag' }, 'Original'), markPicker(`${r.id}:original`, `${r.label} (Original)`),
            h('span', { class: 'tag' }, 'Preview'), markPicker(`${r.id}:preview`, `${r.label} (Preview)`)]
          : [markPicker(r.id, r.label)]),
      ),
      noteField(`${r.id}:note`),
    )),
  ));

  return section('results', 'Results checklist',
    h('div', { class: 'row' }, h('label', null, 'Device '), device),
    ...groups,
    h('div', { class: 'row' },
      button('Copy results as Markdown', async () => {
        const ok = await copyText(buildReport(), fallback);
        status.textContent = ok ? 'Copied. Paste it into the chat.' : '';
      }, 'primary'),
      status,
    ),
    fallback,
  );
}
