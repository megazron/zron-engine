import { h } from '../panels';
import { evalCurve, evalGradient, rgbToHex, type Curve, type CurveKey, type Gradient } from '../../engine/index';
import { color, type FieldHooks } from './ui';

/**
 * Curve editor: drag keys, double-click empty space to add one, double-click a key to cycle its
 * ease (linear, smooth, step), right-click a key to delete it. The value range grows to fit the keys.
 */
export function curveEditor(get: () => Curve, set: (c: Curve) => void, o: FieldHooks & { min?: number; max?: number; label?: string } = {}) {
  const cv = h('canvas', { class: 'zt-curve', width: 520, height: 184 }) as HTMLCanvasElement;
  const ctx = cv.getContext('2d')!;
  const fixedMin = o.min ?? 0;
  let hi = 1, sel = -1, drag = -1;
  const keys = () => get().keys;
  const span = () => {
    const mx = Math.max(o.max ?? 1, ...keys().map((k) => k.v));
    hi = o.max !== undefined ? o.max : Math.max(1, Math.ceil(mx * 1.25 * 4) / 4);
    return hi - fixedMin;
  };
  const P = 10;
  const toX = (t: number) => P + t * (cv.width - 2 * P);
  const toY = (v: number) => cv.height - P - ((v - fixedMin) / span()) * (cv.height - 2 * P);
  const fromEvt = (e: PointerEvent | MouseEvent) => {
    const r = cv.getBoundingClientRect();
    const x = ((e.clientX - r.left) / r.width) * cv.width, y = ((e.clientY - r.top) / r.height) * cv.height;
    return { t: Math.min(1, Math.max(0, (x - P) / (cv.width - 2 * P))), v: fixedMin + ((cv.height - P - y) / (cv.height - 2 * P)) * span(), x, y };
  };
  const hit = (x: number, y: number) => keys().findIndex((k) => Math.hypot(toX(k.t) - x, toY(k.v) - y) < 12);
  const draw = () => {
    const W = cv.width, H = cv.height;
    ctx.clearRect(0, 0, W, H);
    ctx.strokeStyle = 'rgba(255,255,255,.06)';
    ctx.lineWidth = 1;
    for (let i = 0; i <= 4; i++) { const x = P + (i / 4) * (W - 2 * P); ctx.beginPath(); ctx.moveTo(x, P); ctx.lineTo(x, H - P); ctx.stroke(); }
    for (let i = 0; i <= 2; i++) { const y = P + (i / 2) * (H - 2 * P); ctx.beginPath(); ctx.moveTo(P, y); ctx.lineTo(W - P, y); ctx.stroke(); }
    ctx.fillStyle = '#5b6678';
    ctx.font = '18px ui-monospace, monospace';
    ctx.fillText(hi.toFixed(2), P + 4, P + 18);
    if (o.label) { ctx.fillStyle = '#8a96a8'; ctx.fillText(o.label, W - P - ctx.measureText(o.label).width - 4, P + 18); }
    const c = get();
    ctx.strokeStyle = '#3dfa9a';
    ctx.lineWidth = 3;
    ctx.beginPath();
    for (let i = 0; i <= 100; i++) { const t = i / 100; const x = toX(t), y = toY(evalCurve(c, t)); i ? ctx.lineTo(x, y) : ctx.moveTo(x, y); }
    ctx.stroke();
    keys().forEach((k, i) => {
      ctx.beginPath();
      ctx.arc(toX(k.t), toY(k.v), i === sel ? 9 : 7, 0, Math.PI * 2);
      ctx.fillStyle = i === sel ? '#3dfa9a' : '#0b120f';
      ctx.fill();
      ctx.strokeStyle = k.ease === 'step' ? '#ffc23d' : k.ease === 'smooth' ? '#2bb8ff' : '#3dfa9a';
      ctx.lineWidth = 3;
      ctx.stroke();
    });
  };
  const write = (ks: CurveKey[]) => { set({ keys: ks }); draw(); };
  cv.onpointerdown = (e) => {
    if (e.button !== 0) return;
    const p = fromEvt(e);
    drag = sel = hit(p.x, p.y);
    if (drag >= 0) cv.setPointerCapture(e.pointerId);
    draw();
  };
  cv.onpointermove = (e) => {
    if (drag < 0) return;
    const p = fromEvt(e);
    const ks = keys().map((k) => ({ ...k }));
    const k = ks[drag];
    // end keys stay at t=0 and t=1 so the curve always covers the whole life
    const first = drag === 0, last = drag === ks.length - 1;
    k.t = first ? 0 : last ? 1 : Math.min(ks[drag + 1].t - 0.01, Math.max(ks[drag - 1].t + 0.01, p.t));
    k.v = Math.max(o.min ?? -Infinity, Math.min(o.max ?? Infinity, Math.round(p.v * 1000) / 1000));
    write(ks);
    o.onInput?.();
  };
  cv.onpointerup = () => { if (drag >= 0) o.onCommit?.(); drag = -1; };
  cv.ondblclick = (e) => {
    const p = fromEvt(e);
    const i = hit(p.x, p.y);
    const ks = keys().map((k) => ({ ...k }));
    if (i >= 0) {
      const order: (CurveKey['ease'])[] = ['linear', 'smooth', 'step'];
      ks[i].ease = order[(order.indexOf(ks[i].ease ?? 'linear') + 1) % 3];
    } else {
      ks.push({ t: p.t, v: Math.round(evalCurve(get(), p.t) * 1000) / 1000 });
      ks.sort((a, b) => a.t - b.t);
    }
    write(ks);
    o.onInput?.(); o.onCommit?.();
  };
  cv.oncontextmenu = (e) => {
    e.preventDefault();
    const p = fromEvt(e);
    const i = hit(p.x, p.y);
    if (i < 0 || keys().length <= 2) return;
    write(keys().filter((_, j) => j !== i));
    sel = -1;
    o.onInput?.(); o.onCommit?.();
  };
  draw();
  const wrap = h('div', {}, cv, h('div', { class: 'zt-hint' }, 'drag keys · double-click: add key / change ease · right-click: delete'));
  (wrap as any).redraw = draw;
  return wrap;
}

/** Gradient editor: colour stops under a preview bar (click the bar to add, drag to move, right-click to delete) plus an alpha curve. */
export function gradientEditor(get: () => Gradient, set: (g: Gradient) => void, o: FieldHooks = {}) {
  const bar = h('canvas', { width: 520, height: 44 }) as HTMLCanvasElement;
  const ctx = bar.getContext('2d')!;
  const stops = h('div', {});
  const grad = h('div', { class: 'zt-grad' }, bar, stops);
  let sel = 0;
  const picker = h('div', { class: 'zt-ctl' });
  const draw = () => {
    const g = get();
    const W = bar.width, H = bar.height;
    for (let x = 0; x < W; x += 11) for (let y = 0; y < H; y += 11) { ctx.fillStyle = ((x + y) / 11) % 2 ? '#1c2420' : '#0e1411'; ctx.fillRect(x, y, 11, 11); }
    const tmp = [0, 0, 0, 0];
    for (let x = 0; x < W; x++) {
      evalGradient(g, x / (W - 1), tmp);
      ctx.fillStyle = `rgba(${tmp[0] * 255},${tmp[1] * 255},${tmp[2] * 255},${tmp[3]})`;
      ctx.fillRect(x, 0, 1, H);
    }
    stops.textContent = '';
    g.colors.forEach((s, i) => {
      const m = h('div', { class: 'zt-stop' + (i === sel ? ' sel' : ''), style: `left:${s.t * 100}%;background:${s.c}` });
      m.onpointerdown = (e) => {
        e.stopPropagation();
        sel = i;
        m.setPointerCapture(e.pointerId);
        const r = grad.getBoundingClientRect();
        let moved = false;
        m.onpointermove = (ev) => {
          moved = true;
          const t = Math.min(1, Math.max(0, (ev.clientX - r.left) / r.width));
          const cs = get().colors.map((c) => ({ ...c }));
          cs[i].t = Math.round(t * 1000) / 1000;
          set({ ...get(), colors: cs });
          m.style.left = t * 100 + '%';
          drawBar();
          o.onInput?.();
        };
        m.onpointerup = () => {
          m.onpointermove = null;
          const cs = [...get().colors].sort((a, b) => a.t - b.t);
          sel = cs.indexOf(get().colors[i]);
          set({ ...get(), colors: cs });
          if (moved) o.onCommit?.();
          draw();
        };
        renderPicker();
      };
      m.oncontextmenu = (e) => {
        e.preventDefault();
        if (get().colors.length <= 1) return;
        set({ ...get(), colors: get().colors.filter((_, j) => j !== i) });
        sel = 0;
        o.onInput?.(); o.onCommit?.();
        draw();
      };
      stops.append(m);
    });
    renderPicker();
  };
  const drawBar = () => {
    const g = get(), W = bar.width, H = bar.height, tmp = [0, 0, 0, 0];
    for (let x = 0; x < W; x++) { evalGradient(g, x / (W - 1), tmp); ctx.clearRect(x, 0, 1, H); ctx.fillStyle = `rgba(${tmp[0] * 255},${tmp[1] * 255},${tmp[2] * 255},${Math.max(0.15, tmp[3])})`; ctx.fillRect(x, 0, 1, H); }
  };
  const renderPicker = () => {
    picker.textContent = '';
    const s = get().colors[sel];
    if (!s) return;
    picker.append(
      h('span', { class: 'zt-dim' }, `stop ${sel + 1} at ${(s.t * 100).toFixed(0)}%`),
      color(() => get().colors[sel]?.c ?? '#ffffff', (v) => { const cs = get().colors.map((c) => ({ ...c })); if (cs[sel]) cs[sel].c = v; set({ ...get(), colors: cs }); draw(); }, o),
    );
  };
  bar.onclick = (e) => {
    const r = bar.getBoundingClientRect();
    const t = Math.round(((e.clientX - r.left) / r.width) * 1000) / 1000;
    const tmp = evalGradient(get(), t);
    const cs = [...get().colors, { t, c: rgbToHex(tmp[0], tmp[1], tmp[2]) }].sort((a, b) => a.t - b.t);
    sel = cs.findIndex((c) => c.t === t);
    set({ ...get(), colors: cs });
    o.onInput?.(); o.onCommit?.();
    draw();
  };
  const alpha = curveEditor(() => ({ keys: get().alpha }), (c) => { set({ ...get(), alpha: c.keys }); drawBar(); }, { ...o, min: 0, max: 1, label: 'alpha' });
  draw();
  return h('div', {}, grad, picker, alpha);
}
