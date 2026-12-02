# Handoff — Phase 0 in progress

Paused 2026-12-02. Read this first, then `DESIGN.md` (approved, v4).

## Where things stand
- `DESIGN.md` is approved. We're in **Phase 0** (DESIGN.md §15.1): a bare test app on Ike's iPhone that checks what iOS allows before any real UI is built.
- All work is on branch **`phase-0`**. **Nothing has been pushed to GitHub yet.** Ask Ike before pushing or merging to `main`.
- Ike asked for commits to be spaced out: one commit per finished piece.
- Working tree is clean; 36 tests pass; `tsc --noEmit` is clean.

### Commits on `phase-0`
| Commit | What |
|---|---|
| `7c2aec1` | Approved design doc; `.gitignore` keeps `references/` and `test-audio/` out (repo is public) |
| `fac16a3` | Vite + TypeScript + Vitest setup; Mediabunny dependency |
| `9f8540f` | BS.1770 loudness meter, WAV/AIFF reader, format sniffing, ffmpeg comparison script |
| `b273f84` | Streaming presets (track/album gain rules) and lookahead peak limiter |
| `2d75cc7` | Store-only ZIP writer/reader with ZIP64 (for backups) |

## What's done and verified
- **Loudness meter** (`src/shared/loudness/meter.ts`): integrated, momentary/short-term max, sample peak, true peak, block powers. Against ffmpeg on Ike's two masters, the worst difference is 0.03 LU integrated and 0.03 dB true peak (targets were 0.1 / 0.2). ffmpeg itself matched Youlean exactly, so ffmpeg is the automated reference. About 1 s per song on the PC.
- **WAV/AIFF reader** (`src/shared/audio/pcm.ts`): streams via `Blob.slice`; handles FL Studio's extra chunks (`JUNK`, `smpl`, `acid`, `LIST`).
- **Presets** (`src/shared/loudness/presets.ts`): tested against Ike's numbers and Spotify's own example.
- **Limiter** (`src/shared/limiter/limiter.ts`): ceiling guaranteed in tests (spikes on either channel, sustained overload); constant 5 ms latency when bypassed.
- **ZIP** (`src/shared/zip/zip.ts`): round trip with and without ZIP64; damaged entries caught by CRC; output opens in Python's `zipfile` (all CRCs OK) and Windows `tar`.

## What's left in Phase 0
1. **Test app** at `/wip/spike/` (`spike/index.html` + `src/spike/`). Planned pieces:
   - Import into IndexedDB (typed Blobs), MIME probe (`canPlayType` plus a real `loadedmetadata` check per candidate MIME).
   - Player: Original mode (plain `<audio>`) and Loudness preview mode (`MediaElementSource → Gain → limiter worklet`), switched only by the user while keeping position and play/pause state; start check plus "Tap to retry"; auto-advance on `ended`; Media Session (metadata, artwork, play/pause/prev/next/seekto, position state); `navigator.audioSession.type = 'playback'`.
   - Limiter AudioWorklet wrapper around `PeakLimiter` (load with Vite's `?worker&url`).
   - Measurement worker: own PCM reader for WAV/AIFF; Mediabunny (`AudioSampleSink`) for MP3/FLAC/AAC; ALAC via `decodeAudioData` on the main thread (Mediabunny has no ALAC decoder). Logs decode path, time, and values.
   - Canvas: Mediabunny probe + conversion (720×1280 H.264, audio dropped) + poster frame, in a worker; looping muted video while audio plays.
   - Lyrics: minimal tap-to-sync (stamp `audio.currentTime` on pointer-down, undo, offset) and highlighted playback.
   - Backup: export ZIP (CRC in a worker, then a separate **Save** tap via share sheet *or* download); restore into **database slot B** (simulates a fresh install), staged with CRC checks, cancel, and a "damage one entry" option.
   - Storage: `persisted()` / `persist()` / `estimate()`.
   - Results checklist (Pass/Fail/N/A + note per test) and **Copy results as Markdown**, plus an event log that survives force-quit.
2. Root `index.html` placeholder; spike manifest (`id: /wip/spike/`, own DB names); placeholder icons (can be made with ffmpeg `drawtext`).
3. **Test files for the iPhone** (local only, in `test-audio/phase0/`), generated with ffmpeg from Ike's master: AIFF 24, MP3 320, AAC M4A, ALAC M4A (normal + long), FLAC 24, WAV 16 and 32-float, an 80 MB and a 300 MB WAV, and a short distinct beep track for auto-advance tests. Record ffmpeg reference values for each. Ike copies the folder to the iPhone (iCloud Drive).
4. `.github/workflows/deploy.yml` (`npm ci → tsc --noEmit → npm test → npm run build → deploy Pages`). Enable Pages with `gh api -X POST repos/ikeywikey/wip/pages -f build_type=workflow`. **Ask Ike before pushing.**
5. Ike runs the checklist on the iPhone and pastes the results. Record the two result tables in DESIGN.md §15.1; they decide the "Start in" default, decode paths, MIME table, and backup save path / multi-part.

After Phase 0 (DESIGN.md §17): UI design brief package for Claude Design (only once the spec is finished), then the official build plan.

## Notes for whoever picks this up
- **Toolchain:** Node 24, Vite 8.4.1, Vitest 5.1.2, TypeScript 7.0.2, Mediabunny 1.66.5. Node runs `.ts` directly, so shared code must be erasable TypeScript (`erasableSyntaxOnly`: no parameter properties, no enums). Imports use `.ts` extensions.
- **ffmpeg 9.1** is installed globally via winget (`Gyan.FFmpeg`). Terminals opened before the install don't see it on PATH; use `FFMPEG=<path>` or open a new terminal. For per-frame momentary/short-term values, ebur128 needs `framelog=info` (not `verbose`).
- **Mediabunny APIs checked against its .d.ts:** `Input({ source: new BlobSource(blob), formats: ALL_FORMATS })`, `getPrimaryAudioTrack()`, `canDecode()`, `new AudioSampleSink(track).samples()`, `sample.copyTo(dst, { planeIndex, format: 'f32-planar' })` then `sample.close()`; `Conversion.init({ input, output, video: { width, height, fit, bitrate, codec: 'avc' }, audio: { discard: true } })`; `new Output({ format: new Mp4OutputFormat(), target: new BufferTarget() })`; `CanvasSink(videoTrack, { width, height, fit }).getCanvas(t)`; `getDisplayWidth()/getRotation()/computePacketStats()`. Its audio codec list has no ALAC.
- **Privacy:** the repo is public. Never commit Ike's audio, screenshots, or track names with their loudness values. Real-file checks run locally: `npm run compare -- references/audio`.
- **Line endings:** `.gitattributes` enforces LF.

## Resume
```
git checkout phase-0
npm install
npm test
npx tsc --noEmit
npm run compare -- references/audio      # needs ffmpeg on PATH or FFMPEG=...
```
