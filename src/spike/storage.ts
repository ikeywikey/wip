// Storage checks: persisted() / persist() / estimate(), plus wip's own total per slot.

import { DB_NAMES, getAll, openDb, type FileRec, type Slot } from './db.ts';
import { error, log } from './log.ts';
import { addReport, mdTable } from './results.ts';
import { button, errText, fmtBytes, h, isStandalone, replace, section } from './ui.ts';

interface Snapshot {
  persisted: boolean | null;
  persistResult: boolean | null;
  usage: number | null;
  quota: number | null;
  own: Record<Slot, { files: number; bytes: number }>;
  at: number;
}

let snap: Snapshot = { persisted: null, persistResult: null, usage: null, quota: null, own: { A: { files: 0, bytes: 0 }, B: { files: 0, bytes: 0 } }, at: 0 };
const KEY = 'wip-spike-persist-result';
try {
  const v = localStorage.getItem(KEY);
  if (v !== null) snap.persistResult = v === 'true';
} catch { /* ignore */ }

async function slotTotal(slot: Slot): Promise<{ files: number; bytes: number }> {
  const db = await openDb(DB_NAMES[slot]);
  try {
    const files = await getAll<FileRec>(db, 'files');
    return { files: files.length, bytes: files.reduce((n, f) => n + f.size, 0) };
  } finally {
    db.close();
  }
}

export async function refreshStorage(): Promise<Snapshot> {
  const s = navigator.storage;
  const persisted = s?.persisted ? await s.persisted() : null;
  const est = s?.estimate ? await s.estimate() : null;
  const [A, B] = await Promise.all([slotTotal('A'), slotTotal('B')]);
  snap = { ...snap, persisted, usage: est?.usage ?? null, quota: est?.quota ?? null, own: { A, B }, at: Date.now() };
  render();
  return snap;
}

export async function requestPersist(): Promise<void> {
  if (!navigator.storage?.persist) {
    error('navigator.storage.persist() is not available');
    return;
  }
  try {
    const r = await navigator.storage.persist();
    snap.persistResult = r;
    try { localStorage.setItem(KEY, String(r)); } catch { /* ignore */ }
    log(`storage.persist() → ${r}`);
  } catch (e) {
    error(`storage.persist() failed: ${errText(e)}`);
  }
  await refreshStorage();
}

/** First launch from the Home Screen: ask for persistent storage once (DESIGN.md §12). */
export async function initStorage(): Promise<void> {
  try {
    const p = await navigator.storage?.persisted?.();
    log(`storage.persisted() → ${p}`);
    if (p === false && isStandalone() && snap.persistResult === null) await requestPersist();
    else await refreshStorage();
  } catch (e) {
    error(`Storage check failed: ${errText(e)}`);
  }
}

const body = h('div');

function render(): void {
  const yn = (v: boolean | null): string => (v === null ? '—' : v ? 'yes' : 'no');
  replace(body,
    h('table', { class: 'kv' },
      h('tr', null, h('th', null, 'persisted()'), h('td', null, yn(snap.persisted))),
      h('tr', null, h('th', null, 'Last persist() result'), h('td', null, yn(snap.persistResult))),
      h('tr', null, h('th', null, 'estimate() usage'), h('td', null, snap.usage === null ? '—' : fmtBytes(snap.usage))),
      h('tr', null, h('th', null, 'estimate() quota'), h('td', null, snap.quota === null ? '—' : fmtBytes(snap.quota))),
      h('tr', null, h('th', null, 'wip files, slot A'), h('td', null, `${snap.own.A.files} files, ${fmtBytes(snap.own.A.bytes)}`)),
      h('tr', null, h('th', null, 'wip files, slot B'), h('td', null, `${snap.own.B.files} files, ${fmtBytes(snap.own.B.bytes)}`)),
    ),
  );
}

export function storageSection(): HTMLElement {
  render();
  return section('storage', 'Storage',
    body,
    h('div', { class: 'row' },
      button('Refresh', () => void refreshStorage()),
      button('Request persist()', () => void requestPersist()),
    ),
  );
}

addReport(50, () => {
  const yn = (v: boolean | null): string => (v === null ? '—' : v ? 'yes' : 'no');
  return ['## Storage', '', mdTable(['Item', 'Value'], [
    ['persisted()', yn(snap.persisted)],
    ['persist() result', yn(snap.persistResult)],
    ['estimate() usage', snap.usage === null ? '—' : fmtBytes(snap.usage)],
    ['estimate() quota', snap.quota === null ? '—' : fmtBytes(snap.quota)],
    ['wip files, slot A', `${snap.own.A.files} files, ${fmtBytes(snap.own.A.bytes)}`],
    ['wip files, slot B', `${snap.own.B.files} files, ${fmtBytes(snap.own.B.bytes)}`],
  ])].join('\n');
});
