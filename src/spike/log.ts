// Event log that survives force-quit: every entry is written to localStorage synchronously.

export type Level = 'info' | 'warn' | 'error';
export interface LogEntry { t: number; level: Level; msg: string }

const KEY = 'wip-spike-log';
const MAX = 2000;

let entries: LogEntry[] = [];
try {
  const raw = localStorage.getItem(KEY);
  if (raw) entries = JSON.parse(raw) as LogEntry[];
} catch {
  entries = [];
}

const subs = new Set<(e: LogEntry | null) => void>();

function persist(): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(entries));
  } catch {
    // Storage full: drop the oldest half and try once more.
    entries.splice(0, entries.length >> 1);
    try { localStorage.setItem(KEY, JSON.stringify(entries)); } catch { /* give up */ }
  }
}

export function log(msg: string, level: Level = 'info'): void {
  const e: LogEntry = { t: Date.now(), level, msg };
  entries.push(e);
  if (entries.length > MAX) entries.splice(0, entries.length - MAX);
  persist();
  (level === 'error' ? console.error : level === 'warn' ? console.warn : console.log)('[wip]', msg);
  for (const s of subs) s(e);
}

export const warn = (msg: string): void => log(msg, 'warn');
export const error = (msg: string): void => log(msg, 'error');

export const getLog = (): readonly LogEntry[] => entries;

export function clearLog(): void {
  entries = [];
  persist();
  for (const s of subs) s(null);
}

/** Called with each new entry, or null when the log is cleared. */
export function onLog(fn: (e: LogEntry | null) => void): void {
  subs.add(fn);
}

const pad = (n: number, w = 2): string => String(n).padStart(w, '0');

export function fmtEntry(e: LogEntry): string {
  const d = new Date(e.t);
  const time = `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}.${pad(d.getMilliseconds(), 3)}`;
  const mark = e.level === 'error' ? '✖ ' : e.level === 'warn' ? '! ' : '';
  return `${time} ${mark}${e.msg}`;
}

export const logText = (list: readonly LogEntry[] = entries): string => list.map(fmtEntry).join('\n');

// Crash-style markers: set before a risky step, cleared after. If one is still set at launch,
// the app was killed (or reloaded by iOS) during that step.
const MARK = 'wip-spike-mark-';

export function setMarker(name: string, detail: string): void {
  try { localStorage.setItem(MARK + name, JSON.stringify({ detail, t: Date.now() })); } catch { /* ignore */ }
}

export function clearMarker(name: string): void {
  try { localStorage.removeItem(MARK + name); } catch { /* ignore */ }
}

/** Returns and clears the markers left over from the previous run. */
export function takeMarkers(): { name: string; detail: string; t: number }[] {
  const out: { name: string; detail: string; t: number }[] = [];
  try {
    for (let i = localStorage.length - 1; i >= 0; i--) {
      const k = localStorage.key(i);
      if (!k || !k.startsWith(MARK)) continue;
      const v = JSON.parse(localStorage.getItem(k) ?? '{}') as { detail?: string; t?: number };
      out.push({ name: k.slice(MARK.length), detail: v.detail ?? '', t: v.t ?? 0 });
      localStorage.removeItem(k);
    }
  } catch { /* ignore */ }
  return out;
}
