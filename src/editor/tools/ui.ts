import './tools.css';
import { h } from '../panels';

/**
 * Small UI kit for the tool windows (Navigation, Particles, Animator): floating frosted-glass windows
 * and compact fields. Fields call `onInput` live while dragging and `onCommit` once when an edit ends,
 * so the editor records one undo step per edit, not one per pixel.
 */

export interface FieldHooks {
  /** Live change (dragging a number, moving a key). */
  onInput?: () => void;
  /** Edit finished (pointer up, Enter, blur). */
  onCommit?: () => void;
}

const fmt = (v: number) => (Math.abs(v) >= 100 ? v.toFixed(0) : Math.abs(v) >= 10 ? v.toFixed(1) : (Math.round(v * 1000) / 1000).toString());

/** A floating window with a title bar you can drag, a close button and a resizable body. */
export class FloatWindow {
  readonly el: HTMLElement;
  readonly body: HTMLElement;
  readonly head: HTMLElement;
  readonly actions: HTMLElement;
  onClose: (() => void) | null = null;
  constructor(readonly id: string, title: string, opts: { x: number; y: number; w: number; h: number }) {
    const saved = JSON.parse(localStorage.getItem('zron.win.' + id) ?? 'null');
    const r = { ...opts, ...(saved ?? {}) };
    this.actions = h('div', { class: 'zt-actions' });
    const close = h('button', { class: 'zt-x', title: 'Close' }, '×');
    this.head = h('div', { class: 'zt-head' }, h('b', {}, title), this.actions, close);
    this.body = h('div', { class: 'zt-body' });
    this.el = h('div', { class: 'zt-win', 'data-win': id }, this.head, this.body);
    Object.assign(this.el.style, { left: r.x + 'px', top: r.y + 'px', width: r.w + 'px', height: r.h + 'px' });
    close.onclick = () => this.toggle(false);
    let sx = 0, sy = 0, ox = 0, oy = 0, drag = false;
    this.head.onpointerdown = (e) => {
      if ((e.target as HTMLElement).closest('button,input,select')) return;
      drag = true; sx = e.clientX; sy = e.clientY; ox = this.el.offsetLeft; oy = this.el.offsetTop;
      this.head.setPointerCapture(e.pointerId);
      this.front();
    };
    this.head.onpointermove = (e) => {
      if (!drag) return;
      const x = Math.max(0, Math.min(innerWidth - 80, ox + e.clientX - sx)), y = Math.max(0, Math.min(innerHeight - 40, oy + e.clientY - sy));
      this.el.style.left = x + 'px'; this.el.style.top = y + 'px';
    };
    this.head.onpointerup = () => { drag = false; this.save(); };
    this.el.onpointerdown = () => this.front();
    new ResizeObserver(() => this.save()).observe(this.el);
    document.body.append(this.el);
  }
  private save() {
    if (!this.open) return;
    localStorage.setItem('zron.win.' + this.id, JSON.stringify({ x: this.el.offsetLeft, y: this.el.offsetTop, w: this.el.offsetWidth, h: this.el.offsetHeight }));
  }
  front() {
    document.querySelectorAll<HTMLElement>('.zt-win').forEach((w) => (w.style.zIndex = '45'));
    this.el.style.zIndex = '46';
  }
  get open() {
    return this.el.classList.contains('on');
  }
  toggle(on = !this.open) {
    this.el.classList.toggle('on', on);
    if (on) this.front();
    else this.onClose?.();
    return on;
  }
}

/** A number box: drag sideways to scrub (Shift = 10x), click to type. */
export function num(get: () => number, set: (v: number) => void, o: FieldHooks & { min?: number; max?: number; step?: number; int?: boolean; title?: string } = {}) {
  const inp = h('input', { class: 'zt-num', value: fmt(get()), title: o.title ?? '' }) as HTMLInputElement;
  const step = o.step ?? (o.int ? 1 : 0.05);
  const cl = (v: number) => { v = Math.min(o.max ?? Infinity, Math.max(o.min ?? -Infinity, v)); return o.int ? Math.round(v) : Math.round(v * 10000) / 10000; };
  let sx = 0, sv = 0, moved = false, drag = false;
  inp.onpointerdown = (e) => {
    if (document.activeElement === inp) return;
    e.preventDefault();
    drag = true; moved = false; sx = e.clientX; sv = get();
    inp.setPointerCapture(e.pointerId);
  };
  inp.onpointermove = (e) => {
    if (!drag) return;
    const dx = e.clientX - sx;
    if (Math.abs(dx) > 2) moved = true;
    if (!moved) return;
    set(cl(sv + Math.round(dx / 3) * step * (e.shiftKey ? 10 : 1)));
    inp.value = fmt(get());
    o.onInput?.();
  };
  inp.onpointerup = () => {
    if (!drag) return;
    drag = false;
    if (moved) o.onCommit?.();
    else { inp.focus(); inp.select(); }
  };
  inp.onkeydown = (e) => { e.stopPropagation(); if (e.key === 'Enter') inp.blur(); };
  inp.onchange = () => {
    const v = Number(inp.value);
    if (Number.isFinite(v)) { set(cl(v)); o.onInput?.(); o.onCommit?.(); }
    inp.value = fmt(get());
  };
  (inp as any).refresh = () => { if (document.activeElement !== inp) inp.value = fmt(get()); };
  return inp;
}

export function check(get: () => boolean, set: (v: boolean) => void, o: FieldHooks = {}) {
  const c = h('input', { type: 'checkbox', class: 'zt-check' }) as HTMLInputElement;
  c.checked = get();
  c.onchange = () => { set(c.checked); o.onInput?.(); o.onCommit?.(); };
  return c;
}

export function select<T extends string>(options: readonly T[], get: () => T, set: (v: T) => void, o: FieldHooks & { labels?: Record<string, string> } = {}) {
  const s = h('select', { class: 'zt-sel' }, ...options.map((x) => h('option', { value: x }, o.labels?.[x] ?? x))) as HTMLSelectElement;
  s.value = get();
  s.onchange = () => { set(s.value as T); o.onInput?.(); o.onCommit?.(); };
  s.onkeydown = (e) => e.stopPropagation();
  return s;
}

export function text(get: () => string, set: (v: string) => void, o: FieldHooks & { placeholder?: string } = {}) {
  const t = h('input', { class: 'zt-txt', value: get(), placeholder: o.placeholder ?? '' }) as HTMLInputElement;
  t.onkeydown = (e) => { e.stopPropagation(); if (e.key === 'Enter') t.blur(); };
  t.onchange = () => { set(t.value); o.onInput?.(); o.onCommit?.(); };
  return t;
}

export function color(get: () => string, set: (v: string) => void, o: FieldHooks = {}) {
  const c = h('input', { type: 'color', class: 'zt-color', value: get() }) as HTMLInputElement;
  c.oninput = () => { set(c.value); o.onInput?.(); };
  c.onchange = () => { set(c.value); o.onCommit?.(); };
  return c;
}

export function btn(label: string, run: () => void, cls = '', title = label) {
  const b = h('button', { class: 'zt-btn ' + cls, title }, label);
  b.onclick = run;
  b.onmousedown = (e) => e.preventDefault();
  return b;
}

/** A labelled row: label on the left, controls on the right. */
export function row(label: string, ...kids: (Node | string | null | undefined | false)[]) {
  return h('div', { class: 'zt-row' }, h('label', {}, label), h('div', { class: 'zt-ctl' }, ...kids));
}

/** A collapsible section (open state remembered per key). */
export function section(key: string, title: string, ...kids: (Node | null | undefined | false)[]) {
  const closed = localStorage.getItem('zron.sec.' + key) === '0';
  const head = h('div', { class: 'zt-sec-h' }, h('span', { class: 'zt-caret' }, '▸'), title);
  const body = h('div', { class: 'zt-sec-b' }, ...kids);
  const el = h('div', { class: 'zt-sec' + (closed ? '' : ' open') }, head, body);
  head.onclick = () => { el.classList.toggle('open'); localStorage.setItem('zron.sec.' + key, el.classList.contains('open') ? '1' : '0'); };
  return el;
}

/** [min, max] pair of numbers. */
export function range(get: () => [number, number], set: (v: [number, number]) => void, o: FieldHooks & { min?: number; max?: number; step?: number } = {}) {
  return h('div', { class: 'zt-pair' },
    num(() => get()[0], (v) => set([v, Math.max(v, get()[1])]), o),
    h('span', { class: 'zt-dim' }, 'to'),
    num(() => get()[1], (v) => set([Math.min(get()[0], v), v]), o),
  );
}

export function vec3(get: () => [number, number, number], set: (v: [number, number, number]) => void, o: FieldHooks & { step?: number } = {}) {
  const f = (i: number) => num(() => get()[i], (v) => { const a = [...get()] as [number, number, number]; a[i] = v; set(a); }, o);
  return h('div', { class: 'zt-vec' }, f(0), f(1), f(2));
}

/** Refreshes every number box under an element (after live data changed elsewhere). */
export function refreshAll(root: HTMLElement) {
  root.querySelectorAll<HTMLInputElement>('.zt-num').forEach((i) => (i as any).refresh?.());
}
