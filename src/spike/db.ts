// Minimal IndexedDB helpers for the Phase 0 test page. Used by the page and by workers,
// so this module must not touch the DOM or localStorage.

import type { AudioFormat } from '../shared/audio/formats.ts';

/** Slot A = the test library. Slot B = an empty install that a backup is restored into. */
export type Slot = 'A' | 'B';
export const DB_NAMES: Record<Slot, string> = { A: 'wip-spike', B: 'wip-spike-b' };

export interface FileRec {
  id: string;
  kind: 'audio' | 'canvas' | 'poster' | 'copy';
  blob: Blob;
  size: number;
}

export interface Measure {
  status: 'done' | 'failed';
  decodePath: string;
  ms: number;
  integratedLufs: number | null;
  momentaryMaxLufs: number | null;
  shortTermMaxLufs: number | null;
  samplePeakDbfs: number | null;
  truePeakDbtp: number | null;
  durationSec: number;
  sampleRate: number;
  channels: number;
  codec: string;
  error?: string;
  measuredAt: number;
}

export interface Lyrics {
  lines: string[];
  /** Stamp per line in seconds, or null when not synced yet. */
  times: (number | null)[];
  offsetSec: number;
  updatedAt: number;
}

export interface TrackRec {
  id: string;
  title: string;
  fileName: string;
  format: AudioFormat;
  mime: string;
  size: number;
  fileId: string;
  position: number;
  addedAt: number;
  measure?: Measure;
  lyrics?: Lyrics;
}

export interface AnalysisRec { trackId: string; blockPower: Float32Array }

export interface CanvasRec {
  fileId: string;
  posterFileId: string;
  width: number;
  height: number;
  durationSec: number;
  size: number;
  originalSize: number;
  originalCodec: string;
  originalHdr: boolean;
  ms: number;
}

const STORES = ['files', 'tracks', 'analysis', 'kv'] as const;
export type StoreName = (typeof STORES)[number];

export function openDb(name: string): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const r = indexedDB.open(name, 1);
    r.onupgradeneeded = () => {
      const db = r.result;
      if (!db.objectStoreNames.contains('files')) db.createObjectStore('files', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('tracks')) db.createObjectStore('tracks', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('analysis')) db.createObjectStore('analysis', { keyPath: 'trackId' });
      if (!db.objectStoreNames.contains('kv')) db.createObjectStore('kv');
    };
    r.onsuccess = () => {
      const db = r.result;
      // Let deleteDatabase() and upgrades through instead of blocking them.
      db.onversionchange = () => db.close();
      resolve(db);
    };
    r.onerror = () => reject(r.error);
  });
}

export function req<T>(r: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}

/** Resolves when the transaction commits; rejects on error or abort. */
export function done(t: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    t.oncomplete = () => resolve();
    t.onerror = () => reject(t.error);
    t.onabort = () => reject(t.error ?? new DOMException('Transaction aborted', 'AbortError'));
  });
}

export async function getAll<T>(db: IDBDatabase, store: StoreName): Promise<T[]> {
  return req(db.transaction(store).objectStore(store).getAll()) as Promise<T[]>;
}

export async function get<T>(db: IDBDatabase, store: StoreName, key: IDBValidKey): Promise<T | undefined> {
  return req(db.transaction(store).objectStore(store).get(key)) as Promise<T | undefined>;
}

export async function put(db: IDBDatabase, store: StoreName, value: unknown, key?: IDBValidKey): Promise<void> {
  const t = db.transaction(store, 'readwrite');
  t.objectStore(store).put(value, key);
  return done(t);
}

export async function del(db: IDBDatabase, store: StoreName, key: IDBValidKey): Promise<void> {
  const t = db.transaction(store, 'readwrite');
  t.objectStore(store).delete(key);
  return done(t);
}

export async function count(db: IDBDatabase, store: StoreName): Promise<number> {
  return req(db.transaction(store).objectStore(store).count());
}

/** All kv entries as [key, value] pairs. */
export async function kvEntries(db: IDBDatabase): Promise<[IDBValidKey, unknown][]> {
  const s = db.transaction('kv').objectStore('kv');
  const [keys, values] = await Promise.all([req(s.getAllKeys()), req(s.getAll())]);
  return keys.map((k, i) => [k, values[i]]);
}

export function deleteDb(name: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const r = indexedDB.deleteDatabase(name);
    r.onsuccess = () => resolve();
    r.onerror = () => reject(r.error);
  });
}

export const newId = (): string => crypto.randomUUID();
