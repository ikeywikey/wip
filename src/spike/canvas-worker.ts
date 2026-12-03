// Canvas conversion worker (DESIGN.md §8.3, Phase 0 version): probe the video, convert it to
// H.264 inside 720×1280 keeping the aspect ratio, drop audio, then grab a JPEG poster from the
// output's first frame (which also checks that the output decodes).

import { ALL_FORMATS, BlobSource, BufferTarget, CanvasSink, Conversion, Input, Mp4OutputFormat, Output, type InputVideoTrack } from 'mediabunny';

export interface CanvasRequest { jobId: number; blob: Blob; maxLong: number; maxShort: number; bitrate: number }
export interface VideoInfo {
  container: string;
  codec: string | null;
  width: number;
  height: number;
  rotation: number;
  hdr: boolean;
  colorSpace: string;
  durationSec: number;
  bitrate: number | null;
  hasAudio: boolean;
  canDecode: boolean;
  size: number;
}
export type CanvasReply =
  | { jobId: number; type: 'info'; info: VideoInfo }
  | { jobId: number; type: 'progress'; progress: number }
  | { jobId: number; type: 'done'; video: Blob; poster: Blob; out: VideoInfo; ms: number }
  | { jobId: number; type: 'error'; error: string };

const scope = self as unknown as DedicatedWorkerGlobalScope;
const post = (m: CanvasReply): void => scope.postMessage(m);

async function describe(input: Input, video: InputVideoTrack, size: number): Promise<VideoInfo> {
  const cs = await video.getColorSpace();
  const stats = await video.computePacketStats(300).catch(() => null);
  return {
    container: await input.getMimeType(),
    codec: await video.getCodec(),
    width: await video.getDisplayWidth(),
    height: await video.getDisplayHeight(),
    rotation: await video.getRotation(),
    hdr: await video.hasHighDynamicRange(),
    colorSpace: `${cs.primaries ?? '?'}/${cs.transfer ?? '?'}/${cs.matrix ?? '?'}${cs.fullRange ? '/full' : ''}`,
    durationSec: await input.computeDuration(),
    bitrate: stats ? stats.averageBitrate : null,
    hasAudio: (await input.getPrimaryAudioTrack()) !== null,
    canDecode: await video.canDecode(),
    size,
  };
}

/** Scale down (never up) so the long side ≤ maxLong and the short side ≤ maxShort; even sizes for H.264. */
function fit(w: number, h: number, maxLong: number, maxShort: number): { w: number; h: number } {
  const s = Math.min(1, maxLong / Math.max(w, h), maxShort / Math.min(w, h));
  const even = (x: number): number => Math.max(2, Math.round((x * s) / 2) * 2);
  return { w: even(w), h: even(h) };
}

scope.onmessage = (e: MessageEvent<CanvasRequest>) => { void run(e.data); };

async function run(req: CanvasRequest): Promise<void> {
  const { jobId } = req;
  const t0 = performance.now();
  try {
    const input = new Input({ source: new BlobSource(req.blob), formats: ALL_FORMATS });
    const video = await input.getPrimaryVideoTrack();
    if (!video) throw new Error('No video track');
    const info = await describe(input, video, req.blob.size);
    post({ jobId, type: 'info', info });
    if (!info.canDecode) throw new Error(`This phone can't decode ${info.codec ?? 'this video'} with WebCodecs`);

    const size = fit(info.width, info.height, req.maxLong, req.maxShort);
    const output = new Output({ format: new Mp4OutputFormat({ fastStart: 'in-memory' }), target: new BufferTarget() });
    const conv = await Conversion.init({
      input, output,
      video: { width: size.w, height: size.h, fit: 'fill', codec: 'avc', bitrate: req.bitrate },
      audio: { discard: true },
    });
    if (!conv.isValid) {
      throw new Error(`Conversion not possible: ${conv.discardedTracks.map((d) => `${d.track.type} ${d.reason}`).join(', ')}`);
    }
    conv.onProgress = (p) => post({ jobId, type: 'progress', progress: p });
    await conv.execute();
    input.dispose();
    const buf = output.target.buffer;
    if (!buf) throw new Error('Conversion produced no output');
    const out = new Blob([buf], { type: 'video/mp4' });

    // Check the output: probe it and decode its first frame for the poster.
    const check = new Input({ source: new BlobSource(out), formats: ALL_FORMATS });
    try {
      const v2 = await check.getPrimaryVideoTrack();
      if (!v2) throw new Error('Output has no video track');
      const outInfo = await describe(check, v2, out.size);
      const sink = new CanvasSink(v2, { width: outInfo.width, height: outInfo.height, fit: 'fill' });
      const frame = await sink.getCanvas(await v2.getFirstTimestamp());
      if (!frame) throw new Error("Output's first frame doesn't decode");
      const canvas = frame.canvas as OffscreenCanvas;
      const poster = await canvas.convertToBlob({ type: 'image/jpeg', quality: 0.82 });
      post({ jobId, type: 'done', video: out, poster, out: outInfo, ms: performance.now() - t0 });
    } finally {
      check.dispose();
    }
  } catch (e) {
    post({ jobId, type: 'error', error: e instanceof Error ? `${e.name}: ${e.message}` : String(e) });
  }
}
