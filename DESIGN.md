# wip — Design Document

Status: **draft v4, ready for approval**. No app code until this is approved.

wip is a private iPhone web app (PWA) for listening to and organizing unreleased music. It's installed from Safari to the home screen, keeps all audio on the phone, and is hosted as static files on GitHub Pages.

Key decisions:
- Supports iOS 26.0 and later. First test target: Ike's iPhone on iOS 26.7.3. Later iOS versions are an ongoing target; a version counts as tested only after a recorded run.
- Listening screens follow Spotify's layout and behavior closely; library and project screens follow [untitled]'s flow. Both use wip's own icons, colors, and wordmark.
- The "phone widget" is the iOS Now Playing widget, filled in through the Media Session API.
- Everything is stored in IndexedDB. Moving to a new phone = Export backup on the old phone, Restore on the new one.
- Vanilla TypeScript + Vite. One runtime library: Mediabunny (audio decoding, canvas video conversion).
- A Phase 0 test on the real iPhone comes before any UI work. Its results decide the playback engine default, decoders, and backup limits (§15.1).

---

## 1. Goals and non-goals

### Goals
- Organize work-in-progress music into projects, tracks, and versions.
- Play projects with a Spotify-style player: mini player, now-playing view, canvases, synced lyrics, lock-screen controls, resume.
- Write or import lyrics per track and sync them by tapping along.
- Preview how a song would be level-matched on Spotify, Apple Music, YouTube, and Tidal, with instant A/B against the master.
- Feel like a native iPhone app: fast, smooth, dark.
- Keep the music on the phone, with a backup file for moving to a new phone.
- Zero running cost: static hosting, no backend, no accounts.

### Non-goals
- Native iOS app, App Store, TestFlight, home-screen widgets (WidgetKit needs a native app).
- Cloud sync, share links, collaboration, accounts. (Saving a file out through the iOS share sheet, for Download and Export backup, is allowed.)
- Receiving files from the share sheet or AirDrop directly (iOS doesn't allow it for web apps).
- Simulating streaming codecs (Ogg Vorbis, AAC). Loudness only.
- Editing audio, EQ, gapless playback, word-by-word lyric sync.
- Android and desktop support beyond "it probably works".
- Copying [untitled]'s or Spotify's logos, fonts, brand colors, or code.

### Later (not in v1)
Up Next queue sheet, swipe on the mini player to skip, Copy as LRC, explicit badge, manual tint color, per-project export, merging a backup into a non-empty library, multi-part backups (only if Phase 0 shows the library is too big for one file), waveform scrubber.

---

## 2. Main user flows

### 2.1 First install
1. Open `https://ikeywikey.github.io/wip/` in Safari.
2. In a Safari tab, wip shows only an **Install** screen: "Tap Share → Add to Home Screen, then open wip from your home screen." So music can't be imported into Safari's separate storage by mistake.
3. Open wip from the home screen. It requests persistent storage and shows a one-time note: "Your music lives only in this app. Deleting the icon deletes it. Settings → Export backup keeps a copy."
4. Empty library with two actions: **New project** and **Restore from backup** (§9).

### 2.2 Import
1. In a project, tap **Add tracks**. The iOS file picker opens; multi-select files.
2. wip checks each file's format and name ("song v2.wav" → version 2 of "song").
3. If a file looks like a new version of an existing track, or several files share a base name, an **Import review** sheet shows the planned action per file, which can be changed. Otherwise files import straight away.
4. Files are saved one at a time ("Saving file 2 of 5"); each row appears as soon as its file is saved.
5. Loudness is measured in the background, one file at a time ("Measuring 42%").

### 2.3 Organize
- Reorder tracks with the drag handle.
- Track menu: Rename, Versions, Add new version, Replace audio, Lyrics, Canvas, Move to project, Delete.
- Project menu: Rename, Artist name, Change cover, Remove cover, Delete project.
- Versions sheet: make any version current (revert), download a version's file, rename a label, play a specific version, replace or delete a version.
- wip keeps the last 3 versions of each track (Settings → Versions to keep). Adding a 4th asks to remove the oldest one, with a chance to download it first.

### 2.4 Listen
1. Tap **Play** or **Shuffle** on a project, or tap a track (plays the project in order from that track).
2. The mini player appears at the bottom. Tap it to open the now-playing view; swipe down to close.
3. The now-playing view shows the canvas (if any) behind everything, the controls, and below them the lyrics, loudness, and versions cards.
4. The lock screen and Control Center show the iOS Now Playing widget.
5. Close and reopen: the mini player shows the last track, paused at the saved position.

### 2.5 Lyrics
1. Track menu → Lyrics → paste or type lyrics, or import a `.txt` / `.lrc` file.
2. Tap **Sync**. The song plays; tap the big button as each line starts. Undo steps back one line.
3. Review: play back with highlighting; nudge a line ±0.1 s or shift all lines.
4. In the player, the lyrics card follows the song. Expand for full-screen lyrics; tap a line to jump there.

### 2.6 Canvas
1. Track menu → Canvas → pick a video or image (Photos or Files).
2. wip compresses it only as much as needed and shows the result ("12.4 MB → 1.9 MB" or "Kept original").
3. The canvas loops behind the now-playing view for that track.

### 2.7 Loudness A/B
1. Tap the loudness line under the controls to pick a preset: Off, Spotify Quiet/Normal/Loud, Apple Music, YouTube, Tidal.
2. If the player is in Original mode, picking any preset other than Off turns on the loudness preview (§5.2): a short gap the first time, same position.
3. After that, preset changes and **A/B** are instant. Inside the preview, **Off** means unity gain (your master, still through the preview chain) and A/B flips between Off and the chosen preset. The loudness card shows the master's LUFS and true peak, and the gain each platform would apply.

### 2.8 Move to a new phone
1. Old phone: Settings → **Export backup**. wip prepares the file ("Preparing backup… 40%"), then shows **Save backup** → save to Files / iCloud Drive or AirDrop it.
2. New phone: install wip from the same URL, open it, tap **Restore from backup**, pick the file.
3. wip checks the whole file, then the library appears: projects, tracks, versions, audio, covers, canvases, lyrics and timings, loudness results, settings.
4. Keep the old phone's library until the new one is checked.

---

## 3. Screens

### Visual language
- Listening screens (mini player, now playing, full-screen lyrics) follow Spotify's layout, sizes, and gestures, matched to the screenshots in `references/images/`.
- Library and project screens follow [untitled]'s simple dark flow.
- wip's own identity: lowercase "wip" wordmark, own accent color, open-source icons (e.g. Lucide), system font (SF Pro via `system-ui`). No Spotify or [untitled] logos, fonts, or brand colors.
- Near-black background, white text, grey secondary text. Each project gets a color taken from its cover; it tints the mini player, the player background, and the lyrics card, like Spotify.
- Tap targets ≥ 44 pt; safe areas respected.

Exact colors, type, and icons come from the UI design phase (§17).

Animation tokens: `--ease-ios: cubic-bezier(0.32, 0.72, 0, 1)`; `--spring`: a fixed CSS `linear()` spring with slight overshoot. Durations: press 100/200 ms, icon morph 150 ms, row slide 200 ms, page 300 ms, sheets and player 320–350 ms.

### 3.1 Install screen (Safari tab only)
```
┌─────────────────────────────┐
│            wip              │
│  Add wip to your Home       │
│  Screen to use it.          │
│  1. Tap [Share]             │
│  2. Add to Home Screen      │
│  3. Open wip from the icon  │
└─────────────────────────────┘
```
Fade-in only. Dev builds add a "Continue in Safari" link; production doesn't.

### 3.2 Library
```
┌─────────────────────────────┐
│ wip                      ⚙︎ │
│ ┌───────────┐ ┌───────────┐ │
│ │   cover   │ │   cover   │ │
│ └───────────┘ └───────────┘ │
│ Night Drive   Beat Tape 3   │
│ 8 tracks      3 tracks      │
│ ┌───────────┐               │
│ │     +     │ New project   │
│ └───────────┘               │
│ 1.8 GB used on this iPhone  │
│ ┌─────────────────────────┐ │
│ │ ▢ Song two • ikewyd   ▶ │ │ ← mini player
│ └─────────────────────────┘ │
└─────────────────────────────┘
```
- Two-column grid, most recently updated first. No cover → generated tile.
- Storage line opens Settings.
- Animations: press-scale; tap → project slides in.

### 3.3 Project
```
┌─────────────────────────────┐
│ ‹                       ••• │
│ ┌─────────┐ Night Drive     │
│ │  cover  │ ikewyd          │
│ └─────────┘ 8 tracks · 31m  │
│ [ ▶ Play ]   [ ⤮ Shuffle ]  │
│─────────────────────────────│
│ 1 Song one       v3 3:12 ••• ≡│
│ 2 Song two ▮▮▮   v1 4:01 ••• ≡│
│ 3 Song three     v2 2:55 ••• ≡│
│   Measuring 42%             │
│ [ + Add tracks ]            │
│ ┌ mini player ────────────┐ │
└─────────────────────────────┘
```
- Row tap plays the project from that track. `≡` handle drags to reorder; the rest of the row scrolls normally.
- Version label shows only when a track has more than one version.
- Animations: page slide; playing row shows animated bars; reorder lift.

### 3.4 Mini player
```
┌─────────────────────────────┐
│ ▢  Song two • ikewyd     ▶  │
│ ▔▔▔▔▔▔▔▔▔───────────────────│ ← progress line
└─────────────────────────────┘
```
Rounded card above the bottom safe area, tinted with the project color. Progress line uses `transform: scaleX()`. Tap → now-playing view (art grows into place).

### 3.5 Now playing
```
┌─────────────────────────────┐
│ ⌄  PLAYING FROM PROJECT  •••│
│        Night Drive          │
│                             │
│   canvas video full-bleed   │
│   behind everything, dark   │
│   fade at the bottom        │
│   (no canvas: big square    │
│   cover on a tinted bg)     │
│                             │
│ ┌──┐ Song two          [v3] │
│ └──┘ ikewyd                 │
│ ●────────────────────────── │
│ 0:02                  -2:45 │
│  ⤮    ⏮    ( ▶ )    ⏭    ⟲  │
│ ◉ Spotify Normal −4.2 dB  A/B│
│ ┌ Lyrics ────── [Sync] [⤢] ┐│
│ │ First line of the verse  ││
│ └──────────────────────────┘│
│ ┌ Loudness ────────────────┐│
│ │ Master −9.8 LUFS +0.4 dBTP││
│ │ Spotify −4.2 dB  album    ││
│ │ Apple   −6.2 dB  track    ││
│ │ YouTube −4.2 dB  track    ││
│ │ Tidal   −4.2 dB  album    ││
│ └──────────────────────────┘│
│ ┌ Versions ── v3 of 3 ─────┐│
│ │ WAV 24-bit 48 kHz · 48 MB││
│ └──────────────────────────┘│
└─────────────────────────────┘
```
- Small cover next to the title shows only when a canvas is playing (as in Spotify).
- `[v3]` (where Spotify has its "added" check) opens the Versions sheet.
- Controls: shuffle, previous, play/pause (large white circle), next, repeat (off / all / one).
- Accent line (where Spotify shows the output device): preset + requested gain → Loudness sheet. In Original mode it reads "Original · Tap for loudness preview". `A/B` flips Off ↔ preset.
- Lyrics card: tinted; sung and current lines white, upcoming lines dark. `[Sync]` → lyrics editor; `[⤢]` → full-screen lyrics. No lyrics → "Add lyrics".
- The page scrolls; swipe-down-to-close only starts at the top.
- States: "Measuring…"; "Album gain pending"; loudness preview off.
- Animations: opens from the mini player (art grows), swipe-down follows the finger, play/pause morph, canvas and tint cross-fade on track change.

**Must match the screenshots:**
- `image0.jpg` (at rest): canvas fills the screen; title block and controls sit low; only the top of the lyrics card peeks in at the bottom.
- `image1.jpg` (scrolled): the header has scrolled away; the lyrics card fills the lower part of the screen.
- `image2.jpg` (full-screen lyrics, §3.6): lyrics scroll between a fixed title at the top and fixed transport at the bottom.

### 3.6 Full-screen lyrics
```
┌─────────────────────────────┐
│ ⌄         Song two      ••• │  fixed
│           ikewyd            │
│ Line already sung           │  white
│ Current line                │  white
│ Next line                   │  dark
│ Later line                  │  dark
│ …                           │
│ ●──────────────────         │  fixed
│ 0:19                  -2:28 │
│          ( ❚❚ )             │
└─────────────────────────────┘
```
- Background = project color. Auto-scroll keeps the current line in the upper third; manual scrolling pauses it for 3 s.
- Tap a line → seek there. Unsynced lyrics show as static text.
- Opens by expanding the lyrics card; closes with swipe down.

### 3.7 Lyrics editor and sync mode
```
Editor                          Sync mode
┌──────────────────────────┐    ┌──────────────────────────┐
│ ‹ Lyrics · Song two  Done│    │ ✕ Sync · v3     Undo  ❚❚ │
│ [Paste] [Import .txt/.lrc]│   │ Previous line (dim)      │
│ ┌──────────────────────┐ │    │ NEXT LINE TO TAP (big)   │
│ │ one lyric line per   │ │    │ line after (dim)         │
│ │ text line            │ │    │ 0:42  ●──────────        │
│ └──────────────────────┘ │    │ ┌──────────────────────┐ │
│ Timings: v3 · 34/36 lines│    │ │         TAP          │ │
│ [ Sync ]   [ Review ]    │    │ │  (lower half of the  │ │
│ Shift all: −0.1 s +0.1 s │    │ │   screen)            │ │
└──────────────────────────┘    │ └──────────────────────┘ │
                                └──────────────────────────┘
```
- The editor always says which version the timings belong to ("Timings: v3").
- Review mode = full-screen lyrics with −0.1 s / +0.1 s on the selected line.
- Tap target fills the lower half; press-scale on every tap.

### 3.8 Sheets
One shared component: grabber, title, content; slides up with `--spring`; backdrop fades to 50%; drag down or tap the backdrop to dismiss.
- **Track menu**: title + version/format line; Rename, Versions, Add new version, Download, Replace audio, Lyrics, Canvas, Move to project, Delete (red).
- **Versions**: header "Keeps the last 3"; radio = current version (choosing an older one reverts to it); rows show label, date, duration, LUFS; row tap plays that version once; row menu: Make current, Download, Rename label, Replace audio, Delete (not for the only version).
- **Version limit confirm** (adding a version over the limit): "Adding v4 removes v1 to keep the last 3. v1's file will be deleted." [Download v1] · Cancel · Add (red).
- **Loudness**: Off, Spotify Quiet/Normal/Loud, Apple Music, YouTube, Tidal; each with a one-line note on what's estimated. In Original mode, picking a non-Off preset starts the preview. In the preview, Off = unity gain for A/B, and a separate "Play original" row leaves the preview.
- **Import review**: one row per file → "New track" / "Version of ▾"; Cancel / Import; then "Saving file 2 of 5".
- **Replace audio confirm**: old file name and size, new file name; "The old file will be deleted and can't be recovered. Title, position and label stay the same." Cancel / Replace (red).
- **Canvas**: poster preview, Replace, Remove; while processing "Compressing… 60%", then "12.4 MB → 1.9 MB" or "Kept original".
- **Forms** (Rename, New project, Artist name, Move to project): one field or a list; the sheet sits above the keyboard.
```
┌─────────────────────────────┐
│           ───               │
│ Rename track                │
│ ┌─────────────────────────┐ │
│ │ Song two                │ │
│ └─────────────────────────┘ │
│ [ Cancel ]      [ Save ]    │
└─────────────────────────────┘
```

### 3.9 Settings
```
┌─────────────────────────────┐
│ ‹ Settings                  │
│ Storage                     │
│   wip uses 1.8 GB           │
│   Night Drive   1.2 GB      │
│   Persistent storage: On    │
│ Backup                      │
│   Export backup             │
│   Restore from backup       │
│ Versions to keep: 3         │
│ Playback                    │
│   Start in: Original        │
│   Default preset: Spotify Normal │
│   Album gain: Auto          │
│ Artist name: ikewyd         │
│ About · 0.1.0 (abc123)      │
└─────────────────────────────┘
```

### 3.10 Backup screens
- **Export**: "Preparing backup… 40%" (cancelable) → "Backup ready · 3.4 GB" → **Save backup** button (opens the share sheet or download, per Phase 0).
- **Restore**: only on an empty library. Pick file → "Checking backup… 35%" → "Restore 12 projects, 84 versions, 3.4 GB?" → "Restoring file 12 of 140" → library appears. On failure: "Backup damaged: song two v3.wav. Nothing was restored." and the library stays empty.

---

## 4. Data model (IndexedDB)

One database `wip`, schema version 1. IDs from `crypto.randomUUID()`. Times are epoch ms. Each multi-record change runs in one IndexedDB transaction.

### `projects` (key `id`)
| Field | Type | Notes |
|---|---|---|
| id, title | string | |
| artist | string \| null | null → global artist name |
| coverFileId | string \| null | one resized image (1024 px JPEG) |
| color | string \| null | taken from the cover |
| createdAt, updatedAt | number | updatedAt sorts the library |

### `tracks` (key `id`; index `[projectId, position]`)
| Field | Type | Notes |
|---|---|---|
| id, projectId, title | string | |
| baseKey | string | normalized name for version matching |
| position | number | integer; all positions in the project are rewritten on drop |
| currentVersionId | string | |
| canvas | object \| null | `{ fileId, posterFileId, kind: 'video'\|'image', width, height, durationSec, size, originalSize, action: 'kept'\|'remuxed'\|'light'\|'full' }` |
| createdAt, updatedAt | number | |

### `versions` (key `id`; index `trackId`)
| Field | Type | Notes |
|---|---|---|
| id, trackId | string | |
| label | string | "v2", "v2.1"… display only, editable |
| major, minor | number | from the suffix at import (`v2.10` → 2, 10), or next free major with minor 0; label edits don't change them |
| seq | number | import order; tiebreaker |
| fileId | string | → `files` |
| fileName, format, codec, mime | string | format: wav / aiff / mp3 / m4a / flac |
| size, durationSec, sampleRate, channels | number | |
| bitDepth | number \| null | |
| addedAt | number | |
| replacedAt | number \| null | |
| loudness | object | below |

`loudness`: `status` (`pending` / `running` / `done` / `failed` / `unmeasurable`), `fileId` + `algoVersion` (which file and algorithm produced it), `integratedLufs` (number, or null when there's no finite value: silence, fully gated, or shorter than 400 ms), `truePeakDbtp`, `samplePeakDbfs`, `decodePath`, `error`, `measuredAt`.

### `analysis` (key `versionId`)
`{ versionId, fileId, algoVersion, blockPower: Float32Array }` — K-weighted mean-square of each 400 ms block at a 100 ms hop (10 per second, ~24 KB for 10 min). Used for album gain.

### `lyrics` (key `trackId`)
`{ trackId, lines: [{ id, text }], updatedAt }` — the words belong to the track and are shared by all versions.

### `lyricSync` (key `versionId`)
`{ versionId, times: { [lineId]: seconds }, offsetSec, state: 'synced' | 'partial' | 'needs-check', updatedAt }` — timings belong to a version, because each bounce can be timed differently.

### `files` (key `id`)
`{ id, kind: 'audio' | 'cover' | 'canvas' | 'poster', blob, size }` — every Blob is created with an explicit MIME `type`.

### `kv` (key string)
- `playback`: `{ projectId, trackIds[], shuffle, repeat, index, versionOverrideId, positionSec, savedAt }`
- `settings`: `{ startMode: 'original' | 'preview', preset, albumGain: 'auto' | 'off', artistName (default "ikewyd"), keepVersions: number | null (default 3; null = keep all) }`
- `device` (not included in backups): `{ persistAsked, phase0Results }`

### Rules
- **Version order** (one rule everywhere): compare `major`, then `minor` as numbers (so v2.10 > v2.9 > v2.1), then `seq`. "Newest" = last in this order.
- Delete a version → its file, analysis, and lyricSync go too. If it was current, the newest remaining version becomes current.
- **Version limit**: when adding a version would exceed `keepVersions`, the oldest version that isn't current is removed, only after the user confirms (§3.8). The current version is never removed automatically. Lowering the setting doesn't delete anything until the next version is added to that track. The only version can't be deleted (delete the track).
- Delete a track → versions, lyrics, canvas, poster. Delete a project → its tracks (confirm shows count and size).
- New version → copies the previous current version's lyric timings, marked `needs-check`.
- Replace audio → keeps lyric timings, marked `needs-check`.
- Schema upgrades go through `onupgradeneeded` and never drop data.

---

## 5. Playback engine

### 5.1 Pieces
- One `<audio>` element, reused for every track, created inside the first play tap.
- When the loudness preview is on, a Web Audio chain: `<audio>` → `MediaElementAudioSourceNode` → `GainNode` → limiter (AudioWorklet) → output. The context and worklet are built only for the preview.
- `navigator.audioSession.type = 'playback'`: a request to ignore the silent switch and keep playing in the background. Not guaranteed; tested in Phase 0.

iPhone web apps can't set `<audio>.volume`, so loudness gain needs Web Audio.

### 5.2 Two modes, switched only by the user
- **Original**: an `<audio>` element not connected to Web Audio. Plays the master as is. Presets are off; LUFS, peak, and per-platform gains still show.
- **Loudness preview**: the Web Audio chain. Presets and A/B work.

Inside the preview, the **Off** preset is unity gain through the same chain; it's what A/B compares against. It doesn't leave the preview.

Switches:
- **Original → preview**: choosing any preset other than Off, or "Tap for loudness preview" (uses the default preset). wip builds the chain, creates a new element connected to it, loads the same track at the same position, and keeps the play/pause state. Short gap the first time; after that A/B is instant.
- **Preview → original**: "Play original" in the Loudness sheet, or "No sound? → Play original" in the player's ••• menu. New unconnected element, same position and play/pause state.

An element connected to Web Audio can't play directly again, which is why each switch uses a new element.

wip never switches by itself (that would change the level while listening and risk a failed `play()` while iOS suspends the app).

**Settings → Start in** sets the mode for each new listening session:
- If Phase 0 shows the preview plays reliably while locked and after relaunch: default **Loudness preview**.
- Otherwise: default **Original**; the preview is one tap away.
- If neither mode plays reliably while locked: that's an iOS limitation; the app says so plainly.

### 5.3 Queue
- Queue = snapshot of the project's track IDs, in order or shuffled, plus an index. Each track resolves to its current version when it starts.
- Repeat: off, all, one. Turning shuffle on mid-queue shuffles the rest.
- On `ended`: set the next track's prepared Blob URL as `src` and call `play()` in the same handler (needed for auto-advance while locked).
- Previous: restart if more than 3 s in, otherwise previous track.
- Reordering the playing project updates an unshuffled queue and keeps the current track playing.
- Playing a non-current version from the Versions sheet is a one-off; the queue continues after it.
- Prepared Blob URLs are revoked when no longer needed, and invalidated when their version is replaced or deleted.

### 5.4 Resume
- Save `playback` on pause, track change, every 5 s while playing, and on `visibilitychange` (hidden) / `pagehide`.
- On launch: restore queue and position, prepare the Blob URL, show the mini player paused. iOS needs a tap to start audio.
- Play-tap rule: create/resume the audio context and call `play()` synchronously in the tap handler, before any `await`.

### 5.5 Lock screen and Control Center (the "phone widget")
`references/images/phone widget.jpg` is the iOS Now Playing widget. iOS draws it; wip supplies the content through the Media Session API:
- `metadata`: title (+ " · v3" when a track has several versions), artist (project artist or global artist name), album (project), artwork (cover, else canvas poster, else generated tile; 512 px).
- Handlers: `play`, `pause`, `previoustrack`, `nexttrack`, `seekto`. No seek-forward/back handlers, which usually makes iOS show track-skip buttons as in the screenshot; iOS decides the final layout.
- `setPositionState` on play, pause, seek, and track change → scrubber and times.
- iOS draws the output (AirPods) button and decides the Dynamic Island look.
- Not possible from a web app: the explicit badge, custom buttons, home-screen widgets.
- Tested by behavior: correct artwork, title, artist, scrubber, and every remote action works.

Interruptions (calls, Siri): follow the element's `pause` event. An `interrupted` context state is resumed on the next play tap.

### 5.6 Presets and gain
L = integrated LUFS, P = true peak dBTP, T = target. `GainNode.gain = 10^(gainDb/20)`; Off = 1.0.

| Preset | T | Down | Up | Limiter | Album rule |
|---|---|---|---|---|---|
| Off | – | – | – | – | – |
| Spotify Quiet | −19 | yes | until P reaches −1 dBTP | no | album when playing in order |
| Spotify Normal | −14 | yes | until P reaches −1 dBTP | no | album when playing in order |
| Spotify Loud | −11 | yes | full | yes | album when playing in order |
| Apple Music | −16 | yes | until P reaches −1 dBTP *(assumed)* | no | track *(assumed)* |
| YouTube | −14 | yes | no | no | track |
| Tidal | −14 | yes | no *(assumed)* | no | always album *(assumed)* |

```
desired   = T − L
capped-up = desired ≤ 0 ? desired : max(0, min(desired, −1 − P))
down-only = min(0, desired)
full      = desired            (limiter catches peaks)
```
Spotify's values and limiter are from its artist help page (checked Dec 2026). Apple and Tidal don't publish theirs; their rows are dated assumptions. All values live in one data file with a "last checked" date and are re-checked before building.

**Album gain**
- Spotify (estimate): L = BS.1770 gating over the pooled `blockPower` of the project's current versions; P = highest track true peak. Spotify doesn't publish its album method, and block windows at track joins differ slightly from true concatenation.
- Tidal: gain = `min(0, −14 − loudest track's L)`, applied to every track. A project whose loudest track is −18 LUFS gets 0 dB.
- Tracks with no finite L (silent, too short, or `unmeasurable`) are left out of the album L calculation, but in album mode they still get the album gain like every other track (an interlude plays at the album's level). The 0 dB fallback applies only in track mode.
- If any track is `unmeasurable` (no true peak known), the album gets no positive boost: Spotify album gain is capped at 0 dB.
- Only tracks still `pending`/`running` make album gain "pending".
- Recomputed when a current version changes or a track is added, moved, removed, or replaced.
- If album gain is pending when playback starts, that listening run uses track gain and shows "Album gain pending"; the next run uses album gain. Gain never jumps mid-song because a measurement finished.

**Which gain applies** (Settings → Album gain: Auto): album rule when playing a project in order; track gain in shuffle, except Tidal, which is always album; a one-off play of a non-current version always uses its own track gain. Album gain **Off** = always track gain. Every gain in the UI is labeled "album" or "track".

**A/B**: the chain never changes shape. Preset changes ramp the gain with `setTargetAtTime(…, 0.01)` (~30 ms, no clicks). The UI shows the requested gain (before limiting).

**Limiter** (AudioWorklet): stereo-linked peak limiter on sample values, ceiling −1 dBFS, 5 ms lookahead, 5 ms attack, 100 ms release. Always in the chain with constant latency; outside Loud its ceiling is out of reach, so A/B doesn't shift timing. Tested with single-sample spikes on each channel, sustained overload, and fast A/B. If the worklet can't load, only Loud is disabled.

### 5.7 iOS workarounds
Known bugs (latest reports found: Jan 2026; status on 26.7.3 unknown):
- [WebKit 295518](https://bugs.webkit.org/show_bug.cgi?id=295518): `<audio>` in a home-screen app can fail after close and reopen (iOS 26). Open; no confirmed workaround.
- [WebKit 291892](https://bugs.webkit.org/show_bug.cgi?id=291892): Web Audio silent after the first launch; `resume()` can hang. One report says fixed in an iOS 26.2 beta; others say "much better" but still happening.
- Background Web Audio has regressed before (iOS 17.2–17.3, [WebKit 261554](https://bugs.webkit.org/show_bug.cgi?id=261554)).

What wip does:
1. Creates the `<audio>` element (and the audio context, in preview mode) inside the play tap, never at startup.
2. **Start check**: if `play()` rejects, `currentTime` doesn't move within 2 s, or `resume()` doesn't resolve within 1 s → "Tap to retry". The retry tap creates a fresh element (and context), sets `src`, seeks to the saved position, and plays.
3. **No sound? → Play original** for silence the app can't detect.
4. Back from background: a `suspended`/`interrupted` context is resumed on the next tap; an element in an error state is recreated on the next tap.
5. If nothing plays: "iOS blocked audio for this app. Force-quit wip and reopen; if that fails, restart the iPhone."

---

## 6. Import and replace

### 6.1 File picker
`<input type="file" multiple accept="audio/*,.wav,.wave,.aif,.aiff,.aifc,.mp3,.m4a,.flac">`, opened from a tap. Extensions are listed so iOS doesn't grey out AIFF/FLAC. This is the only way in (no share-sheet target on iOS).

### 6.2 Formats and MIME types
The first bytes identify the format; the extension is a hint.

| Format | Magic | Blob MIME (confirmed in Phase 0) |
|---|---|---|
| WAV | `RIFF…WAVE` / `RF64` | `audio/wav` |
| AIFF/AIFC | `FORM…AIFF` / `AIFC` | `audio/aiff` |
| MP3 | `ID3` or frame sync | `audio/mpeg` |
| M4A (AAC/ALAC) | `ftyp` | `audio/mp4` |
| FLAC | `fLaC` | `audio/flac` |

Ike's real files: finished songs are always 24-bit WAV (30–80 MB); demos are 24- or 32-bit WAV of similar size. So the WAV path matters most. The WAV reader supports PCM 16/24/32-bit, float 32/64, and `WAVE_FORMAT_EXTENSIBLE`, and skips chunks it doesn't need (Ike's exports contain `JUNK`, `smpl`, `acid`, and `LIST` chunks around `fmt ` and `data`).

Saved as `new Blob([file], { type: mime })`. Unknown formats are rejected with a message. Duration and details come from the headers (own WAV/AIFF reader; Mediabunny for the rest); exact duration is set after measuring.

### 6.3 Version detection
1. Take the file name without extension.
2. Find a version suffix on the raw name: `v`, `ver`, or `version` + a number with optional `.number` (`v2`, `V2`, `v2.1`, `version 4`), optionally in `()`/`[]`, preceded by a space, `_`, or `-`. No match for `songv2` or `song 2`.
3. Normalize the rest into `baseKey`: lowercase, trim, turn `_`, `-`, `.` and repeated spaces into one space.
4. Title = the original name without the suffix ("Song" from "Song v1.wav"). Label = the suffix lowercased ("v2.1"); no suffix → next free number ("v3").
5. Match `baseKey` against the project's tracks (stored `baseKey` and normalized title).
6. Within one import, files with the same `baseKey` become one track. A file with no suffix whose base matches an existing track is suggested as its next version.
7. After an import, the newest version of each affected track (version order, §4) becomes current. Importing an older bounce (v2 when v3 exists) doesn't change the current version.
8. Detection only proposes; anything uncertain goes to the Import review sheet.

### 6.4 Saving
- One transaction per file: `files` + `versions` + `tracks` + project `updatedAt`.
- Progress: "Saving file 2 of 5" (IndexedDB gives no per-byte progress for one Blob).
- `QuotaExceededError` stops the import and says how many files made it.
- Each saved file queues a measurement job.

### 6.5 Add new version
One file added to one track as the next version and made current. Old versions stay, up to the version limit; past it, the limit confirm appears first (§3.8). In a multi-file import, the Import review sheet lists any versions that would be removed ("removes v1") and the same confirm applies.

### 6.6 Download and revert
- **Revert**: make any kept version current (Versions sheet radio or "Make current"). Nothing is deleted.
- **Download**: saves the version's file exactly as stored (original bytes, original file name; the replacement file if it was replaced). The tap opens the iOS share sheet with the file (`navigator.share({ files })`) → Save to Files, AirDrop, etc. Fallback: a normal download. A 30–80 MB WAV is well within what the share sheet can handle.

### 6.7 Replace audio
1. Replace audio on a track (current version) or a specific version → pick one file → check format.
2. Confirm sheet. Cancel leaves everything untouched.
3. One transaction: save the new file; update the version's file fields, `durationSec`, `replacedAt`; reset `loudness` to `pending` (old numbers cleared at once); delete the old file and analysis. Title, position, label, and `seq` stay. Lyric timings stay, marked `needs-check`.
4. Queue re-measurement. A running job for the old file discards its result (§10.2).
5. If that version is playing: load the new file at the same position (clamped) and keep playing.

---

## 7. Lyrics

### 7.1 Input
- Paste or type in the editor, one lyric line per text line. Blank lines are dropped; a line with only `♪` marks an instrumental break.
- Import `.txt` (plain lines) or `.lrc` (`[mm:ss.xx] text`). An LRC's timings go to the version named in the editor ("Timings: v3"). If its words differ from the current lyrics, wip warns: "This replaces the words for all versions of this track."

### 7.2 Editing keeps timings
When the text changes, old and new lines are matched with a line-by-line diff (like a text diff):
- Unchanged lines keep their IDs and timings, including repeated chorus lines, as long as their order is the same.
- Inserted lines get new IDs and no timing.
- Deleted lines' timings are removed from every version.
- Anything the diff can't match cleanly is left untimed rather than guessed.

### 7.3 Tap to sync
1. Sync mode plays the selected version from the start, or from a chosen line with 3 s of pre-roll.
2. Each tap (on pointer-down) stamps the next line with `audio.currentTime` and moves on.
3. **Undo** clears the last stamp and seeks 3 s before it, so that line can be tapped again.
4. Pause, and "restart from line" from the line list.
5. Done → `synced` (all lines stamped) or `partial`.
6. Review: play back with highlighting; select a line and nudge −0.1 s / +0.1 s; **Shift all** changes `offsetSec`. Positive values move lines later.

### 7.4 Display
- A line's start = its stamp + `offsetSec`. The same rule drives highlighting, tap-to-seek, and review.
- Current line = the last line whose start ≤ `audio.currentTime`. Updated by a `requestAnimationFrame` loop while lyrics are visible, `timeupdate` otherwise.
- Sung and current lines white, upcoming lines dark. Only the line that changes is repainted.
- `needs-check` timings show "Timing copied from v2 — check" in the editor.
- No automatic latency correction. Phase 0 checks whether lines synced on the phone speaker still look right over AirPods; if not, Shift all fixes it per version.

---

## 8. Canvas

### 8.1 What it is
A short looping video or still image per track, shown full-bleed behind the now-playing view. (Spotify's Canvas: 3–8 s, 9:16, 720–1080 px tall, MP4 or JPG.) Muted, inline, looping. Only one video runs at a time; it plays only while the now-playing view is visible and pauses when the app is hidden.

### 8.2 Poster
Every video canvas gets a small still frame (JPEG, stored as `poster`). It's used for Reduce Motion, if the video fails to play, as a placeholder during track changes, and as lock-screen artwork when there's no cover.

### 8.3 Upload and compression
- Picker: `<input type="file" accept="video/*,image/*">` (iOS offers Photos, Camera, Files). iOS may already convert a video picked from Photos.
- Runs in a worker with progress. Video: Mediabunny (WebCodecs decode → resize → H.264 encode → MP4). Image: `createImageBitmap` → resize → JPEG.
- First inspect: codec, display size after rotation, bitrate, duration, file size, audio track, and whether it plays on this phone. Then pick the lightest action:
  1. **Keep**: plays here, within all limits, no audio track.
  2. **Remux**: only an audio track needs removing → copy the video stream without re-encoding.
  3. **Light**: size fine but bitrate/file too big → re-encode at the same size, lower bitrate.
  4. **Full**: too large → downscale and re-encode.
- Aspect ratio is always kept; the view fills the screen with `object-fit: cover`.
- The new canvas replaces the old one only after the output is checked (first frame decodes, size as expected).
- Shows the result: "12.4 MB → 1.9 MB" or "Kept original".
- **The limits (upload schema) will be defined together later.** Placeholders for building: video target 720×1280, keep up to 1080×1920 / ~3 Mbps / 4 MB; image 1080×1920 max, JPEG quality ~0.82, keep up to 800 KB. Whether long clips get trimmed is also a schema decision; nothing is trimmed silently.

### 8.4 Storage
Canvas and poster files live in `files`; details on the track (`canvas`). The original isn't kept when it was converted.

---

## 9. Backup and moving to a new phone

### 9.1 Why
GitHub Pages hosts only the code. Each phone's copy of wip has its own storage and nothing syncs. Whether iPhone migration (Quick Start or iCloud backup) carries home-screen web app data isn't documented, so wip doesn't rely on it.

### 9.2 Export backup
- Settings → Export backup (whole library).
- A worker builds a consistent snapshot: all records plus the files they reference, and computes each file's CRC-32 by reading it in 1 MB chunks ("Preparing backup… 40%", cancelable).
- Format: one ZIP, entries stored without compression (audio doesn't shrink), ZIP64 for files or archives over 4 GB:
  ```
  wip-backup-2026-12-02.zip
    wip.json                  format version, app version, all records
    files/<fileId>.<ext>      audio, covers, canvases, posters (original bytes)
    analysis/<versionId>.bin  blockPower (so nothing needs re-measuring)
  ```
  It should open in Windows Explorer, 7-Zip, and the iOS Files app, so the original bounces can always be pulled out by hand (checked in Phase 0 and CI).
- The ZIP is assembled as a `Blob` from small header pieces plus the stored file Blobs. The app itself only reads audio in 1 MB chunks (for the CRC); it never builds the archive in one buffer.
- Then a **Save backup** button (a fresh tap, which iOS needs for sharing) offers the share sheet or a download. The save step may still buffer the whole file: WebKit's share sheet reads shared files into memory, so it may not cope with multi-GB backups. Phase 0 tests both paths with a backup the size of the real library and keeps whichever works.
- Not included: device-only state (`kv.device`) and playback position.
- Multi-part backups are added only if Phase 0 shows the library is too big for one file. At 30–80 MB per bounce, 100 bounces is already ~5.5 GB, so multi-part is likely to be needed.

### 9.3 Restore
- Only into an empty library (new phone or fresh install). If the library isn't empty: "Restore needs an empty library."
- Pick the file → wip reads the ZIP's central directory, then each stored entry as a `Blob` slice of the picked file.
- Everything is staged first: CRC check of every entry (chunked), `wip.json` checked so every referenced file and current version exists.
- Only if all checks pass are the records and files written and the library shown. Any failure → nothing is written, the library stays empty, and the message names the problem file.
- Missing or old `analysis` data is rebuilt by re-measuring.
- The format is versioned; newer apps read older backups.

---

## 10. Loudness measurement

### 10.1 Algorithm (ITU-R BS.1770-4/5)
- K-weighting: two biquads (pre-filter + RLB high-pass) with coefficients computed for the file's sample rate. Filter state carries across chunks.
- Channel weights: L, R, C 1.0; surrounds 1.41; LFE ignored. Mono files (rare; Ike's masters are stereo) are handled the way Youlean handles them.
- 400 ms blocks, 100 ms hop; each block's weighted mean-square goes into `blockPower`.
- Gating: absolute −70 LUFS, relative −10 LU. Integrated = −0.691 + 10·log10(mean of gated blocks).
- No finite value for silence, fully gated audio, or clips shorter than one block → `integratedLufs = null`; presets show "—" and apply 0 dB.
- True peak: polyphase FIR oversampling, 4× below 96 kHz, 2× at 96–192 kHz. Sample peak too.

### 10.2 Worker
- One Web Worker, one job at a time, progress messages ~4/s.
- The worker reads the Blob from IndexedDB itself; audio never passes through the main thread.
- Job identity = `(versionId, fileId, algoVersion)`. The result is saved only if, inside the saving transaction, the version still exists and still points to that `fileId`. Replaced or deleted versions discard late results.
- Pending and interrupted jobs restart on launch.
- Smaller chunks and more yielding while audio is playing.

### 10.3 Decoding and memory
| Format | Path | Peak memory |
|---|---|---|
| WAV, AIFF/AIFC (PCM 16/24/32-bit int, 32/64-bit float) | Own header reader; 1 MB `Blob.slice()` reads converted to float | a few MB |
| MP3, FLAC, AAC in M4A | Mediabunny in the worker reads the Blob in pieces and decodes with WebCodecs `AudioDecoder`; each decoded chunk is released after use | small |
| ALAC in M4A | WebCodecs if iOS accepts it (Phase 0); otherwise `decodeAudioData` on the whole file, only under a size budget set in Phase 0 | up to the budget |
| Anything that fails | `unmeasurable` with the reason; 0 dB in track mode, album gain in album mode (§5.6) | – |

Only the chunked paths have bounded memory. The ALAC fallback holds the whole decoded file on the main thread, which is why it has a budget.

Phase 0 proves each path with a full measurement of a real bounce, not only a capability check.

### 10.4 Accuracy
- CI tests with the public EBU Tech 3341 test signals (loudness and true-peak cases) at several sample rates, mono and stereo, and with different chunk sizes (same result required).
- Comparison script: our meter vs `ffmpeg -af ebur128=peak=true` on every test file.
- Comparison with Ike's meter, **Youlean Loudness Meter**, on his own bounces. Those files stay in `references/audio/` and `test-audio/`, both git-ignored (the repo is public).
- Targets: integrated within ±0.1 LU of Youlean; true peak within ±0.2 dB. Youlean is the reference; ffmpeg is a second opinion (true-peak meters can differ by a few tenths of a dB).

Reference values (measured 2026-12-02). ffmpeg 9.1 `ebur128` matches Youlean exactly on every value Youlean reported, so ffmpeg can stand in for Youlean in automated checks:

| File | Format | Length | Integrated | Momentary max | Short-term max | Sample peak | True peak |
|---|---|---|---|---|---|---|---|
| Master A | WAV 24-bit 48 kHz stereo (FL Studio) | 1:16.1 | −8.5 LUFS ✓ | −5.1 ✓ | −6.5 ✓ | −0.1 dBFS | +0.4 dBTP |
| Master B | WAV 24-bit 48 kHz stereo (FL Studio) | 2:48.6 | −11.8 LUFS ✓ | −6.4 ✓ | −9.4 ✓ | −0.1 dBFS | +0.2 dBTP |

✓ = same as Youlean. True peak is ffmpeg only (Youlean's wasn't recorded).

What the presets would do with these (track gain): *Master A* → Spotify Normal −5.5 dB, Quiet −10.5, Loud −2.5, Apple −7.5, YouTube −5.5. *Master B* → Spotify Normal −2.2, Quiet −7.2, **Loud +0.8 (the limiter engages: a real test case)**, Apple −4.2, YouTube −2.2.
- Hidden debug screen: decode path, measuring time, and values per version.

---

## 11. Animation approach

Rules: animate `transform` and `opacity` only; most animations 200–350 ms; every animation can be interrupted from where it is; respect Reduce Motion. `will-change` only during an animation or gesture. Pointer Events for gestures; `touch-action: none` only on drag handles and drag areas.

| Animation | How |
|---|---|
| Library ↔ project | `document.startViewTransition` (available on all iOS 26). Push: new page slides in from the right, old page moves 30% left and dims; pop reverses; 300 ms `--ease-ios`. Pages are full-viewport so snapshots keep fixed bounds. The mini player has its own transition name and stays still. Fallback: 150 ms cross-fade. |
| Mini player → now playing | FLIP: one art layer moves and scales from the mini player's art to its place in the player while the panel slides up (`--spring`, 350 ms). |
| Swipe down to close | Panel and art follow the finger. Release: close past 25% of the height or when flicked faster than 0.5 px/ms; otherwise spring back. Interrupting continues from the current position. |
| Lyrics card → full lyrics | Same FLIP technique: the card grows to full screen. |
| Sheets | `translateY` with `--spring`, 320 ms; backdrop opacity. Drag down to dismiss with the same thresholds. |
| Reorder | Handle drag lifts the row (scale 1.03, shadow layer fades in). Other rows slide by one row height (200 ms). Auto-scroll near edges. Drop animates into the slot. |
| Progress lines | `scaleX` on a full-width bar. |
| Canvas and tint | Two stacked layers cross-fade on track change; the poster covers the gap while the next video loads. |
| Play/pause morph | Two stacked icons cross-fade with a small scale/rotate, 150 ms. |
| Press feedback | `:active` scale 0.97 (100 ms in, 200 ms out). |
| Now-playing bars | Three bars with `scaleY` keyframes, paused with the audio. |

Two deliberate exceptions: lyric auto-scroll uses native smooth scrolling (run by the compositor), and a lyric line's color change repaints one line at a time.

Springs: a fixed set of `linear()` easing strings generated once at build time.

**Reduce Motion**: slides, art growth, and card expansion become 150 ms cross-fades; springs become 200 ms ease-out; bars stop; canvas shows its poster. Finger-following gestures still follow the finger.

**Frame rate**: compositor-run transform/opacity animations are the smoothest option in Safari. Target 60 fps; 120 where iOS allows.

---

## 12. PWA setup

### Manifest
```json
{
  "name": "wip",
  "short_name": "wip",
  "id": "/wip/",
  "start_url": "./",
  "scope": "./",
  "display": "standalone",
  "background_color": "#000000",
  "theme_color": "#000000",
  "icons": [
    { "src": "icons/icon-192.png", "sizes": "192x192", "type": "image/png" },
    { "src": "icons/icon-512.png", "sizes": "512x512", "type": "image/png" },
    { "src": "icons/icon-maskable-512.png", "sizes": "512x512", "type": "image/png", "purpose": "maskable" }
  ]
}
```
`id` is absolute because a relative `id` resolves against the site root, not `/wip/`.

### iOS tags
```html
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="apple-mobile-web-app-capable" content="yes">
<meta name="mobile-web-app-capable" content="yes">
<meta name="apple-mobile-web-app-status-bar-style" content="black-translucent">
<meta name="apple-mobile-web-app-title" content="wip">
<meta name="theme-color" content="#000000">
<meta name="robots" content="noindex">
<link rel="apple-touch-icon" href="icons/apple-touch-icon-180.png">
<link rel="manifest" href="manifest.webmanifest">
```
CSS: `env(safe-area-inset-*)`, `overscroll-behavior: none`, `touch-action: manipulation`, `-webkit-touch-callout: none` and `user-select: none` on rows and controls.

### Service worker
- Registered at `/wip/sw.js` (scope `/wip/`). Cache names start with `wip-`.
- Precaches the app shell: HTML, hashed JS/CSS, the measurement and canvas workers, the limiter worklet, Mediabunny chunks, icons, manifest. "Offline ready" only after the precache succeeds.
- Cache-first for the shell; navigation returns the cached `index.html`.
- Audio, covers, canvases are in IndexedDB; the service worker never touches them.
- Updates: checked on launch; a waiting update shows "Update ready", which reloads only while paused. Updates never touch IndexedDB.

### Routing
Hash routes (`#/`, `#/p/<id>`, `#/settings`), so GitHub Pages never 404s.

### Storage
- First standalone launch: `navigator.storage.persisted()`, then `persist()` if needed (WebKit favors home-screen apps). Shown in Settings.
- Home-screen apps get the same quota as Safari (up to ~60% of disk per origin).
- Settings shows wip's own total (sum of stored files) and `navigator.storage.estimate()` separately.
- Home-screen storage is separate from Safari's: install first, then import. Deleting the icon deletes the music; Export backup is the safety net.

---

## 13. Tech stack

- **TypeScript, no UI framework.** About 15 screens and sheets; direct DOM control keeps FLIP animations, gestures, and View Transitions simple. A small render helper and an event-based store are enough.
- **Vite** as the only build tool: bundles the workers and worklet as separate files, hashes file names for clean service-worker updates, runs a dev server. `tsc --noEmit` in CI, since Vite doesn't type-check.
- **Vitest** for unit tests in Node.
- **Mediabunny** (one runtime dependency, MPL-2.0): reads MP3/FLAC/M4A for measuring and converts canvas videos.
- **Icons**: inline SVGs from an open-source set (e.g. Lucide, ISC license).
- In-house: IndexedDB wrapper, WAV/AIFF reader, loudness meter, limiter worklet, store-only ZIP writer/reader with ZIP64 (assembled from Blobs instead of one big buffer; output checked in 7-Zip and iOS Files), version-name parser, lyrics/LRC parser and line diff.
- Node.js LTS on Windows. No Mac needed.

---

## 14. Deploy (GitHub Pages)

1. Repo `github.com/ikeywikey/wip` (public, code only). `test-audio/` and `references/` are git-ignored.
2. `vite.config.ts`: `base: '/wip/'`.
3. `.github/workflows/deploy.yml`: on push to `main` → `npm ci` → `tsc --noEmit` → `npm test` → `npm run build` → upload `dist/` → deploy to Pages.
4. GitHub → Settings → Pages → Source: **GitHub Actions** (once).
5. Live at `https://ikeywikey.github.io/wip/`. Any iPhone on iOS 26 or later installs from this URL.
6. Updates: push to `main`; the installed app shows "Update ready".
7. Phase 0 test page: `https://ikeywikey.github.io/wip/spike/`, with its own manifest (`id: /wip/spike/`) and database name, installed as a separate home-screen icon.

---

## 15. Testing plan

### 15.1 Phase 0 (before any UI)
A plain test page installed on Ike's iPhone (iOS 26.7.3). Three test tracks that sound clearly different.

Playback (each in **Original** and **Loudness preview** mode):
- [ ] Cold launch → play.
- [ ] Lock the screen for 10 min; auto-advance through all three tracks while locked.
- [ ] Lock-screen widget: artwork, title, artist, scrubber; play/pause, previous/next, scrub all work.
- [ ] Return from background → play/pause.
- [ ] Force-quit and reopen ×5 → play each time.
- [ ] Silent switch on → still audible.
- [ ] Switching modes keeps position and play/pause state.

Canvas with audio:
- [ ] Portrait iPhone HEVC/HDR clip with sound: compress; check orientation, colors, size, poster.
- [ ] With the canvas looping on screen, lock the phone and use the lock-screen controls to skip: the song stays audible and keeps the Now Playing widget.

Files (full playback and full measurement):
- [ ] Priority: Ike's real 24-bit WAV masters (`references/audio/`) and a 32-bit float demo; plus an 80 MB WAV (his largest size) and a 300 MB WAV for headroom.
- [ ] Also supported, lower priority: AIFF, MP3, AAC M4A, FLAC, ALAC M4A.
- [ ] Which MIME strings play.
- [ ] Measuring time, no reload, values vs Youlean and ffmpeg.
- [ ] `decodeAudioData` budget for ALAC (largest file that doesn't reload the app).

Lyrics:
- [ ] Sync a verse on the phone speaker, then play it over AirPods: still in time?

Storage and backup (sized to Ike's actual library):
- [ ] `persist()` result; `estimate()` numbers.
- [ ] Export the full library; save via share sheet and via download (separately).
- [ ] Restore the saved file into a second, empty install; everything plays; original library untouched.
- [ ] Restore with low storage, cancel midway, and with one damaged entry: nothing half-written.
- [ ] The backup ZIP opens in the iOS Files app (and in 7-Zip / Windows Explorer on the PC).
- [ ] Download one 80 MB WAV via the share sheet → Save to Files.

Results go into this doc as two tables: **Original vs Loudness preview** per test, and **format → plays / measured / matches meter**. They decide §5.2 (Start in), §9.2 (save path, multi-part or not), §10.3, and the MIME table.

### 15.2 Automated (CI, every push)
- Loudness: EBU Tech 3341 signals; several sample rates; mono/stereo; chunk-size independence.
- Gain rules: table per preset (quiet/loud masters, high/low peaks, album/track, Tidal loudest-track incl. the 0 dB case, unmeasurable tracks).
- Limiter: offline render of spikes and sustained overload; output never above −1 dBFS.
- Parsers: WAV/AIFF headers; version names (`song v2.1.wav`, `Song_V2`, `song (v3)`, non-matches); LRC.
- Lyrics diff: edits, inserts, deletes, repeated chorus lines.
- ZIP: write → read round trip incl. ZIP64; damaged entry detected.
- Data rules: delete current version, replace during measurement, reorder.
- A failing check blocks deploy.

### 15.3 iPhone checklist (each release)
Install and storage
- [ ] Safari tab shows only the Install screen.
- [ ] Persistent storage "On" (or noted).

Library
- [ ] Import all formats; "Saving file n of m"; rows appear; measurement runs.
- [ ] `song v1.wav` + `song v2.wav` → one track, v2 current.
- [ ] Add new version; change current (revert); delete current.
- [ ] Add a 4th version: limit confirm names the oldest non-current version; Download from the confirm works; current version is never removed.
- [ ] Download a version → Save to Files: same name, same bytes as the original (hash compared on the PC).
- [ ] Replace audio: confirm; old file gone; storage changes by new − old size; title/position/label kept; duration and loudness update; lyric timing marked "check".
- [ ] Reorder; survives relaunch. Rename, move, delete.
- [ ] Cover from Photos; tint color looks right.

Player
- [ ] Now playing matches `image0.jpg` at rest and `image1.jpg` scrolled; full lyrics matches `image2.jpg`.
- [ ] Play in order, shuffle, repeat all/one, previous/next, scrubber.
- [ ] Lock-screen widget: content and every control work (compare with `phone widget.jpg`).
- [ ] Control Center and AirPods controls.
- [ ] Locked 10+ min with auto-advance.
- [ ] Silent switch; phone call; Siri.
- [ ] Force-quit and reopen ×3: restored and plays.
- [ ] Airplane mode: opens and plays.

Lyrics and canvas
- [ ] Paste lyrics; sync; undo; nudge; shift all.
- [ ] Edit words after syncing: unchanged lines keep timing.
- [ ] Import `.lrc` into a chosen version.
- [ ] Full-screen lyrics: auto-scroll, tap to seek.
- [ ] Canvas video and image: kept or compressed as expected; loops; pauses when hidden; poster with Reduce Motion.

Loudness
- [ ] Values match Ike's meter.
- [ ] Turning on the preview keeps position; preset switches and A/B instant, no clicks.
- [ ] Album/track labels; "Album gain pending".
- [ ] Spotify Loud on a quiet track: no output above −1 dBFS.
- [ ] Play original works from the Loudness sheet and the ••• menu.

Feel
- [ ] All animations smooth, also during measurement and canvas compression.
- [ ] Reduce Motion: cross-fades, poster instead of video.

Backup and updates
- [ ] Export → restore on another install: everything comes back.
- [ ] New deploy: "Update ready"; data intact.

---

## 16. Risks and open questions

### Risks
| Risk | Impact | Plan |
|---|---|---|
| iOS 26 home-screen audio bugs still present on 26.7.3 or later | Silence after relaunch | Phase 0 first; start check + retry; Play original; plain message when only a restart helps. |
| Loudness preview unreliable while locked | Preview can't be the default | Start in Original; preview one tap away. |
| Backup too big for the share sheet or download | Can't move to a new phone in one file | Phase 0 with the real library size; download path; multi-part only if needed. |
| Big files exhaust memory | App reloads | Low risk at 30–80 MB per WAV; chunked reads and Blob slices anyway; Phase 0 tests up to 300 MB. |
| Deleting the icon or storage eviction | Music lost | Install-first gate, persistent storage, Export backup. |
| Apple/Tidal rules not published | Preview off by a dB or so | Dated assumptions in one data file. |
| iOS rejects ALAC in WebCodecs | Long ALAC files can't be measured (Ike doesn't use ALAC) | Size budget; clear "unmeasurable" message. |
| Canvas video interferes with audio or the lock-screen widget | Broken controls | Phase 0 test; fall back to the poster image. |
| HDR video converted to H.264 looks washed out | Ugly canvas | Phase 0 test; keep HEVC when it already fits. |

### Answered
- Meter: Youlean Loudness Meter; ffmpeg matches it exactly on Ike's masters (§10.4). Test masters are in `references/audio/` (git-ignored).
- Files: finished songs are 24-bit WAV, 30–80 MB; demos 24/32-bit WAV, similar size. No ALAC in practice.
- Default mode: starting in Original (plain playback) is fine.
- Versions: only the last ~3 per song are needed; each must be downloadable and revertible (§6.6).
- New phone: an iPhone.

### Open questions for Ike
None blocking. Still to define together: the canvas upload schema (§8.3). Library size only affects whether backups are split into parts, which Phase 0 decides (at ~3 versions × 30–80 MB per song, 30 songs is roughly 5 GB).

Defaults chosen (say if you want different): library sorted by last updated; tapping a track plays the project from there; lock-screen artist "ikewyd"; default preset Spotify Normal; canvas upload limits defined together later (§8.3).

---

## 17. Next steps
1. Approve this doc.
2. Phase 0 on the iPhone; record the result tables here.
3. UI design spec: a design brief package (screen list with states, wireframes, interaction and animation spec, reference screenshots, platform constraints) for Claude Design, as a document/ZIP. The spec is finished before the handoff.
4. Official build plan.
