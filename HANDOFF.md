# Handoff — Phase 0 test app live, waiting on Ike's iPhone run

Updated 2026-12-02 (session 3). Read this first, then `DESIGN.md` (approved, v4).

## Where things stand
- We're in **Phase 0** (DESIGN.md §15.1): a bare test app on Ike's iPhone that checks what iOS allows before any real UI is built.
- **The test app is finished**, smoke-tested in headless desktop Chrome, and **deployed**: https://ikeywikey.github.io/wip/spike/ . It now needs to run on the real iPhone.
- **`main` is on GitHub** (fast-forwarded from `phase-0`; the local `phase-0` branch points at the same commits and was never pushed). Every push to `main` deploys through GitHub Actions. Still ask Ike before pushing to `main`.
- **History was rewritten once, before the first push** (2026-12-02), to take Ike's master names out of every commit. Older notes may quote commit hashes that no longer exist. Don't rewrite history again now that it's public.
- Ike wants commits spaced out: one per finished piece.
- 36 tests pass; `tsc --noEmit` is clean; `npm run build` works; meter matches ffmpeg on every WAV/AIFF test file (worst 0.05 LU / 0.03 dB, 300 MB file included).

### Commits
| Commit | What |
|---|---|
| `d63f10f` … `8c18d5e` | Design doc; Vite/TS/Vitest; loudness meter + WAV/AIFF reader; presets + limiter; ZIP with ZIP64 |
| `86f5664` | Test page shell: root placeholder, `/wip/spike/` page + manifest + icons, results checklist with Copy as Markdown, event log surviving force-quit, storage panel, IndexedDB helpers (slot A `wip-spike`, slot B `wip-spike-b`) |
| `5eb4c05` | Import (typed Blobs, plays the stored copy), MIME probe, player: Original / Loudness preview, limiter worklet, start check + Tap to retry, auto-advance from `ended`, Media Session (artwork as blob / data / file URL), `audioSession`, resume |
| `bfbdaba` | Measurement worker (reads IndexedDB itself): own PCM reader, Mediabunny/WebCodecs for MP3/FLAC/AAC, `decodeAudioData` fallback for ALAC at the file's own rate; crash markers |
| `0ef0622` | Canvas: probe → H.264 inside 720×1280, audio dropped, poster from first frame; loops only while audio plays and the page is visible; original kept in memory for color comparison |
| `ff73a08` | Lyrics tap-to-sync (pointer-down stamps, undo, shift all, highlight, tap to seek) |
| `f3ff21f` | Backup: export ZIP (CRC in worker), size ×N option, damage-one-entry option, save via share sheet or download (separate taps); restore into empty slot B with full check first, delete slot B on any failure/cancel, wipe after an interrupted restore |
| `9a11972` | `npm run make-test-audio` (test set + `reference.md`); ffmpeg parsing shared in `scripts/ebur128.ts` |
| `f6b71a9` | `.github/workflows/deploy.yml` (main or manual: `npm ci → tsc → test → build → Pages`) |
| `e6cdcca`, `ad2e883` | Polish: text glyphs instead of emoji on iOS, local date in the report |

### Verified in headless Chrome (desktop, not iOS)
Import; play; start check; Original ↔ preview switch keeps position and play state (worklet loads ~70 ms); A/B; Loud; next; auto-advance on `ended`; resume after reload; MIME probe; measurement of WAV/MP3/FLAC/AAC matches ffmpeg (ALAC can't be decoded by Chrome — expected; Safari should); canvas conversion of H.264, rotated, and HEVC clips with poster, plays/pauses with audio, survives reload; lyrics sync/undo/shift/highlight; backup export → download → restore into B (canvas, lyrics, analysis restored; B plays); non-empty B refused; damaged backup refused; cancel during a 468 MB restore leaves B empty; ZIPs pass Python `zipfile` (damaged one flagged) and Windows `tar`. Report generates; no horizontal scroll at 390 px.

How it was driven: Chrome headless with `--remote-debugging-port`, a small Node DevTools-protocol script (`Runtime.evaluate` with `userGesture: true`, `DOM.setFileInputFiles`, `Page.setDownloadBehavior`) against `npx vite preview`. The script lived in the session scratchpad (not in the repo); rewrite it if needed.

### Test files (local only)
`test-audio/phase0/` (git-ignored, ~950 MB, 14 files + `reference.md`), made from Master B (main) and Master A:
copies of both masters, AIFF 24, MP3 320, AAC 256, ALAC (2:48, 8 min, 17 min), FLAC 24, WAV 16, WAV 32 float, 80 MB WAV, 300 MB WAV, 45 s beep track.
Re-make: `FFMPEG=<path> npm run make-test-audio -- "references/audio/<Master B>.wav" "references/audio/<Master A>.wav"` (add `--force` to overwrite).
Master A = the −8.5 LUFS master, Master B = the −11.8 LUFS one (DESIGN.md §10.4). The real file names are in `references/audio/`. Keep them out of commits.

## Done in session 3
1. **Privacy:** Ike's master names replaced by Master A / Master B in DESIGN.md §10.4, `tests/presets-limiter.test.ts` and this file, in every commit (history rewritten with `git filter-branch` before the first push; each rewritten commit differs only in those lines).
2. **Deploy:** GitHub Pages enabled with "GitHub Actions" as the source; `main` pushed; the workflow built and deployed.

## Then: Ike runs Phase 0 on the iPhone
1. Copy `test-audio/phase0` to iCloud Drive (e.g. a `wip-test` folder).
2. Safari → `https://ikeywikey.github.io/wip/spike/` → Share → Add to Home Screen → open **wip test** from the icon.
3. Library → Add files (all test files). Measurement runs on its own; run the MIME probe.
4. Work through the Results checklist (Original and Preview columns), mark "Plays?" per file, canvas with a real portrait HDR clip with sound, lyrics on speaker then AirPods, backup with Size ×N set so the ZIP matches the real library size (×N repeats only the audio).
5. Fill in Device, tap **Copy results as Markdown**, paste into the chat.
6. We compare the file table against `test-audio/phase0/reference.md`, then record the two result tables in DESIGN.md §15.1 (they decide Start in, decode paths, MIME table, backup save path / multi-part). Keep track names out of anything committed.

After Phase 0 (DESIGN.md §17): UI design brief package for Claude Design (only once the spec is finished), then the official build plan.

## Notes for whoever picks this up
- **Windows drive-letter quirk:** if the shell's path starts with lowercase `c:\` (VS Code does this), Vitest loads twice and *every* suite fails with `Cannot read properties of undefined (reading 'config')`. Run from `C:\…` (Git Bash: `cd /C/Users/ikey/Documents/projects/wip`).
- **ffmpeg 9.1** isn't on PATH in older terminals: `C:\Users\ikey\AppData\Local\Microsoft\WinGet\Packages\Gyan.FFmpeg_Microsoft.Winget.Source_8wekyb3d8bbwe\ffmpeg-9.1-full_build\bin\ffmpeg.exe` (use `FFMPEG=<path>`). `-display_rotation` is an input option.
- **Escapes:** typing `\uXXXX` through the edit tools inserts the raw character; use `String.fromCharCode(…)` in code instead.
- **Toolchain:** Node 24, Vite 8.4.1, Vitest 5.1.2, TypeScript 7.0.2, Mediabunny 1.66.5. Shared code must be erasable TypeScript (no parameter properties, no enums). Imports use `.ts` extensions. `src/spike/db.ts` is imported by workers: keep it free of DOM/localStorage.
- **Vite:** public files are referenced root-absolute (`/spike/…`) and get `/wip/` at build. Workers use `new Worker(new URL('./x.ts', import.meta.url), { type: 'module' })`; the worklet uses `?worker&url` and bundles standalone (checked: no imports).
- **IndexedDB:** never await non-IDB work inside an open transaction (it commits early) — read first, then open the transaction.
- **Mediabunny APIs used** (checked against its .d.ts): `Input`/`BlobSource`/`ALL_FORMATS`, `getPrimaryAudioTrack/VideoTrack`, `getCodec/getSampleRate/getNumberOfChannels/canDecode`, `AudioSampleSink.samples()` + `copyTo(..., { planeIndex, format: 'f32-planar' })` + `close()`, `getDurationFromMetadata/computeDuration/getFirstTimestamp/getMimeType`, video `getDisplayWidth/Height/getRotation/hasHighDynamicRange/getColorSpace/computePacketStats(n)`, `Conversion.init({ video: { width, height, fit, codec: 'avc', bitrate }, audio: { discard: true } })`, `isValid/discardedTracks[].reason/onProgress/execute`, `Output` + `Mp4OutputFormat({ fastStart: 'in-memory' })` + `BufferTarget` (`output.target.buffer`), `CanvasSink(track, { width, height, fit }).getCanvas(t)`. No ALAC decoder.
- **Privacy:** the repo is public. Never commit Ike's audio, screenshots, or track names with their loudness values. Real-file checks run locally: `npm run compare -- references/audio` or `-- test-audio/phase0`.
- **Line endings:** `.gitattributes` enforces LF.

## Resume
```
cd /C/Users/ikey/Documents/projects/wip     # uppercase C (see quirk above)
git checkout main
npm test && npx tsc --noEmit && npm run build
npm run build && npx vite preview           # http://localhost:4173/wip/spike/
```
