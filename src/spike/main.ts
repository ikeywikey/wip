// Phase 0 test page (DESIGN.md §15.1). Plain on purpose: it checks what iOS allows,
// not how wip will look.

import './style.css';
import { backupSection, recoverInterruptedRestore } from './backup.ts';
import { canvasSection, initCanvas } from './canvas.ts';
import { loadLibrary } from './library.ts';
import { librarySection, mimeSection } from './library-view.ts';
import { error, log } from './log.ts';
import { logLaunch, logSection } from './log-view.ts';
import { initLyrics, lyricsSection } from './lyrics.ts';
import { initMeasure, measureSection } from './measure.ts';
import { initPlayer } from './player.ts';
import { playerSection } from './player-view.ts';
import { resultsSection } from './results.ts';
import { initStorage, storageSection } from './storage.ts';
import { errText, h, isStandalone } from './ui.ts';

const markers = logLaunch();

const app = document.getElementById('app')!;

async function boot(): Promise<void> {
  const t0 = performance.now();
  try {
    await recoverInterruptedRestore(markers);
    await loadLibrary();
  } catch (e) {
    error(`Opening the library failed: ${errText(e)}`);
  }
  initPlayer();
  initMeasure();
  initCanvas();
  initLyrics();
  app.append(
    h('header', null,
      h('h1', null, 'wip ', h('span', { class: 'dim' }, 'Phase 0 test')),
      h('p', { class: 'hint' }, `Build ${__BUILD__}`),
      isStandalone()
        ? null
        : h('p', { class: 'banner' }, 'This is a Safari tab. For real results: Share → Add to Home Screen, then open wip test from the icon.'),
    ),
    librarySection(),
    playerSection(),
    measureSection(),
    canvasSection(),
    lyricsSection(),
    backupSection(),
    mimeSection(),
    storageSection(),
    resultsSection(),
    logSection(),
  );
  log(`Ready in ${(performance.now() - t0).toFixed(0)} ms`);
  void initStorage();
}

void boot();
