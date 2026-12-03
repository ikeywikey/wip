// CRC-32 of a Blob, read in 1 MB chunks, off the main thread (backup export and restore checks).

import { crc32Blob } from '../shared/zip/zip.ts';

export interface CrcRequest { id: number; blob: Blob }
export type CrcReply =
  | { id: number; type: 'progress'; bytes: number }
  | { id: number; type: 'done'; crc: number }
  | { id: number; type: 'error'; error: string };

const scope = self as unknown as DedicatedWorkerGlobalScope;
const post = (m: CrcReply): void => scope.postMessage(m);

scope.onmessage = async (e: MessageEvent<CrcRequest>) => {
  const { id, blob } = e.data;
  try {
    let bytes = 0;
    let last = 0;
    const crc = await crc32Blob(blob, (n) => {
      bytes += n;
      const now = performance.now();
      if (now - last > 200) {
        last = now;
        post({ id, type: 'progress', bytes });
      }
    });
    post({ id, type: 'done', crc });
  } catch (err) {
    post({ id, type: 'error', error: err instanceof Error ? `${err.name}: ${err.message}` : String(err) });
  }
};
