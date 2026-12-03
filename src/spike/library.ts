// The test library of the active slot, kept in memory so taps can reach Blobs synchronously
// (iOS needs play() and share() to run inside the tap, before any await).

import { DB_NAMES, del, done, get, getAll, openDb, put, type FileRec, type Slot, type TrackRec } from './db.ts';
import { log } from './log.ts';

export interface Item { track: TrackRec; blob: Blob }

const SLOT_KEY = 'wip-spike-slot';
let slot: Slot = 'A';
try { if (localStorage.getItem(SLOT_KEY) === 'B') slot = 'B'; } catch { /* ignore */ }

let db: IDBDatabase | null = null;
let items: Item[] = [];
const subs = new Set<() => void>();

export const getSlot = (): Slot => slot;
export const getItems = (): readonly Item[] => items;
export const findItem = (id: string | null): Item | undefined => (id ? items.find((i) => i.track.id === id) : undefined);

export function getDb(): IDBDatabase {
  if (!db) throw new Error('Library not loaded');
  return db;
}

export function onLibrary(fn: () => void): void {
  subs.add(fn);
}

const emit = (): void => { for (const s of subs) s(); };

export async function loadLibrary(next: Slot = slot): Promise<void> {
  if (db && next !== slot) { db.close(); db = null; }
  slot = next;
  try { localStorage.setItem(SLOT_KEY, slot); } catch { /* ignore */ }
  if (!db) db = await openDb(DB_NAMES[slot]);
  const [tracks, files] = await Promise.all([getAll<TrackRec>(db, 'tracks'), getAll<FileRec>(db, 'files')]);
  const byId = new Map(files.map((f) => [f.id, f]));
  tracks.sort((a, b) => a.position - b.position);
  items = [];
  for (const t of tracks) {
    const f = byId.get(t.fileId);
    if (f) items.push({ track: t, blob: f.blob });
    else log(`Track "${t.title}" has no file ${t.fileId}`, 'warn');
  }
  emit();
}

/** Close the database (needed before deleting it). Switches back to slot A when closing B. */
export async function closeSlot(s: Slot): Promise<void> {
  if (slot === s && db) {
    db.close();
    db = null;
    items = [];
    if (s === 'B') await loadLibrary('A');
  }
}

export async function saveTrack(track: TrackRec): Promise<void> {
  await put(getDb(), 'tracks', track);
  const it = items.find((i) => i.track.id === track.id);
  if (it) it.track = track;
  emit();
}

export async function addTrack(track: TrackRec, file: FileRec): Promise<void> {
  const t = getDb().transaction(['files', 'tracks'], 'readwrite');
  t.objectStore('files').put(file);
  t.objectStore('tracks').put(track);
  await done(t);
  // Use the stored copy, not the picked File: that's what playback sees after a relaunch.
  const stored = await get<FileRec>(getDb(), 'files', file.id);
  if (!stored) throw new Error(`File ${file.id} missing right after saving`);
  if (stored.blob.size !== file.size) log(`Stored size ${stored.blob.size} ≠ picked size ${file.size}`, 'warn');
  items.push({ track, blob: stored.blob });
  emit();
}

export async function deleteTrack(id: string): Promise<void> {
  const it = items.find((i) => i.track.id === id);
  if (!it) return;
  const t = getDb().transaction(['files', 'tracks', 'analysis'], 'readwrite');
  t.objectStore('files').delete(it.track.fileId);
  t.objectStore('tracks').delete(id);
  t.objectStore('analysis').delete(id);
  await done(t);
  items = items.filter((i) => i !== it);
  emit();
}

export async function deleteKey(store: 'kv' | 'files', key: string): Promise<void> {
  await del(getDb(), store, key);
}

export const nextPosition = (): number => items.reduce((m, i) => Math.max(m, i.track.position), -1) + 1;
