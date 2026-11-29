import { h, toast } from '../panels';
import type { Editor } from '../editor';
import * as Z from '../../engine/index';
import type { AnimGraph, AnimLayer, AnimState, Transition, Condition, CondOp, ParamType } from '../../engine/index';
import { FloatWindow, num, check, select, text, btn, row, section } from './ui';

type Sel = { kind: 'state'; name: string } | { kind: 'tr'; index: number } | null;
const OPS: CondOp[] = ['true', 'false', 'gt', 'lt', 'eq', 'neq', 'trigger'];
const OP_LABEL: Record<string, string> = { true: 'is true', false: 'is false', gt: '>', lt: '<', eq: '=', neq: '≠', trigger: 'fired' };
const ANY = '*';

/**
 * Animator window: a node graph of states and transitions per layer, with parameters, layer settings
 * (weight, override or additive, bone mask), state settings (clip or 1D/2D blend tree, speed, loop,
 * events) and transition settings (conditions, exit time, blend, offset, interruption). While the
 * graph runs (it previews in edit mode too) the current state lights up and parameters can be pushed live.
 */
export class AnimatorPanel {
  readonly win: FloatWindow;
  private layer = 0;
  private sel: Sel = null;
  private pan = { x: 60, y: 140 };
  private zoom = 1;
  private graphEl = h('div', { class: 'zt-graph' });
  private svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  private side = h('div', { class: 'zt-side' });
  private nodes = new Map<string, HTMLElement>();
  private raf = 0;
  private mine = false;
  private linking: { from: string; line: SVGLineElement } | null = null;

  constructor(private ed: Editor) {
    this.win = new FloatWindow('animator', 'Animator', { x: 260, y: Math.max(64, innerHeight - 520), w: Math.min(980, innerWidth - 600), h: 450 });
    this.graphEl.append(this.svg);
    for (const ev of ['select', 'history', 'play', 'project']) ed.on(ev, () => { this.sel = ev === 'select' ? null : this.sel; this.render(); });
    ed.on('scene', () => { if (!this.mine) this.render(); });
    this.win.onClose = () => cancelAnimationFrame(this.raf);
    this.bindGraphInput();
  }

  toggle(on?: boolean) {
    const o = this.win.toggle(on);
    cancelAnimationFrame(this.raf);
    if (o) { this.render(); this.live(); }
    return o;
  }

  private get entity(): Z.Entity | 0 {
    const e = this.ed.selection;
    return e && this.ed.world.has(e, Z.AnimGraphComponent) ? e : 0;
  }
  private comp() {
    return this.ed.world.get(this.entity as Z.Entity, Z.AnimGraphComponent)!;
  }
  private graph(): AnimGraph {
    return this.comp().graph as AnimGraph;
  }
  private L(): AnimLayer {
    return this.graph().layers[Math.min(this.layer, this.graph().layers.length - 1)];
  }
  private player() {
    return this.entity ? this.ed.app.animGraphs.player(this.entity) : undefined;
  }
  private clips(): string[] {
    const p = this.player();
    if (p) return p.clipNames();
    return this.ed.app.sync.model(this.entity as Z.Entity)?.animations.map((a) => a.name) ?? [];
  }

  /** Structural edit: new graph object (the runtime rebuilds, keeping parameter values). One undo step. */
  private mutate(fn: (g: AnimGraph) => void, rerender = true) {
    if (!this.entity) return;
    if (!this.ed.playing) this.ed.beginChange();
    const g = JSON.parse(JSON.stringify(this.graph())) as AnimGraph;
    fn(g);
    this.comp().graph = g;
    this.commit();
    if (rerender) this.render();
  }
  private commit() {
    if (!this.ed.playing) this.ed.endChange();
    this.mine = true;
    this.ed.emit('scene');
    this.mine = false;
  }
  /** Live edit for number boxes: begin on first change, commit on release. */
  private liveSet(fn: (g: AnimGraph) => void) {
    if (!this.ed.playing) this.ed.beginChange();
    const g = JSON.parse(JSON.stringify(this.graph())) as AnimGraph;
    fn(g);
    this.comp().graph = g;
  }
  private hooks = { onCommit: () => this.commit() };

  // ---------------- render ----------------
  render() {
    if (!this.win.open) return;
    const b = this.win.body;
    b.textContent = '';
    this.win.actions.textContent = '';
    const e = this.entity;
    if (!e) {
      const sel = this.ed.selection;
      const hasModel = sel && this.ed.app.sync.model(sel)?.animations.length;
      b.append(h('div', { class: 'zt-empty' },
        'Select an entity that has an AnimGraph, or add one.', h('br'), h('br'),
        btn('New robot character', () => this.newCharacter(), 'primary'), ' ',
        sel ? btn(hasModel ? 'Add graph to selection' : 'Add graph (selection has no clips yet)', () => this.addGraph(sel as Z.Entity)) : null,
        h('div', { class: 'zt-note', style: 'margin-top:12px' }, 'A graph is a state machine per layer: states play clips or blend trees, transitions fire on parameter conditions or exit times. It runs in the editor too, so you can try parameters without pressing Play.')));
      return;
    }
    if (!this.graph()) {
      b.append(h('div', { class: 'zt-empty' }, 'This AnimGraph is empty.', h('br'), h('br'),
        btn('Make a locomotion graph from the clips', () => { this.ed.change(() => (this.comp().graph = Z.locomotionGraph(this.clips()))); this.render(); }, 'primary')));
      return;
    }
    const g = this.graph();
    if (this.layer >= g.layers.length) this.layer = 0;
    // layer tabs
    const tabs = h('div', { class: 'zt-tabs' }, ...g.layers.map((l, i) => {
      const t = btn(`${l.name}${l.blend === 'additive' ? ' +' : ''}`, () => { this.layer = i; this.sel = null; this.render(); }, i === this.layer ? 'on' : '');
      return t;
    }), btn('+ layer', () => this.mutate((g) => { g.layers.push({ name: `Layer ${g.layers.length}`, weight: 1, blend: 'override', mask: [], entry: '', states: [], transitions: [] }); this.layer = g.layers.length - 1; })),
    h('span', { class: 'zt-dim', style: 'margin-left:auto' }, 'double-click: new state · drag ● to link · Del: delete · wheel: zoom'));
    this.win.actions.append(
      btn('Fit', () => this.fit()),
      btn('Copy JSON', () => { void navigator.clipboard?.writeText(JSON.stringify(g, null, 2)); toast('Graph JSON copied'); }),
    );
    b.append(h('div', { class: 'zt-split' }, h('div', { class: 'zt-col' }, tabs, this.graphEl), this.side));
    this.drawGraph();
    this.drawSide();
  }

  private stateBox(name: string) {
    const L = this.L();
    const s = L.states.find((x) => x.name === name);
    const n = h('div', { class: 'zt-node' + (name === ANY ? ' any' : '') + (name === L.entry ? ' entry' : '') }, name === ANY ? 'Any state' : name,
      h('small', {}, name === ANY ? 'transitions from every state' : s ? motionLabel(s) : ''), h('div', { class: 'bar' }, h('i')));
    const pos = name === ANY ? (L as any).anyPos ?? [-200, -120] : s?.pos ?? [0, 0];
    n.style.left = pos[0] * this.zoom + this.pan.x + 'px';
    n.style.top = pos[1] * this.zoom + this.pan.y + 'px';
    n.style.transform = `scale(${this.zoom})`;
    n.style.transformOrigin = '0 0';
    if (this.sel?.kind === 'state' && this.sel.name === name) n.classList.add('sel');
    const handle = h('span', { title: 'Drag to another state to add a transition', style: 'position:absolute;right:-7px;top:50%;margin-top:-7px;width:14px;height:14px;border-radius:7px;background:#0b120f;border:2px solid #3dfa9a;cursor:crosshair' });
    n.append(handle);
    handle.onpointerdown = (ev) => {
      ev.stopPropagation();
      const line = document.createElementNS('http://www.w3.org/2000/svg', 'line');
      line.setAttribute('stroke', '#3dfa9a'); line.setAttribute('stroke-width', '2'); line.setAttribute('stroke-dasharray', '5 4');
      this.svg.append(line);
      this.linking = { from: name, line };
      this.graphEl.setPointerCapture(ev.pointerId);
      this.moveLink(ev);
    };
    let sx = 0, sy = 0, p0 = [0, 0], drag = false, moved = false;
    n.onpointerdown = (ev) => {
      if (ev.button !== 0) return;
      ev.stopPropagation();
      drag = true; moved = false; sx = ev.clientX; sy = ev.clientY; p0 = [...pos];
      n.setPointerCapture(ev.pointerId);
      this.sel = { kind: 'state', name };
      this.nodes.forEach((x, k) => x.classList.toggle('sel', k === name));
      this.drawSide();
    };
    n.onpointermove = (ev) => {
      if (!drag) return;
      const dx = (ev.clientX - sx) / this.zoom, dy = (ev.clientY - sy) / this.zoom;
      if (Math.abs(dx) + Math.abs(dy) > 2 && !moved) { moved = true; if (!this.ed.playing) this.ed.beginChange(); }
      if (!moved) return;
      // layout only: change in place (no runtime rebuild while dragging)
      const np: [number, number] = [Math.round((p0[0] + dx) / 10) * 10, Math.round((p0[1] + dy) / 10) * 10];
      if (name === ANY) (L as any).anyPos = np; else if (s) s.pos = np;
      n.style.left = np[0] * this.zoom + this.pan.x + 'px';
      n.style.top = np[1] * this.zoom + this.pan.y + 'px';
      this.drawEdges();
    };
    n.onpointerup = () => { if (drag && moved) this.commit(); drag = false; };
    n.ondblclick = (ev) => { ev.stopPropagation(); if (s) { this.mutate((g) => (g.layers[this.layer].entry = name)); toast(`${name} is now the entry state`); } };
    return n;
  }

  private drawGraph() {
    for (const n of this.nodes.values()) n.remove();
    this.nodes.clear();
    const L = this.L();
    for (const name of [ANY, ...L.states.map((s) => s.name)]) {
      const n = this.stateBox(name);
      this.nodes.set(name, n);
      this.graphEl.append(n);
    }
    requestAnimationFrame(() => this.drawEdges());
  }

  private center(name: string) {
    const n = this.nodes.get(name);
    if (!n) return null;
    return { x: n.offsetLeft + (n.offsetWidth * this.zoom) / 2, y: n.offsetTop + (n.offsetHeight * this.zoom) / 2 };
  }

  private drawEdges() {
    const svg = this.svg;
    for (const c of [...svg.children]) if (c !== this.linking?.line) c.remove();
    const L = this.L();
    const rt = this.player()?.runtime;
    const lr = rt?.layers[this.layer] as any;
    L.transitions.forEach((t, i) => {
      const a = this.center(t.from === ANY ? ANY : t.from), b = this.center(t.to);
      if (!a || !b) return;
      // offset parallel arrows so A->B and B->A do not overlap
      const dx = b.x - a.x, dy = b.y - a.y, l = Math.hypot(dx, dy) || 1;
      const ox = (-dy / l) * 7, oy = (dx / l) * 7;
      const active = lr?.tr && lr.tr.from === t.from && lr.tr.to === t.to;
      const selOn = this.sel?.kind === 'tr' && this.sel.index === i;
      const col = selOn ? '#3dfa9a' : active ? '#ffc23d' : 'rgba(200,230,215,.45)';
      const line = document.createElementNS('http://www.w3.org/2000/svg', 'line');
      line.setAttribute('x1', String(a.x + ox)); line.setAttribute('y1', String(a.y + oy));
      line.setAttribute('x2', String(b.x + ox)); line.setAttribute('y2', String(b.y + oy));
      line.setAttribute('stroke', col); line.setAttribute('stroke-width', selOn || active ? '3' : '2');
      line.setAttribute('class', 'tr');
      const hit = line.cloneNode() as SVGLineElement;
      hit.setAttribute('stroke', 'transparent'); hit.setAttribute('stroke-width', '14');
      hit.addEventListener('pointerdown', (ev) => { ev.stopPropagation(); this.sel = { kind: 'tr', index: i }; this.nodes.forEach((x) => x.classList.remove('sel')); this.drawEdges(); this.drawSide(); });
      // arrow head at the middle
      const mx = (a.x + b.x) / 2 + ox, my = (a.y + b.y) / 2 + oy, ux = dx / l, uy = dy / l;
      const head = document.createElementNS('http://www.w3.org/2000/svg', 'path');
      head.setAttribute('d', `M ${mx + ux * 7} ${my + uy * 7} L ${mx - ux * 5 - uy * 6} ${my - uy * 5 + ux * 6} L ${mx - ux * 5 + uy * 6} ${my - uy * 5 - ux * 6} Z`);
      head.setAttribute('fill', col);
      svg.append(line, head, hit);
    });
  }

  private moveLink(ev: PointerEvent) {
    if (!this.linking) return;
    const r = this.graphEl.getBoundingClientRect();
    const a = this.center(this.linking.from)!;
    const l = this.linking.line;
    l.setAttribute('x1', String(a.x)); l.setAttribute('y1', String(a.y));
    l.setAttribute('x2', String(ev.clientX - r.left)); l.setAttribute('y2', String(ev.clientY - r.top));
  }

  private bindGraphInput() {
    const G = this.graphEl;
    let panning = false, sx = 0, sy = 0, p0 = { x: 0, y: 0 };
    G.onpointerdown = (ev) => {
      if (ev.target !== G && ev.target !== this.svg) return;
      panning = true; sx = ev.clientX; sy = ev.clientY; p0 = { ...this.pan };
      G.setPointerCapture(ev.pointerId);
      if (this.sel) { this.sel = null; this.nodes.forEach((x) => x.classList.remove('sel')); this.drawEdges(); this.drawSide(); }
    };
    G.onpointermove = (ev) => {
      if (this.linking) return this.moveLink(ev);
      if (!panning) return;
      this.pan = { x: p0.x + ev.clientX - sx, y: p0.y + ev.clientY - sy };
      this.layoutNodes();
    };
    G.onpointerup = (ev) => {
      panning = false;
      if (!this.linking) return;
      const from = this.linking.from;
      this.linking.line.remove();
      this.linking = null;
      const el = document.elementFromPoint(ev.clientX, ev.clientY)?.closest('.zt-node');
      const to = [...this.nodes.entries()].find(([, n]) => n === el)?.[0];
      if (!to || to === ANY || (to === from && from !== ANY)) return;
      const params = this.graph().params;
      const cond: Condition[] = params.length ? [{ param: params[0].name, op: params[0].type === 'trigger' ? 'trigger' : params[0].type === 'bool' ? 'true' : 'gt', value: 0 }] : [];
      this.mutate((g) => g.layers[this.layer].transitions.push({ from, to, conditions: cond, duration: 0.2, ...(cond.length ? {} : { exitTime: 1 }) }));
      this.sel = { kind: 'tr', index: this.L().transitions.length - 1 };
      this.drawSide();
      this.drawEdges();
    };
    G.ondblclick = (ev) => {
      if (ev.target !== G && ev.target !== this.svg) return;
      const r = G.getBoundingClientRect();
      const x = Math.round((ev.clientX - r.left - this.pan.x) / this.zoom / 10) * 10, y = Math.round((ev.clientY - r.top - this.pan.y) / this.zoom / 10) * 10;
      let name = 'State', k = 1;
      while (this.L().states.some((s) => s.name === name)) name = `State ${++k}`;
      const clip = this.clips()[0] ?? '';
      this.mutate((g) => { const l = g.layers[this.layer]; l.states.push({ name, motion: { type: 'clip', clip }, pos: [x, y] }); if (!l.entry) l.entry = name; });
      this.sel = { kind: 'state', name };
      this.render();
    };
    G.onwheel = (ev) => {
      ev.preventDefault();
      const r = G.getBoundingClientRect();
      const mx = ev.clientX - r.left, my = ev.clientY - r.top;
      const z = Math.min(2, Math.max(0.4, this.zoom * (ev.deltaY < 0 ? 1.1 : 1 / 1.1)));
      this.pan.x = mx - ((mx - this.pan.x) * z) / this.zoom;
      this.pan.y = my - ((my - this.pan.y) * z) / this.zoom;
      this.zoom = z;
      this.layoutNodes();
    };
    G.tabIndex = 0;
    G.onkeydown = (ev) => {
      ev.stopPropagation();
      if (ev.key !== 'Delete' && ev.key !== 'Backspace') return;
      this.deleteSelected();
    };
  }

  private layoutNodes() {
    const L = this.L();
    for (const [name, n] of this.nodes) {
      const s = L.states.find((x) => x.name === name);
      const pos = name === ANY ? (L as any).anyPos ?? [-200, -120] : s?.pos ?? [0, 0];
      n.style.left = pos[0] * this.zoom + this.pan.x + 'px';
      n.style.top = pos[1] * this.zoom + this.pan.y + 'px';
      n.style.transform = `scale(${this.zoom})`;
    }
    this.drawEdges();
  }

  private fit() {
    // bounds from the real (unscaled) node boxes; padding is in screen pixels so a small panel keeps the graph large
    const L = this.L();
    const pad = 28, W = this.graphEl.clientWidth, H = this.graphEl.clientHeight;
    if (W < 40 || H < 40) { requestAnimationFrame(() => this.fit()); return; }
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const [name, n] of this.nodes) {
      const p = name === ANY ? (L as any).anyPos ?? [-200, -120] : L.states.find((x) => x.name === name)?.pos ?? [0, 0];
      minX = Math.min(minX, p[0]); minY = Math.min(minY, p[1]);
      maxX = Math.max(maxX, p[0] + (n.offsetWidth || 130) + 8); maxY = Math.max(maxY, p[1] + (n.offsetHeight || 40));
    }
    if (!isFinite(minX)) return;
    this.zoom = Math.min(1.25, Math.max(0.35, Math.min((W - pad * 2) / (maxX - minX), (H - pad * 2) / (maxY - minY))));
    this.pan = { x: (W - (maxX - minX) * this.zoom) / 2 - minX * this.zoom, y: (H - (maxY - minY) * this.zoom) / 2 - minY * this.zoom };
    this.layoutNodes();
  }

  private deleteSelected() {
    const s = this.sel;
    if (!s) return;
    if (s.kind === 'tr') this.mutate((g) => g.layers[this.layer].transitions.splice(s.index, 1));
    else if (s.name !== ANY) this.mutate((g) => {
      const l = g.layers[this.layer];
      l.states = l.states.filter((x) => x.name !== s.name);
      l.transitions = l.transitions.filter((t) => t.from !== s.name && t.to !== s.name);
      if (l.entry === s.name) l.entry = l.states[0]?.name ?? '';
    });
    this.sel = null;
    this.render();
  }

  // ---------------- side panel ----------------
  private drawSide() {
    const side = this.side;
    side.textContent = '';
    const g = this.graph();
    const errs = Z.validateGraph(g, this.clips().length ? this.clips() : undefined);
    for (const e of errs.slice(0, 4)) side.append(h('div', { class: 'zt-warn' }, '⚠ ' + e));
    const c = this.comp();
    side.append(
      section('an-params', 'Parameters', this.paramsUI(g)),
      section('an-layer', 'Layer', this.layerUI(g)),
    );
    if (this.sel?.kind === 'state' && this.sel.name !== ANY) {
      const st = this.L().states.find((x) => x.name === (this.sel as any).name);
      if (st) side.append(section('an-state', `State: ${st.name}`, this.stateUI(st)));
    } else if (this.sel?.kind === 'tr') {
      const t = this.L().transitions[this.sel.index];
      if (t) side.append(section('an-tr', `Transition: ${t.from === ANY ? 'Any' : t.from} → ${t.to}`, this.trUI(t, this.sel.index)));
    } else side.append(h('div', { class: 'zt-note' }, 'Select a state or a transition arrow to edit it.'));
    side.append(section('an-graph', 'Graph',
      row('speed', num(() => c.speed, (v) => (c.speed = v), { min: 0, max: 5, step: 0.05, ...this.hooks })),
      row('root motion', check(() => !!g.rootMotion?.enabled, (v) => this.mutate((g) => (g.rootMotion = { bone: g.rootMotion?.bone ?? this.guessRoot(), enabled: v }))),
        select(this.bones(), () => g.rootMotion?.bone ?? this.guessRoot(), (v) => this.mutate((g) => (g.rootMotion = { enabled: true, bone: v })))),
      row('move entity', check(() => c.applyRootMotion, (v) => { if (!this.ed.playing) this.ed.beginChange(); c.applyRootMotion = v; this.commit(); })),
      h('div', { class: 'zt-note' }, 'Root motion: the root bone’s horizontal travel in the clips moves the entity (in play), the mesh stays put. IK chains are listed in the graph JSON (ik: upper, lower, end) and aimed from scripts with setIKTarget.'),
    ));
  }

  private bones() {
    const p = this.player();
    const names = p ? p.boneNames() : [];
    return names.length ? names : ['hips'];
  }
  private guessRoot() {
    const b = this.bones();
    return b.find((n) => /hips|pelvis|root/i.test(n)) ?? b[0];
  }

  private paramsUI(g: AnimGraph) {
    const list = h('div', { class: 'zt-list' });
    const p = this.player();
    g.params.forEach((pa, i) => {
      const live = p
        ? pa.type === 'trigger' ? btn('fire', () => p.trigger(pa.name), 'primary')
          : pa.type === 'bool' ? check(() => p.get(pa.name) !== 0, (v) => p.set(pa.name, v))
          : num(() => p.get(pa.name), (v) => p.set(pa.name, v), { step: pa.type === 'int' ? 1 : 0.05, int: pa.type === 'int', title: 'Live value (not saved)' })
        : null;
      if (live) live.classList.add('zt-live');
      list.append(h('div', { class: 'zt-item' },
        h('div', { class: 'zt-ctl' },
          text(() => pa.name, (v) => this.renameParam(pa.name, v), this.hooks),
          select(['float', 'int', 'bool', 'trigger'] as ParamType[], () => pa.type, (v) => this.mutate((g) => (g.params[i].type = v))),
          btn('×', () => this.mutate((g) => g.params.splice(i, 1)), 'danger', 'Remove'),
        ),
        h('div', { class: 'zt-ctl' }, h('span', { class: 'zt-dim' }, 'default'),
          pa.type === 'bool' ? check(() => !!pa.default, (v) => this.mutate((g) => (g.params[i].default = v)))
            : pa.type === 'trigger' ? h('span', { class: 'zt-dim' }, '-')
              : num(() => Number(pa.default ?? 0), (v) => this.liveSet((g) => (g.params[i].default = v)), { step: 0.05, ...this.hooks }),
          h('span', { class: 'zt-dim' }, 'live'), live),
      ));
    });
    return h('div', {}, list, btn('+ parameter', () => this.mutate((g) => { let n = 'param', k = 1; while (g.params.some((x) => x.name === n)) n = `param${++k}`; g.params.push({ name: n, type: 'float', default: 0 }); })));
  }

  private renameParam(from: string, to: string) {
    to = to.trim();
    if (!to || to === from) return;
    this.mutate((g) => {
      for (const p of g.params) if (p.name === from) p.name = to;
      for (const l of g.layers) {
        for (const s of l.states) {
          const m = s.motion as any;
          if (m.param === from) m.param = to;
          if (m.x === from) m.x = to;
          if (m.y === from) m.y = to;
          if (s.speedParam === from) s.speedParam = to;
        }
        for (const t of l.transitions) for (const c of t.conditions) if (c.param === from) c.param = to;
      }
    });
  }

  private layerUI(g: AnimGraph) {
    const i = this.layer, l = g.layers[i];
    const rt = this.player()?.runtime;
    const kids: (Node | null)[] = [
      row('name', text(() => l.name, (v) => this.mutate((g) => (g.layers[i].name = v || g.layers[i].name)))),
      row('weight', num(() => l.weight, (v) => { this.liveSet((g) => (g.layers[i].weight = v)); rt?.setLayerWeight(i, v); }, { min: 0, max: 1, step: 0.05, ...this.hooks })),
      i > 0 ? row('blend', select(['override', 'additive'] as const, () => l.blend, (v) => this.mutate((g) => (g.layers[i].blend = v)))) : null,
    ];
    if (i > 0) {
      const bones = this.bones();
      const mask = new Set(l.mask ?? []);
      const box = h('div', { style: 'max-height:120px;overflow:auto;display:grid;grid-template-columns:1fr 1fr;gap:2px 8px;font-size:11px' },
        ...bones.map((b) => h('label', { style: 'display:flex;gap:5px;align-items:center;color:#b9c5d2' },
          check(() => mask.has(b), (v) => this.mutate((g) => { const m = new Set(g.layers[i].mask ?? []); if (v) m.add(b); else m.delete(b); g.layers[i].mask = [...m]; }, false)), b)));
      kids.push(h('div', { class: 'zt-note' }, 'Mask (a bone includes its children; none ticked = whole body)'), box,
        btn('Remove layer', () => { this.mutate((g) => g.layers.splice(i, 1)); this.layer = 0; this.render(); }, 'danger'));
    }
    return h('div', {}, ...kids);
  }

  private stateUI(s: AnimState) {
    const L = this.layer;
    const idx = this.L().states.indexOf(s);
    const up = (fn: (st: AnimState) => void, rer = true) => this.mutate((g) => fn(g.layers[L].states[idx]), rer);
    const live = (fn: (st: AnimState) => void) => this.liveSet((g) => fn(g.layers[L].states[idx]));
    const clips = this.clips();
    const params = this.graph().params.filter((p) => p.type === 'float' || p.type === 'int').map((p) => p.name);
    const m = s.motion;
    const kids: (Node | null)[] = [
      row('name', text(() => s.name, (v) => this.renameState(s.name, v))),
      row('motion', select(['clip', 'blend1d', 'blend2d'] as const, () => m.type, (v) => up((st) => {
        const first = clips[0] ?? '';
        const p0 = params[0] ?? 'speed';
        st.motion = v === 'clip' ? { type: 'clip', clip: first } : v === 'blend1d' ? { type: 'blend1d', param: p0, points: [{ clip: first, at: 0 }, { clip: clips[1] ?? first, at: 1 }] }
          : { type: 'blend2d', x: p0, y: params[1] ?? p0, points: [{ clip: first, x: 0, y: 0 }, { clip: clips[1] ?? first, x: 0, y: 1 }, { clip: clips[2] ?? first, x: 1, y: 0 }, { clip: clips[3] ?? first, x: -1, y: 0 }] };
      }), { labels: { clip: 'clip', blend1d: '1D blend tree', blend2d: '2D blend tree' } })),
    ];
    if (m.type === 'clip') kids.push(row('clip', select(clips.length ? clips : [m.clip], () => m.clip, (v) => up((st) => ((st.motion as any).clip = v)))));
    else {
      if (m.type === 'blend1d') kids.push(row('parameter', select(params.length ? params : [m.param], () => m.param, (v) => up((st) => ((st.motion as any).param = v)))));
      else kids.push(row('x / y', select(params.length ? params : [m.x], () => m.x, (v) => up((st) => ((st.motion as any).x = v))), select(params.length ? params : [m.y], () => m.y, (v) => up((st) => ((st.motion as any).y = v)))));
      kids.push(this.blendPlot(s, idx));
      const pts = m.points as any[];
      pts.forEach((p, k) => kids.push(h('div', { class: 'zt-ctl', style: 'margin:2px 0' },
        select(clips.length ? clips : [p.clip], () => p.clip, (v) => up((st) => ((st.motion as any).points[k].clip = v))),
        ...(m.type === 'blend1d' ? [num(() => p.at, (v) => live((st) => ((st.motion as any).points[k].at = v)), { step: 0.05, ...this.hooks })]
          : [num(() => p.x, (v) => live((st) => ((st.motion as any).points[k].x = v)), { step: 0.05, ...this.hooks }), num(() => p.y, (v) => live((st) => ((st.motion as any).points[k].y = v)), { step: 0.05, ...this.hooks })]),
        btn('×', () => up((st) => (st.motion as any).points.splice(k, 1)), 'danger'),
      )));
      kids.push(btn('+ point', () => up((st) => { const mm = st.motion as any; mm.points.push(mm.type === 'blend1d' ? { clip: clips[0] ?? '', at: (mm.points.at(-1)?.at ?? 0) + 1 } : { clip: clips[0] ?? '', x: 0.5, y: 0.5 }); })));
    }
    kids.push(
      row('speed', num(() => s.speed ?? 1, (v) => live((st) => (st.speed = v)), { step: 0.05, ...this.hooks }),
        select(['', ...params], () => s.speedParam ?? '', (v) => up((st) => (st.speedParam = v || undefined)), { labels: { '': '× none' } })),
      row('loop', check(() => s.loop !== false, (v) => up((st) => (st.loop = v)))),
      row('entry state', this.L().entry === s.name ? h('span', { class: 'zt-dim' }, 'yes') : btn('make entry', () => this.mutate((g) => (g.layers[L].entry = s.name)))),
      h('div', { class: 'zt-note' }, 'Events (fire as the cycle passes the time, 0..1; scripts get world event "anim:event")'),
      ...(s.events ?? []).map((ev, k) => h('div', { class: 'zt-ctl', style: 'margin:2px 0' },
        num(() => ev.time, (v) => live((st) => (st.events![k].time = Math.min(1, Math.max(0, v)))), { min: 0, max: 1, step: 0.01, ...this.hooks }),
        text(() => ev.name, (v) => up((st) => (st.events![k].name = v), false)),
        btn('×', () => up((st) => st.events!.splice(k, 1)), 'danger'))),
      btn('+ event', () => up((st) => (st.events = [...(st.events ?? []), { time: 0.5, name: 'event' }]))),
      h('div', { style: 'margin-top:8px' }, btn('Delete state', () => { this.sel = { kind: 'state', name: s.name }; this.deleteSelected(); }, 'danger')),
    );
    return h('div', {}, ...kids);
  }

  /** A small plot of a blend tree's points with the live parameter marker (drag it to preview). */
  private blendPlot(s: AnimState, idx: number) {
    const cv = h('canvas', { class: 'zt-plot', width: 500, height: 240 }) as HTMLCanvasElement;
    const ctx = cv.getContext('2d')!;
    const m = s.motion as any;
    const is2 = m.type === 'blend2d';
    const pts: any[] = m.points;
    const xs = pts.map((p) => (is2 ? p.x : p.at)), ys = pts.map((p) => (is2 ? p.y : 0));
    const minX = Math.min(...xs, 0) - 0.5, maxX = Math.max(...xs, 1) + 0.5, minY = Math.min(...ys, -1) - 0.3, maxY = Math.max(...ys, 1) + 0.3;
    const X = (v: number) => ((v - minX) / (maxX - minX)) * cv.width, Y = (v: number) => cv.height - ((v - minY) / (maxY - minY)) * cv.height;
    const draw = () => {
      const p = this.player();
      ctx.clearRect(0, 0, cv.width, cv.height);
      const rt = p?.runtime;
      const st = this.L().states[idx] ?? s;
      const w = rt ? rt.motionWeights(st) : pts.map(() => 0);
      ctx.strokeStyle = 'rgba(255,255,255,.08)';
      ctx.beginPath(); ctx.moveTo(X(0), 0); ctx.lineTo(X(0), cv.height); ctx.moveTo(0, Y(0)); ctx.lineTo(cv.width, Y(0)); ctx.stroke();
      ctx.font = '18px ui-monospace, monospace';
      pts.forEach((pt, i) => {
        const x = X(is2 ? pt.x : pt.at), y = Y(is2 ? pt.y : 0);
        ctx.beginPath(); ctx.arc(x, y, 7 + (w[i] ?? 0) * 14, 0, Math.PI * 2);
        ctx.fillStyle = `rgba(61,250,154,${0.15 + (w[i] ?? 0) * 0.7})`; ctx.fill();
        ctx.fillStyle = '#cfe8d9'; ctx.fillText(pt.clip, x + 10, y - 10);
      });
      if (rt) {
        const vx = is2 ? rt.get(m.x) : rt.get(m.param), vy = is2 ? rt.get(m.y) : 0;
        ctx.strokeStyle = '#ffc23d'; ctx.lineWidth = 3;
        ctx.beginPath(); ctx.arc(X(vx), Y(vy), 9, 0, Math.PI * 2); ctx.stroke();
      }
    };
    let drag = false;
    const setFrom = (ev: PointerEvent) => {
      const r = cv.getBoundingClientRect();
      const vx = minX + ((ev.clientX - r.left) / r.width) * (maxX - minX);
      const vy = minY + (1 - (ev.clientY - r.top) / r.height) * (maxY - minY);
      const p = this.player();
      if (!p) return;
      if (is2) { p.set(m.x, Math.round(vx * 100) / 100); p.set(m.y, Math.round(vy * 100) / 100); } else p.set(m.param, Math.round(vx * 100) / 100);
    };
    cv.onpointerdown = (ev) => { drag = true; cv.setPointerCapture(ev.pointerId); setFrom(ev); };
    cv.onpointermove = (ev) => { if (drag) setFrom(ev); };
    cv.onpointerup = () => (drag = false);
    (cv as any).zDraw = draw;
    draw();
    return h('div', {}, cv, h('div', { class: 'zt-hint' }, 'drag on the plot to preview the parameter (live value, not saved)'));
  }

  private renameState(from: string, to: string) {
    to = to.trim();
    if (!to || to === from || this.L().states.some((s) => s.name === to)) return;
    this.mutate((g) => {
      const l = g.layers[this.layer];
      for (const s of l.states) if (s.name === from) s.name = to;
      for (const t of l.transitions) { if (t.from === from) t.from = to; if (t.to === from) t.to = to; }
      if (l.entry === from) l.entry = to;
    });
    this.sel = { kind: 'state', name: to };
    this.render();
  }

  private trUI(t: Transition, i: number) {
    const L = this.layer;
    const up = (fn: (x: Transition) => void, rer = true) => this.mutate((g) => fn(g.layers[L].transitions[i]), rer);
    const live = (fn: (x: Transition) => void) => this.liveSet((g) => fn(g.layers[L].transitions[i]));
    const params = this.graph().params;
    const kids: (Node | null)[] = [
      h('div', { class: 'zt-note' }, 'Fires when every condition holds (and the exit time has passed, when set).'),
      ...t.conditions.map((c, k) => {
        const ptype = params.find((p) => p.name === c.param)?.type ?? 'float';
        const ops: CondOp[] = ptype === 'trigger' ? ['trigger'] : ptype === 'bool' ? ['true', 'false'] : ['gt', 'lt', 'eq', 'neq'];
        return h('div', { class: 'zt-ctl', style: 'margin:2px 0' },
          select(params.map((p) => p.name).concat(params.some((p) => p.name === c.param) ? [] : [c.param]), () => c.param, (v) => up((x) => {
            x.conditions[k].param = v;
            const ty = params.find((p) => p.name === v)?.type;
            x.conditions[k].op = ty === 'trigger' ? 'trigger' : ty === 'bool' ? 'true' : 'gt';
          })),
          select(ops.includes(c.op) ? ops : [c.op, ...ops], () => c.op, (v) => up((x) => (x.conditions[k].op = v)), { labels: OP_LABEL }),
          ptype === 'float' || ptype === 'int' ? num(() => c.value ?? 0, (v) => live((x) => (x.conditions[k].value = v)), { step: ptype === 'int' ? 1 : 0.05, ...this.hooks }) : null,
          btn('×', () => up((x) => x.conditions.splice(k, 1)), 'danger'));
      }),
      params.length ? btn('+ condition', () => up((x) => x.conditions.push({ param: params[0].name, op: params[0].type === 'trigger' ? 'trigger' : params[0].type === 'bool' ? 'true' : 'gt', value: 0 }))) : h('div', { class: 'zt-dim' }, 'Add a parameter first.'),
      row('exit time', check(() => t.exitTime !== undefined, (v) => up((x) => (x.exitTime = v ? 1 : undefined))),
        t.exitTime !== undefined ? num(() => t.exitTime ?? 1, (v) => live((x) => (x.exitTime = Math.max(0, v))), { min: 0, step: 0.05, ...this.hooks }) : null),
      row('blend s', num(() => t.duration, (v) => live((x) => (x.duration = Math.max(0, v))), { min: 0, step: 0.02, ...this.hooks })),
      row('start at', num(() => t.offset ?? 0, (v) => live((x) => (x.offset = Math.min(1, Math.max(0, v)))), { min: 0, max: 1, step: 0.05, ...this.hooks })),
      row('interruptible', check(() => !!t.interruptible, (v) => up((x) => (x.interruptible = v), false))),
      h('div', { style: 'margin-top:8px' }, btn('Delete transition', () => { this.sel = { kind: 'tr', index: i }; this.deleteSelected(); }, 'danger')),
    ];
    return h('div', {}, ...kids);
  }

  // ---------------- live view ----------------
  private live() {
    const tick = () => {
      this.raf = requestAnimationFrame(tick);
      const p = this.player();
      // the model loads after the graph is added: once its player exists, redraw so the live controls appear
      if (!!p !== (this as any).hadPlayer) { (this as any).hadPlayer = !!p; if (p && this.entity && this.graph() && this.side.isConnected) this.drawSide(); }
      if (!p || !this.entity) return;
      const rt = p.runtime;
      const cur = (rt.layers[this.layer] as any)?.cur?.state?.name;
      const nxt = (rt.layers[this.layer] as any)?.next?.state?.name;
      for (const [name, n] of this.nodes) {
        const on = name === cur || name === nxt;
        n.classList.toggle('live', on);
        const bar = n.querySelector('.bar i') as HTMLElement | null;
        if (bar) {
          const pl = name === cur ? (rt.layers[this.layer] as any).cur : name === nxt ? (rt.layers[this.layer] as any).next : null;
          bar.style.width = pl ? ((pl.state.loop === false ? Math.min(1, pl.norm) : pl.norm % 1) * 100).toFixed(1) + '%' : '0';
        }
      }
      if (rt.inTransition(this.layer) || (this as any).wasTr) this.drawEdges();
      (this as any).wasTr = rt.inTransition(this.layer);
      this.side.querySelectorAll<HTMLElement>('.zt-live').forEach((x) => (x as any).refresh?.());
      this.side.querySelectorAll<HTMLCanvasElement>('canvas.zt-plot').forEach((c) => (c as any).zDraw?.());
    };
    tick();
  }

  // ---------------- creation ----------------
  private newCharacter() {
    let e = 0 as Z.Entity;
    this.ed.change(() => {
      const w = this.ed.world;
      e = w.create('Character');
      const p = this.ed.orbit.target;
      w.add(e, Z.Transform, { position: [p.x, 0, p.z] });
      w.add(e, Z.MeshRenderer, { shape: 'model', model: '../samples-assets/robot.glb' });
      w.add(e, Z.AnimGraphComponent, { graph: Z.locomotionGraph(['idle', 'walk', 'run', 'jump', 'fall']) });
    });
    this.ed.select(e);
  }

  private addGraph(e: Z.Entity) {
    const clips = this.ed.app.sync.model(e)?.animations.map((a) => a.name) ?? [];
    this.ed.change(() => this.ed.world.add(e, Z.AnimGraphComponent, { graph: Z.locomotionGraph(clips) }));
    this.render();
  }
}

function motionLabel(s: AnimState) {
  const m = s.motion;
  if (m.type === 'clip') return m.clip || '(no clip)';
  if (m.type === 'blend1d') return `1D by ${m.param}: ${m.points.length} clips`;
  return `2D by ${m.x}, ${m.y}: ${m.points.length} clips`;
}
