// Measurement worker (DESIGN.md §10.2–10.3). Reads the file from IndexedDB itself, so audio
// never passes through the main thread. WAV/AIFF: own PCM reader. MP3/FLAC/AAC: Mediabunny
// with WebCodecs. Anything Mediabunny can't decode (ALAC) is handed back as 'fallback'.

import { ALL_FORMATS, AudioSampleSink, BlobSource, Input } from 'mediabunny';
import { readPcmChunks, readPcmInfo } from '../shared/audio/pcm.ts';
import { LoudnessMeter, type LoudnessResult } from '../shared/loudness/meter.ts';
import { get, openDb, type FileRec, type TrackRec } from './db.ts';

export interface MeasureRequest { jobId: number; dbName: string; trackId: string }
export interface MeasureInfo { decodePath: string; codec: string; sampleRate: number; channels: number; durationSec: number }
export type MeasureValues = Omit<LoudnessResult, 'blockPower'>;
export type MeasureReply =
  | { jobId: number; type: 'progress'; progress: number }
  | { jobId: number; type: 'done'; info: MeasureInfo; values: MeasureValues; blockPower: Float32Array; ms: number }
  | { jobId: number; type: 'fallback'; reason: string; sampleRate: number | null; channels: number | null; codec: string | null }
  | { jobId: number; type: 'error'; error: string };

const scope = self as unknown as DedicatedWorkerGlobalScope;
const post = (m: MeasureReply, transfer: Transferable[] = []): void => scope.postMessage(m, transfer);

scope.onmessage = (e: MessageEvent<MeasureRequest>) => { void run(e.data); };

async function readFile(req: MeasureRequest): Promise<{ blob: Blob; format: TrackRec['format'] }> {
  const db = await openDb(req.dbName);
  try {
    const track = await get<TrackRec>(db, 'tracks', req.trackId);
    if (!track) throw new Error('Track not found');
    const file = await get<FileRec>(db, 'files', track.fileId);
    if (!file) throw new Error('File not found');
    return { blob: file.blob, format: track.format };
  } finally {
    db.close();
  }
}

async function run(req: MeasureRequest): Promise<void> {
  const { jobId } = req;
  try {
    const { blob, format } = await readFile(req);
    const t0 = performance.now();
    let last = 0;
    const progress = (p: number): void => {
      const now = performance.now();
      if (now - last < 250) return;
      last = now;
      post({ jobId, type: 'progress', progress: Math.min(1, Math.max(0, p)) });
    };

    let meter: LoudnessMeter;
    let decodePath: string;
    let codec: string;
    if (format === 'wav' || format === 'aiff') {
      const pcm = await readPcmInfo(blob);
      meter = new LoudnessMeter(pcm.sampleRate, pcm.channels);
      let done = 0;
      for await (const c of readPcmChunks(blob, pcm)) {
        meter.push(c.planar, c.frames);
        done += c.frames;
        progress(done / pcm.frames);
      }
      decodePath = 'pcm-reader';
      codec = pcm.codec;
    } else {
      const input = new Input({ source: new BlobSource(blob), formats: ALL_FORMATS });
      try {
        const track = await input.getPrimaryAudioTrack();
        if (!track) throw new Error('No audio track');
        const c = await track.getCodec();
        if (!c || !(await track.canDecode())) {
          post({
            jobId, type: 'fallback',
            reason: c ? `WebCodecs can't decode ${c} here` : 'codec unknown to Mediabunny (ALAC?)',
            sampleRate: await track.getSampleRate(), channels: await track.getNumberOfChannels(), codec: c,
          });
          return;
        }
        const duration = (await input.getDurationFromMetadata().catch(() => null)) ?? (await input.computeDuration());
        let m: LoudnessMeter | null = null;
        let bufs: Float32Array[] = [];
        for await (const s of new AudioSampleSink(track).samples()) {
          try {
            if (!m) m = new LoudnessMeter(s.sampleRate, s.numberOfChannels);
            else if (s.sampleRate !== m.sampleRate || s.numberOfChannels !== m.channels) throw new Error('Sample format changed mid-stream');
            const n = s.numberOfFrames;
            if (bufs.length !== s.numberOfChannels || bufs[0].length < n) bufs = Array.from({ length: s.numberOfChannels }, () => new Float32Array(n));
            for (let ch = 0; ch < s.numberOfChannels; ch++) s.copyTo(bufs[ch], { planeIndex: ch, format: 'f32-planar' });
            m.push(bufs, n);
            if (duration > 0) progress((s.timestamp + s.duration) / duration);
          } finally {
            s.close();
          }
        }
        if (!m) throw new Error('The decoder produced no audio');
        meter = m;
        decodePath = `mediabunny/${c}`;
        codec = c;
      } finally {
        input.dispose();
      }
    }
    const { blockPower, ...values } = meter.finish();
    post({
      jobId, type: 'done',
      info: { decodePath, codec, sampleRate: values.sampleRate, channels: values.channels, durationSec: values.frames / values.sampleRate },
      values, blockPower, ms: performance.now() - t0,
    }, [blockPower.buffer]);
  } catch (e) {
    post({ jobId, type: 'error', error: e instanceof Error ? `${e.name}: ${e.message}` : String(e) });
  }
}
