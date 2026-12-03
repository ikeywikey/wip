// Tiny DOM helpers for the Phase 0 test page.

type Child = Node | string | number | null | undefined | false;
type Attrs = Record<string, unknown>;

/** Create an element. `onclick: fn` adds a listener; other keys set properties, or attributes when there is no property. */
export function h<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Attrs | null = null, ...children: Child[]): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  if (attrs) {
    for (const [k, v] of Object.entries(attrs)) {
      if (v === undefined || v === null || v === false) continue;
      if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v as EventListener);
      else if (k === 'class') el.className = String(v);
      else if (k === 'style') el.setAttribute('style', String(v));
      else if (k in el) (el as unknown as Record<string, unknown>)[k] = v;
      else el.setAttribute(k, v === true ? '' : String(v));
    }
  }
  append(el, children);
  return el;
}

export function append(el: Element, children: Child[]): void {
  for (const c of children) {
    if (c === null || c === undefined || c === false) continue;
    el.append(typeof c === 'number' ? String(c) : c);
  }
}

export function replace(el: Element, ...children: Child[]): void {
  el.textContent = '';
  append(el, children);
}

/** A collapsible test section. The open/closed state is remembered. */
export function section(id: string, title: string, ...children: Child[]): HTMLDetailsElement {
  const key = `wip-spike-open-${id}`;
  let open = false;
  try { open = localStorage.getItem(key) === '1'; } catch { /* ignore */ }
  const d = h('details', { class: 'section', id: `s-${id}`, open }, h('summary', null, title), ...children);
  d.addEventListener('toggle', () => {
    try { localStorage.setItem(key, d.open ? '1' : '0'); } catch { /* ignore */ }
  });
  return d;
}

export function button(label: string, onclick: (e: Event) => void, cls = ''): HTMLButtonElement {
  return h('button', { type: 'button', class: cls, onclick }, label);
}

export const fmtBytes = (n: number): string => {
  if (n < 1024) return `${n} B`;
  if (n < 1024 ** 2) return `${(n / 1024).toFixed(1)} KB`;
  if (n < 1024 ** 3) return `${(n / 1024 ** 2).toFixed(1)} MB`;
  return `${(n / 1024 ** 3).toFixed(2)} GB`;
};

export const fmtTime = (sec: number): string => {
  if (!isFinite(sec) || sec < 0) return '–:––';
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${String(s).padStart(2, '0')}`;
};

export const fmtNum = (v: number | null | undefined, digits = 1): string =>
  v === null || v === undefined || !isFinite(v) ? '—' : v.toFixed(digits);

export const fmtMs = (ms: number): string => (ms < 1000 ? `${ms.toFixed(0)} ms` : `${(ms / 1000).toFixed(1)} s`);

export const errText = (e: unknown): string =>
  e instanceof Error ? `${e.name}: ${e.message}` : typeof e === 'object' && e && 'name' in e ? `${(e as { name: string }).name}: ${(e as { message?: string }).message ?? ''}` : String(e);

export const isStandalone = (): boolean =>
  (navigator as Navigator & { standalone?: boolean }).standalone === true || matchMedia('(display-mode: standalone)').matches;

/** Run fn on every animation frame while `el` is visible on screen and the page is visible. */
export function whileVisible(el: Element, fn: () => void): void {
  let visible = false;
  let raf = 0;
  const loop = (): void => {
    fn();
    raf = requestAnimationFrame(loop);
  };
  const update = (): void => {
    const run = visible && document.visibilityState === 'visible';
    if (run && !raf) raf = requestAnimationFrame(loop);
    if (!run && raf) { cancelAnimationFrame(raf); raf = 0; }
  };
  new IntersectionObserver((e) => { visible = e[0].isIntersecting; update(); }).observe(el);
  document.addEventListener('visibilitychange', update);
}
