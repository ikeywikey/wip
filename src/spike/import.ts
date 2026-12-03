// Import: iOS file picker → format check → typed Blob in IndexedDB, one transaction per file.

import { sniffBlob } from '../shared/audio/formats.ts';
import { newId, type TrackRec } from './db.ts';
import { addTrack, nextPosition } from './library.ts';
import { error, log, warn } from './log.ts';
import { chosenMime } from './mime.ts';
import { errText, fmtBytes, fmtMs } from './ui.ts';

/** Extensions are listed so iOS doesn't grey out AIFF/FLAC (DESIGN.md §6.1). */
export const AUDIO_ACCEPT = 'audio/*,.wav,.wave,.aif,.aiff,.aifc,.mp3,.m4a,.flac';

const subs = new Set<(ids: string[]) => void>();
export const onImported = (fn: (ids: string[]) => void): void => { subs.add(fn); };

export async function importFiles(files: File[], onStatus: (s: string) => void): Promise<string[]> {
  const ids: string[] = [];
  const t0 = performance.now();
  for (let i = 0; i < files.length; i++) {
    const f = files[i];
    onStatus(`Saving file ${i + 1} of ${files.length}`);
    const format = await sniffBlob(f, f.name);
    if (!format) {
      warn(`Skipped "${f.name}": not WAV, AIFF, MP3, M4A or FLAC`);
      continue;
    }
    const mime = chosenMime(format);
    const fileId = newId();
    const track: TrackRec = {
      id: newId(), title: f.name.replace(/\.[^.]+$/, ''), fileName: f.name, format, mime, size: f.size,
      fileId, position: nextPosition(), addedAt: Date.now(),
    };
    const t1 = performance.now();
    try {
      await addTrack(track, { id: fileId, kind: 'audio', blob: new Blob([f], { type: mime }), size: f.size });
    } catch (e) {
      error(`Saving "${f.name}" failed: ${errText(e)}`);
      if ((e as DOMException)?.name === 'QuotaExceededError') {
        error(`Storage full: ${ids.length} of ${files.length} files saved`);
        break;
      }
      continue;
    }
    log(`Saved "${f.name}" (${fmtBytes(f.size)}, ${format}, ${mime}) in ${fmtMs(performance.now() - t1)}`);
    ids.push(track.id);
  }
  onStatus(`Saved ${ids.length} of ${files.length} in ${fmtMs(performance.now() - t0)}`);
  if (ids.length) for (const s of subs) s(ids);
  return ids;
}
