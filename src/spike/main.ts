// Phase 0 test page (DESIGN.md §15.1). Plain on purpose: it checks what iOS allows,
// not how wip will look.

import './style.css';
import { logLaunch, logSection } from './log-view.ts';
import { resultsSection } from './results.ts';
import { initStorage, storageSection } from './storage.ts';
import { h, isStandalone } from './ui.ts';

logLaunch();

const app = document.getElementById('app')!;

app.append(
  h('header', null,
    h('h1', null, 'wip ', h('span', { class: 'dim' }, 'Phase 0 test')),
    h('p', { class: 'hint' }, `Build ${__BUILD__}`),
    isStandalone()
      ? null
      : h('p', { class: 'banner' }, 'This is a Safari tab. For real results: Share → Add to Home Screen, then open wip test from the icon.'),
  ),
  storageSection(),
  resultsSection(),
  logSection(),
);

void initStorage();
