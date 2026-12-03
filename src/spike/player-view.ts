// Player section: transport, mode switch, loudness preset and A/B, start-check status.

import { PRESETS, type PresetId } from '../shared/loudness/presets.ts';
import { getState, next, onPlayer, prev, seek, setArtwork, setMode, setPreset, toggleAB, togglePlay, play, type ArtworkSource } from './player.ts';
import { button, fmtNum, fmtTime, h, section, whileVisible } from './ui.ts';

export function playerSection(): HTMLElement {
  const title = h('div', { class: 'now' });
  const status = h('span', { class: 'pill' });
  const slider = h('input', { type: 'range', min: 0, max: 1, step: 0.1, value: 0 });
  const times = h('div', { class: 'row hint num' });
  const T = String.fromCharCode(0xfe0e); // ask iOS for the text glyph, not a colored emoji tile
  const playBtn = button(`▶${T}`, () => togglePlay(), 'primary big');
  const retry = button('Tap to retry', () => play(), 'primary');
  const failText = h('p', { class: 'bad' });
  const origBtn = button('Original', () => setMode('original'));
  const prevBtn = button('Loudness preview', () => setMode('preview'));
  const noSound = button('No sound? → Play original', () => setMode('original'));
  const presetSel = h('select', { onchange: () => setPreset(presetSel.value as PresetId) },
    ...PRESETS.map((p) => h('option', { value: p.id }, p.label)));
  const abBtn = button('A/B', () => toggleAB());
  const gainLine = h('p', { class: 'hint num' });
  const artSel = h('select', { onchange: () => setArtwork(artSel.value as ArtworkSource) },
    h('option', { value: 'blob' }, 'Artwork: blob URL'),
    h('option', { value: 'data' }, 'Artwork: data URL'),
    h('option', { value: 'file' }, 'Artwork: static file'));

  let dragging = false;
  slider.addEventListener('pointerdown', () => { dragging = true; });
  slider.addEventListener('change', () => { dragging = false; seek(Number(slider.value)); });

  const renderTime = (): void => {
    const s = getState();
    const d = isFinite(s.duration) ? s.duration : 0;
    if (!dragging) {
      slider.max = String(d || 1);
      slider.value = String(Math.min(s.time, d || 1));
    }
    times.textContent = `${fmtTime(s.time)} / ${fmtTime(d)}`;
    if (s.mode === 'preview') {
      gainLine.textContent = `Requested gain ${s.gainDb >= 0 ? '+' : ''}${fmtNum(s.gainDb)} dB (track)${s.item?.track.measure ? '' : ' · not measured yet: 0 dB'}`
        + ` · limiter ${s.limiterDb === null ? '—' : `${fmtNum(s.limiterDb)} dB`} · worklet ${s.worklet} · context ${s.ctxState ?? '—'}`;
    } else {
      gainLine.textContent = 'Original: plain <audio>, not connected to Web Audio. Presets apply in Loudness preview.';
    }
  };

  const render = (): void => {
    const s = getState();
    title.textContent = s.item ? s.item.track.title : 'Nothing loaded';
    status.textContent = s.status;
    status.dataset.s = s.status;
    playBtn.textContent = s.playing ? '❚❚' : `▶${T}`;
    origBtn.classList.toggle('on', s.mode === 'original');
    prevBtn.classList.toggle('on', s.mode === 'preview');
    noSound.hidden = s.mode !== 'preview';
    retry.hidden = s.status !== 'failed';
    failText.hidden = s.status !== 'failed';
    failText.textContent = s.failReason;
    presetSel.value = s.presetId;
    presetSel.disabled = s.mode !== 'preview';
    abBtn.disabled = s.mode !== 'preview';
    abBtn.textContent = s.abOff ? 'A/B: Off' : 'A/B: preset';
    abBtn.classList.toggle('on', s.abOff);
    artSel.value = s.artwork;
    renderTime();
  };
  onPlayer(render);
  render();

  const sec = section('player', 'Player',
    h('p', { class: 'hint' }, 'Plays the library in order and loops back to the first file. For lock-screen tests: start playing, then lock the phone.'),
    h('div', { class: 'row' }, title, status),
    slider,
    times,
    h('div', { class: 'row transport' },
      button(`⏮${T}`, () => prev()), playBtn, button(`⏭${T}`, () => next())),
    failText,
    retry,
    h('h3', null, 'Mode'),
    h('div', { class: 'row' }, origBtn, prevBtn),
    noSound,
    h('h3', null, 'Loudness preview'),
    h('div', { class: 'row' }, presetSel, abBtn),
    gainLine,
    h('h3', null, 'Lock screen'),
    h('div', { class: 'row' }, artSel),
  );
  whileVisible(sec, renderTime);
  return sec;
}
