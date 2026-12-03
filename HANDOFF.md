# Handoff — Phase 0 in progress

Paused 2026-12-02 (second session) for a computer restart. Read this first, then `DESIGN.md` (approved, v4).

## Where things stand
- `DESIGN.md` is approved. We're in **Phase 0** (DESIGN.md §15.1): a bare test app on Ike's iPhone that checks what iOS allows before any real UI is built.
- All work is on branch **`phase-0`**. **Nothing has been pushed to GitHub yet.** Ask Ike before pushing or merging to `main`.
- Ike asked for commits to be spaced out: one commit per finished piece.
- 36 tests pass; `tsc --noEmit` is clean; `npm run build` works; meter still matches ffmpeg (worst 0.03 LU / 0.03 dB).

### Commits on `phase-0`
| Commit | What |
|---|---|
| `7c2aec1` | Approved design doc; `.gitignore` keeps `references/` and `test-audio/` out (repo is public) |
| `fac16a3` | Vite + TypeScript + Vitest setup; Mediabunny dependency |
| `9f8540f` | BS.1770 loudness meter, WAV/AIFF reader, format sniffing, ffmpeg comparison script |
| `b273f84` | Streaming presets (track/album gain rules) and lookahead peak limiter |
| `2d75cc7` | Store-only ZIP writer/reader with ZIP64 (for backups) |
| `abde18c` | First handoff notes |
| `982afc9` | **Test page shell**: root `index.html` placeholder; `spike/index.html`; `public/spike/manifest.webmanifest` (`id: /wip/spike/`) + placeholder icons (ffmpeg drawtext); `src/spike/` → `ui.ts` (DOM helpers), `log.ts` (log in localStorage + crash markers), `log-view.ts` (launch/lifecycle logging), `db.ts` (IndexedDB, slot A `wip-spike` / slot B `wip-spike-b`, record types), `results.ts` (checklist, `addReport()` registry, Copy as Markdown), `storage.ts`, `main.ts`, `style.css`, `env.d.ts`. `vite.config.ts` defines `__BUILD__` (git hash + date). |

### Uncommitted (piece 2, half done — on disk, not committed)
- `src/spike/library.ts` — in-memory items `{ track, blob }` of the active slot (so taps reach Blobs synchronously), add/save/delete, slot switch, `closeSlot()`.
- `src/spike/mime.ts` — MIME probe (all elements created + `load()` synchronously in the tap; candidates + `''` + `application/octet-stream`); `chosenMime()` used by import.
- `src/spike/limiter-worklet.ts` — AudioWorklet around `PeakLimiter`; port message `{ ceilingDb }`; posts `{ minGain }` ~4/s.
- **Still to write for piece 2:** `import.ts`, `player.ts`, a Library section and a Player section in `main.ts`. Then tsc + build + commit ("Add import, MIME probe, and player to the test page").

## Plan for the rest of Phase 0 (decided in session 2)

**Player (`player.ts`)** — module state, no classes needed.
- Queue = library order, wraps around (repeat all) so a 10-min locked test keeps advancing.
- Original: plain `new Audio()`, created inside the play tap. Preview: `AudioContext` created + `resume()` in the tap (1 s timeout → fail), new element → `MediaElementSource → Gain → limiter → destination`.
- First preview switch: call `el.play()` in the tap (unlocks the element) but connect the output only once `addModule(limiterUrl)` resolves (that is the "short gap"). If the worklet fails or takes > 3 s, connect gain → destination directly and log it (Loud disabled); splice the limiter in if it loads late.
- Each mode switch = new element, same position and play/pause state; log tap → `playing` time.
- Start check: `play()` rejects, or `currentTime` unchanged after 2 s → status `failed` → "Tap to retry" (fresh element; in preview also close and recreate the context).
- Seek on a new element: set `currentTime` right after `src`, re-apply on `loadedmetadata` if it didn't stick (log which).
- `ended` → set next Blob URL as `src` and `play()` in the same handler (same element, stays connected in preview). Prev: restart if > 3 s.
- Gain: `trackGainDb(preset, I, TP)`, ramp `setTargetAtTime(g, t, 0.01)`; A/B flips to Off (unity); limiter ceiling −1 dB only for Spotify Loud, else null. Show requested gain and limiter min gain.
- Media Session: metadata (title, artist "ikewyd", album "wip test", artwork), handlers play/pause/previoustrack/nexttrack/seekto, seekbackward/seekforward = null, `setPositionState` on loadedmetadata/play/pause/seeked/track change, `playbackState`. Artwork source selectable for testing: generated 512 px PNG as **blob URL** / **data URL** / static `icons/icon-512.png`.
- `navigator.audioSession.type = 'playback'` at boot, log before/after.
- Save `{ trackId, positionSec, mode, preset, artwork }` to localStorage on pause, track change, every 5 s, `visibilitychange` hidden, `pagehide`; restore paused on launch.
- Log element events (play, playing, pause, ended, error, stalled, waiting, emptied, loadedmetadata, seeked) and context `statechange`. "No sound? → Play original" button.

**Import (`import.ts`)**: picker `accept="audio/*,.wav,.wave,.aif,.aiff,.aifc,.mp3,.m4a,.flac"`, `sniffBlob`, `new Blob([file], { type: chosenMime(fmt) })`, one transaction per file, log save time per file, stop on `QuotaExceededError`, then queue measurement. Library rows: title, format, MIME, size, measure values, a "Plays?" mark per file (results key `file:<trackId>`), Share (navigator.share with original name — the 80 MB download test) and Delete.

**Piece 3 — measurement** (`measure-worker.ts` + `measure.ts`): worker opens the IDB itself (`db.ts` must stay DOM-free), WAV/AIFF via own reader, else Mediabunny `AudioSampleSink` (init the meter lazily from the first sample's rate/channels). If codec is null (ALAC) or `canDecode()` false → reply `fallback` with sample rate → main thread `decodeAudioData` on an `OfflineAudioContext` at the file's own rate (no resampling), meter in slices with yields. Set crash markers `measuring` / `decoding` (shown at next launch = the ALAC budget finding). Save measure on the track, blockPower in `analysis`. Report table: file, format, MIME, size, plays, decode path, time, I, M, S, SP, TP.

**Piece 4 — canvas** (`canvas-worker.ts` + `canvas.ts`): probe (codec, display size, rotation, HDR, duration, bitrate via `computePacketStats`, audio track), fit inside 720×1280 keeping aspect (even dims), `Conversion.init({ video: { width, height, fit: 'fill', codec: 'avc', bitrate: 2e6 }, audio: { discard: true } })`, `Mp4OutputFormat({ fastStart: 'in-memory' })` + `BufferTarget`; poster via `CanvasSink.getCanvas(firstTimestamp)` → `OffscreenCanvas.convertToBlob('image/jpeg', 0.82)`. Store in slot (kv `canvas` = `CanvasRec`). Muted/playsinline/loop video shown while audio plays and page visible; toggle original vs converted to compare HDR colors.

**Piece 5 — lyrics** (`lyrics.ts`): textarea, Sync (plays current track from 0 in the tap), TAP area on pointer-down stamps `currentTime`, Undo seeks 3 s before the cleared stamp, ±0.1 s shift all, rAF highlight, tap line to seek. Stored on `track.lyrics`.

**Piece 6 — backup** (`crc-worker.ts` + `backup.ts`): export slot A → CRC per unique file in a worker → `buildZip` with `wip.json`, `files/<id>.<ext>`, `analysis/<trackId>.bin`. Options: **size multiplier** (repeat audio entries as `extra/…` to simulate Ike's real library size without using storage) and **damage one entry** (flip one byte, keep the old CRC). Then two separate taps: Save via share sheet (`new File` + `navigator.share`, marker `sharing`) / Save via download (`<a download>`). Restore: only into empty slot B; read directory + `wip.json`, check references, CRC every entry in the worker (cancel = terminate), then write files one per transaction, records last; any failure or cancel → `deleteDb(wip-spike-b)`. Marker `restoring`: if still set at launch, wipe slot B. Afterwards compare slot A count/bytes with the export manifest. Slot switch in Library to play from B.

**Then:** `scripts/make-test-audio.ts` (piece 7; output to git-ignored `test-audio/phase0/` + `reference.md` with ffmpeg values; formats per the list below), `.github/workflows/deploy.yml` (piece 8), smoke-test in desktop Chrome (`npm run dev`), then ask Ike about pushing.

Test files to generate (from Ike's masters, local only): AIFF 24, MP3 320, AAC M4A, ALAC M4A (normal, ~8 min, ~17 min to bracket the decode budget), FLAC 24, WAV 16 and 32-float, an 80 MB and a 300 MB WAV, and a ~45 s distinct beep track for auto-advance.

## Before pushing: ask Ike
1. **Privacy:** DESIGN.md §10.4 (and line 662) and `tests/presets-limiter.test.ts` line 10 name Ike's masters next to their loudness values. The privacy rule says that shouldn't be public. Offer to anonymize ("Master A/B") — and, since nothing is pushed yet, optionally rewrite history so the old commits don't carry it.
2. **Deploy branch:** Pages deploys from `main` by default. Merge `phase-0` → `main`, or deploy the branch?
3. Then enable Pages: `gh api -X POST repos/ikeywikey/wip/pages -f build_type=workflow`.

## Notes for whoever picks this up
- **Windows drive-letter quirk:** if the shell's path starts with lowercase `c:\` (VS Code does this), Vitest loads twice and *every* suite fails with `Cannot read properties of undefined (reading 'config')`. Run from `C:\…` (Git Bash: `cd /C/Users/ikey/Documents/projects/wip`). Not a code problem.
- **ffmpeg 9.1** isn't on PATH in older terminals. Full path: `C:\Users\ikey\AppData\Local\Microsoft\WinGet\Packages\Gyan.FFmpeg_Microsoft.Winget.Source_8wekyb3d8bbwe\ffmpeg-9.1-full_build\bin\ffmpeg.exe` (use `FFMPEG=<path>`). For per-frame values ebur128 needs `framelog=info`.
- **Toolchain:** Node 24, Vite 8.4.1, Vitest 5.1.2, TypeScript 7.0.2, Mediabunny 1.66.5. Shared code must be erasable TypeScript (no parameter properties, no enums). Imports use `.ts` extensions.
- **Vite paths:** reference `public/` files with root-absolute paths (`/spike/…`); Vite adds `/wip/` at build (checked).
- **Mediabunny APIs checked against its .d.ts:** `Input({ source: new BlobSource(blob), formats: ALL_FORMATS })`, `getPrimaryAudioTrack()/getPrimaryVideoTrack()`, `track.getCodec()/getSampleRate()/getNumberOfChannels()/canDecode()`, `new AudioSampleSink(track).samples()`, `sample.copyTo(dst, { planeIndex, format: 'f32-planar' })` then `sample.close()`; `input.getDurationFromMetadata()/computeDuration()/getFirstTimestamp()/getMimeType()`; video `getDisplayWidth()/getDisplayHeight()/getRotation()/hasHighDynamicRange()/getColorSpace()/computePacketStats(n).averageBitrate`; `Conversion.init({ input, output, video, audio: { discard: true } })`, `conv.isValid`, `conv.discardedTracks[].reason`, `conv.onProgress`, `execute()`; `new Output({ format: new Mp4OutputFormat({ fastStart: 'in-memory' }), target: new BufferTarget() })`, `output.target.buffer`; `new CanvasSink(track, { width, height, fit }).getCanvas(t)` → `{ canvas }`. Its audio codec list has no ALAC.
- **Privacy:** the repo is public. Never commit Ike's audio, screenshots, or track names with their loudness values. Real-file checks run locally: `npm run compare -- references/audio`.
- **Line endings:** `.gitattributes` enforces LF.

## Resume
```
cd /C/Users/ikey/Documents/projects/wip     # uppercase C (see quirk above)
git checkout phase-0
git status                                  # expect the 3 uncommitted piece-2 files
npm test
npx tsc --noEmit
FFMPEG=<path above> npm run compare -- references/audio
```
