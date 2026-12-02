// Audio format detection from magic bytes, plus MIME types.

export type AudioFormat = 'wav' | 'aiff' | 'mp3' | 'm4a' | 'flac';

/** MIME type stored on the Blob (Phase 0 confirms which strings Safari plays). */
export const MIME: Record<AudioFormat, string> = {
  wav: 'audio/wav',
  aiff: 'audio/aiff',
  mp3: 'audio/mpeg',
  m4a: 'audio/mp4',
  flac: 'audio/flac',
};

/** Alternative MIME strings tried in Phase 0. */
export const MIME_CANDIDATES: Record<AudioFormat, string[]> = {
  wav: ['audio/wav', 'audio/x-wav', 'audio/wave', 'audio/vnd.wave'],
  aiff: ['audio/aiff', 'audio/x-aiff'],
  mp3: ['audio/mpeg', 'audio/mp3'],
  m4a: ['audio/mp4', 'audio/x-m4a', 'audio/aac'],
  flac: ['audio/flac', 'audio/x-flac'],
};

const ascii = (b: Uint8Array, at: number, len: number): string =>
  String.fromCharCode(...b.subarray(at, at + len));

/** Identify the format from the first bytes (at least 12). The file name is only a fallback hint. */
export function sniffFormat(head: Uint8Array, fileName = ''): AudioFormat | null {
  if (head.length >= 12) {
    const a = ascii(head, 0, 4);
    const b = ascii(head, 8, 4);
    if ((a === 'RIFF' || a === 'RF64') && b === 'WAVE') return 'wav';
    if (a === 'FORM' && (b === 'AIFF' || b === 'AIFC')) return 'aiff';
    if (a === 'fLaC') return 'flac';
    if (ascii(head, 4, 4) === 'ftyp') return 'm4a';
    if (ascii(head, 0, 3) === 'ID3') return 'mp3';
    // MPEG audio frame sync, layer bits must not be 00 (that would be ADTS AAC)
    if (head[0] === 0xff && (head[1] & 0xe0) === 0xe0 && (head[1] & 0x06) !== 0) return 'mp3';
  }
  const ext = fileName.toLowerCase().split('.').pop() ?? '';
  if (ext === 'wav' || ext === 'wave') return 'wav';
  if (ext === 'aif' || ext === 'aiff' || ext === 'aifc') return 'aiff';
  if (ext === 'mp3') return 'mp3';
  if (ext === 'm4a' || ext === 'mp4') return 'm4a';
  if (ext === 'flac') return 'flac';
  return null;
}

export async function sniffBlob(blob: Blob, fileName = ''): Promise<AudioFormat | null> {
  const head = new Uint8Array(await blob.slice(0, 64).arrayBuffer());
  return sniffFormat(head, fileName);
}
