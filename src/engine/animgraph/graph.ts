/**
 * Animation graphs: layered state machines whose states play clips or blend trees. This file is the
 * data model and a pure evaluator (no three.js), so the logic is unit tested on its own. `player.ts`
 * drives a three.js mixer from it.
 */

export type ParamType = 'bool' | 'float' | 'int' | 'trigger';

export interface AnimParam {
  name: string;
  type: ParamType;
  default?: number | boolean;
}

export interface BlendPoint1D { clip: string; at: number; speed?: number }
export interface BlendPoint2D { clip: string; x: number; y: number; speed?: number }

export type Motion =
  | { type: 'clip'; clip: string }
  | { type: 'blend1d'; param: string; points: BlendPoint1D[] }
  | { type: 'blend2d'; x: string; y: string; points: BlendPoint2D[] };

export interface ClipEvent {
  /** Normalised time in the state's cycle, 0..1. */
  time: number;
  name: string;
  data?: unknown;
}

export interface AnimState {
  name: string;
  motion: Motion;
  /** Playback speed; multiplied by the value of `speedParam` when set. */
  speed?: number;
  speedParam?: string;
  /** Loops by default. A non-looping state holds its last frame. */
  loop?: boolean;
  events?: ClipEvent[];
  /** Editor layout position (graph units). */
  pos?: [number, number];
}

export type CondOp = 'true' | 'false' | 'gt' | 'lt' | 'eq' | 'neq' | 'trigger';

export interface Condition {
  param: string;
  op: CondOp;
  value?: number;
}

export interface Transition {
  /** Source state, or '*' for any state. */
  from: string;
  to: string;
  /** All must hold. An empty list with an exit time means "when the clip reaches the exit time". */
  conditions: Condition[];
  /** Normalised time of the source state after which the transition may fire (e.g. 0.9, or 1 to wait for a non-looping clip to end). */
  exitTime?: number;
  /** Cross-fade length in seconds. */
  duration: number;
  /** Where the target starts, as normalised time. */
  offset?: number;
  /** Whether a newer transition may cut this one off while it blends. */
  interruptible?: boolean;
}

export interface AnimLayer {
  name: string;
  /** 0..1 */
  weight: number;
  /** 'override' replaces the layers below on its bones; 'additive' adds on top of them. */
  blend: 'override' | 'additive';
  /** Bones this layer affects (their children are included). Empty or missing = whole body. */
  mask?: string[];
  entry: string;
  states: AnimState[];
  transitions: Transition[];
}

export interface AnimGraph {
  format: 'zron-anim-graph';
  version: 1;
  params: AnimParam[];
  layers: AnimLayer[];
  /** Root motion: the bone whose horizontal travel moves the entity instead of the mesh. */
  rootMotion?: { bone: string; enabled: boolean };
  /** Two-bone IK chains a script can aim (see AnimGraphPlayer.setIKTarget). */
  ik?: { name: string; upper: string; lower: string; end: string; pole?: [number, number, number] }[];
}

export const emptyGraph = (): AnimGraph => ({ format: 'zron-anim-graph', version: 1, params: [], layers: [{ name: 'Base', weight: 1, blend: 'override', entry: '', states: [], transitions: [] }] });

// ---------------- blend weights ----------------

/** 1D blend: the two neighbours of v share the weight. Points need not be sorted. */
export function weights1D(points: { at: number }[], v: number): number[] {
  const w = points.map(() => 0);
  if (!points.length) return w;
  const idx = points.map((_, i) => i).sort((a, b) => points[a].at - points[b].at);
  if (v <= points[idx[0]].at) { w[idx[0]] = 1; return w; }
  const last = idx[idx.length - 1];
  if (v >= points[last].at) { w[last] = 1; return w; }
  for (let k = 0; k < idx.length - 1; k++) {
    const a = points[idx[k]].at, b = points[idx[k + 1]].at;
    if (v >= a && v <= b) {
      const t = b === a ? 0 : (v - a) / (b - a);
      w[idx[k]] = 1 - t;
      w[idx[k + 1]] = t;
      break;
    }
  }
  return w;
}

/**
 * 2D blend by gradient-band interpolation over freely placed points: each point's influence falls off
 * along the direction to every other point, then weights are normalised. Exact at the points, smooth
 * in between, no triangulation needed.
 */
export function weights2D(points: { x: number; y: number }[], x: number, y: number): number[] {
  const n = points.length;
  const w = new Array(n).fill(0);
  if (!n) return w;
  if (n === 1) { w[0] = 1; return w; }
  let sum = 0;
  for (let i = 0; i < n; i++) {
    const pi = points[i];
    let m = 1;
    for (let j = 0; j < n; j++) {
      if (i === j) continue;
      const pj = points[j];
      const ex = pj.x - pi.x, ey = pj.y - pi.y;
      const l2 = ex * ex + ey * ey;
      if (l2 < 1e-12) continue;
      const h = 1 - ((x - pi.x) * ex + (y - pi.y) * ey) / l2;
      m = Math.min(m, Math.max(0, h));
      if (m === 0) break;
    }
    w[i] = m;
    sum += m;
  }
  if (sum <= 0) {
    // outside every band (cannot normally happen): fall back to the nearest point
    let best = 0, bd = Infinity;
    points.forEach((p, i) => { const d = (p.x - x) ** 2 + (p.y - y) ** 2; if (d < bd) { bd = d; best = i; } });
    w[best] = 1;
    return w;
  }
  for (let i = 0; i < n; i++) w[i] /= sum;
  return w;
}

// ---------------- runtime ----------------

/** One clip's contribution this frame. */
export interface ClipWeight {
  clip: string;
  weight: number;
  /** Seconds into the clip. */
  time: number;
  /** Seconds the clip advanced this frame (for root motion), with wraps counted. */
  delta: number;
}

export interface LayerPose {
  layer: number;
  clips: ClipWeight[];
}

export interface FiredEvent {
  layer: string;
  state: string;
  name: string;
  data?: unknown;
}

interface Playing {
  state: AnimState;
  /** Normalised time, not wrapped (1.5 = halfway through the second loop). */
  norm: number;
  /** norm before this frame's advance. */
  prev: number;
}

interface LayerRun {
  def: AnimLayer;
  weight: number;
  cur: Playing | null;
  next: Playing | null;
  /** The transition blending now. */
  tr: Transition | null;
  elapsed: number;
}

/**
 * Steps an AnimGraph: parameters, transitions (conditions, exit times, triggers, cross-fades,
 * interruption), state times, blend trees, and clip events. Give it the clip lengths and call
 * `update(dt)` each frame; read `pose()` for the weighted clips and `events` for what fired.
 */
export class AnimGraphRuntime {
  readonly params = new Map<string, number>();
  readonly types = new Map<string, ParamType>();
  readonly layers: LayerRun[];
  readonly events: FiredEvent[] = [];
  /** Called when a layer enters a state (after a transition finishes, or at the start). */
  onEnter: ((layer: string, state: string) => void) | null = null;

  constructor(readonly graph: AnimGraph, readonly lengths: (clip: string) => number) {
    for (const p of graph.params) {
      this.types.set(p.name, p.type);
      this.params.set(p.name, Number(p.default ?? 0));
    }
    this.layers = graph.layers.map((def) => {
      const entry = def.states.find((s) => s.name === def.entry) ?? def.states[0];
      return { def, weight: def.weight, cur: entry ? { state: entry, norm: 0, prev: 0 } : null, next: null, tr: null, elapsed: 0 };
    });
  }

  // ---- parameters ----
  set(name: string, v: number | boolean) {
    const t = this.types.get(name);
    let n = typeof v === 'boolean' ? (v ? 1 : 0) : v;
    if (t === 'int') n = Math.round(n);
    if (t === 'bool' || t === 'trigger') n = n ? 1 : 0;
    this.params.set(name, n);
  }
  get(name: string) {
    return this.params.get(name) ?? 0;
  }
  /** Sets a trigger: it stays set until a transition uses it. */
  trigger(name: string) {
    this.params.set(name, 1);
  }
  resetTrigger(name: string) {
    this.params.set(name, 0);
  }

  /** The state a layer is in (the target while a transition blends). */
  stateOf(layer = 0): string {
    const l = this.layers[layer];
    return (l?.next ?? l?.cur)?.state.name ?? '';
  }
  /** Normalised time of the current state in a layer. */
  timeOf(layer = 0): number {
    const l = this.layers[layer];
    return l?.cur?.norm ?? 0;
  }
  inTransition(layer = 0) {
    return !!this.layers[layer]?.tr;
  }
  /** Progress 0..1 of the blending transition, or -1. */
  transitionProgress(layer = 0) {
    const l = this.layers[layer];
    return l?.tr ? Math.min(1, l.elapsed / Math.max(1e-6, l.tr.duration)) : -1;
  }
  setLayerWeight(layer: number, w: number) {
    if (this.layers[layer]) this.layers[layer].weight = Math.max(0, Math.min(1, w));
  }

  /** Jumps a layer straight into a state (no blend). */
  jump(state: string, layer = 0, norm = 0) {
    const l = this.layers[layer];
    const s = l?.def.states.find((x) => x.name === state);
    if (!l || !s) return;
    l.cur = { state: s, norm, prev: norm };
    l.next = null; l.tr = null; l.elapsed = 0;
    this.onEnter?.(l.def.name, s.name);
  }

  /** Cross-fades a layer into a state now, ignoring transitions. */
  crossFade(state: string, duration = 0.2, layer = 0) {
    const l = this.layers[layer];
    const s = l?.def.states.find((x) => x.name === state);
    if (!l || !s || !l.cur) return;
    l.tr = { from: l.cur.state.name, to: state, conditions: [], duration };
    l.next = { state: s, norm: 0, prev: 0 };
    l.elapsed = 0;
  }

  private condOk(c: Condition) {
    const v = this.get(c.param), x = c.value ?? 0;
    switch (c.op) {
      case 'true': case 'trigger': return v !== 0;
      case 'false': return v === 0;
      case 'gt': return v > x;
      case 'lt': return v < x;
      case 'eq': return Math.abs(v - x) < 1e-6;
      case 'neq': return Math.abs(v - x) >= 1e-6;
    }
    return false;
  }

  private pick(l: LayerRun, from: Playing): Transition | null {
    for (const t of l.def.transitions) {
      if (t.from !== from.state.name && t.from !== '*') continue;
      // an any-state transition never re-enters the state it targets
      if (t.from === '*' && (t.to === from.state.name || l.next?.state.name === t.to)) continue;
      if (t.exitTime !== undefined) {
        // looping states: exit time < 1 means "the next time the cycle passes it"; >= 1 counts loops
        const loop = from.state.loop !== false;
        const ok = loop && t.exitTime < 1
          ? Math.floor(from.prev - t.exitTime) !== Math.floor(from.norm - t.exitTime) && from.norm >= t.exitTime
          : from.norm >= t.exitTime;
        if (!ok) continue;
      }
      if (!t.conditions.every((c) => this.condOk(c))) continue;
      if (t.exitTime === undefined && !t.conditions.length) continue;
      return t;
    }
    return null;
  }

  private start(l: LayerRun, t: Transition) {
    const s = l.def.states.find((x) => x.name === t.to);
    if (!s) return;
    for (const c of t.conditions) if (c.op === 'trigger' || this.types.get(c.param) === 'trigger') this.resetTrigger(c.param);
    if (l.next && l.tr) {
      // interrupted: the blend so far becomes the new source (snap to whichever side has more weight)
      if (l.elapsed / Math.max(1e-6, l.tr.duration) > 0.5) l.cur = l.next;
    }
    const off = t.offset ?? 0;
    if (t.duration <= 0) {
      l.cur = { state: s, norm: off, prev: off };
      l.next = null; l.tr = null;
      this.onEnter?.(l.def.name, s.name);
      return;
    }
    l.next = { state: s, norm: off, prev: off };
    l.tr = t;
    l.elapsed = 0;
  }

  /** Length in seconds of a state's motion at the current parameters (blend trees use the weighted mean). */
  stateLength(s: AnimState): number {
    const m = s.motion;
    if (m.type === 'clip') return Math.max(1e-3, this.lengths(m.clip));
    const w = this.motionWeights(s);
    let len = 0;
    m.points.forEach((p, i) => (len += w[i] * Math.max(1e-3, this.lengths(p.clip)) / Math.max(1e-3, Math.abs(p.speed ?? 1))));
    return Math.max(1e-3, len);
  }

  /** Blend weights of a state's clips (1 for a plain clip). */
  motionWeights(s: AnimState): number[] {
    const m = s.motion;
    if (m.type === 'clip') return [1];
    if (m.type === 'blend1d') return weights1D(m.points, this.get(m.param));
    return weights2D(m.points, this.get(m.x), this.get(m.y));
  }

  private speedOf(s: AnimState) {
    return (s.speed ?? 1) * (s.speedParam ? this.get(s.speedParam) : 1);
  }

  private advance(l: LayerRun, p: Playing, dt: number) {
    p.prev = p.norm;
    p.norm += (dt * this.speedOf(p.state)) / this.stateLength(p.state);
    if (p.state.loop === false) p.norm = Math.min(p.norm, 1);
    for (const ev of p.state.events ?? []) {
      // fire when the cycle passes the event's time (handles loops and several loops in one frame)
      const a = p.prev - ev.time, b = p.norm - ev.time;
      const crossed = Math.floor(b) - Math.floor(a);
      if (p.norm > p.prev && (crossed > 0 || (p.prev === 0 && ev.time === 0 && a === 0))) this.events.push({ layer: l.def.name, state: p.state.name, name: ev.name, data: ev.data });
    }
  }

  update(dt: number) {
    this.events.length = 0;
    for (const l of this.layers) {
      if (!l.cur) continue;
      // advance first, so exit times compare against this frame's time
      this.advance(l, l.cur, dt);
      if (l.next) this.advance(l, l.next, dt);
      if (l.tr) {
        l.elapsed += dt;
        if (l.elapsed >= l.tr.duration) {
          l.cur = l.next!;
          l.next = null;
          l.tr = null;
          this.onEnter?.(l.def.name, l.cur.state.name);
        }
      }
      if (!l.tr || l.tr.interruptible) {
        const src = l.tr ? l.next! : l.cur;
        const t = this.pick(l, src);
        if (t && !(l.tr && t.to === l.next?.state.name)) this.start(l, t);
      }
    }
  }

  private clipsOf(p: Playing, weight: number, dt: number, out: ClipWeight[]) {
    if (weight <= 0) return;
    const s = p.state, m = s.motion;
    const len = this.stateLength(s);
    const wrap = (n: number) => (s.loop === false ? Math.min(1, n) : n - Math.floor(n));
    const pushClip = (clip: string, w: number, rate: number) => {
      const cl = Math.max(1e-3, this.lengths(clip));
      // phase sync: every clip in a blend tree is at the same normalised time
      out.push({ clip, weight: w * weight, time: wrap(p.norm) * cl, delta: (p.norm - p.prev) * cl * rate });
    };
    if (m.type === 'clip') pushClip(m.clip, 1, 1);
    else {
      const w = this.motionWeights(s);
      m.points.forEach((pt, i) => { if (w[i] > 1e-4) pushClip(pt.clip, w[i], 1); });
    }
    void len; void dt;
  }

  /** Weighted clips per layer for this frame. Weights inside a layer add up to 1 (times the layer weight later). */
  pose(): LayerPose[] {
    return this.layers.map((l, i) => {
      const clips: ClipWeight[] = [];
      if (l.cur) {
        const k = l.tr ? Math.min(1, l.elapsed / Math.max(1e-6, l.tr.duration)) : 0;
        // smoothstep cross-fade reads better than linear
        const f = k * k * (3 - 2 * k);
        this.clipsOf(l.cur, 1 - f, 0, clips);
        if (l.next) this.clipsOf(l.next, f, 0, clips);
      }
      return { layer: i, clips };
    });
  }
}

/** Checks a graph for mistakes the editor should show: missing states, clips, params. */
export function validateGraph(g: AnimGraph, clips?: string[]): string[] {
  const out: string[] = [];
  const params = new Set(g.params.map((p) => p.name));
  g.layers.forEach((l) => {
    const names = new Set(l.states.map((s) => s.name));
    if (l.states.length && !names.has(l.entry)) out.push(`${l.name}: entry state "${l.entry}" does not exist`);
    for (const s of l.states) {
      const m = s.motion;
      const used = m.type === 'clip' ? [m.clip] : m.points.map((p) => p.clip);
      if (clips) for (const c of used) if (c && !clips.includes(c)) out.push(`${l.name}/${s.name}: clip "${c}" not found`);
      if (m.type === 'blend1d' && !params.has(m.param)) out.push(`${l.name}/${s.name}: parameter "${m.param}" not defined`);
      if (m.type === 'blend2d') for (const p of [m.x, m.y]) if (!params.has(p)) out.push(`${l.name}/${s.name}: parameter "${p}" not defined`);
      if (s.speedParam && !params.has(s.speedParam)) out.push(`${l.name}/${s.name}: speed parameter "${s.speedParam}" not defined`);
    }
    for (const t of l.transitions) {
      if (t.from !== '*' && !names.has(t.from)) out.push(`${l.name}: transition from missing state "${t.from}"`);
      if (!names.has(t.to)) out.push(`${l.name}: transition to missing state "${t.to}"`);
      for (const c of t.conditions) if (!params.has(c.param)) out.push(`${l.name}: ${t.from} -> ${t.to} uses undefined parameter "${c.param}"`);
      if (t.exitTime === undefined && !t.conditions.length) out.push(`${l.name}: ${t.from} -> ${t.to} has no condition and no exit time (it can never fire)`);
    }
  });
  return out;
}

/**
 * A ready locomotion graph from whatever clips a model has: idle/walk/run blended by `speed`,
 * jump on the `jump` trigger, fall while `grounded` is false. Clip names are matched loosely.
 */
export function locomotionGraph(clips: string[]): AnimGraph {
  const find = (...names: string[]) => clips.find((c) => names.some((n) => c.toLowerCase().includes(n))) ?? '';
  const idle = find('idle', 'stand') || clips[0] || '';
  const walk = find('walk');
  const run = find('run', 'sprint');
  const jump = find('jump');
  const fall = find('fall', 'air');
  const pts: BlendPoint1D[] = [{ clip: idle, at: 0 }];
  if (walk) pts.push({ clip: walk, at: 1.6 });
  if (run) pts.push({ clip: run, at: 4.5 });
  const states: AnimState[] = [{ name: 'Move', motion: pts.length > 1 ? { type: 'blend1d', param: 'speed', points: pts } : { type: 'clip', clip: idle }, pos: [0, 0] }];
  const transitions: Transition[] = [];
  if (jump) {
    states.push({ name: 'Jump', motion: { type: 'clip', clip: jump }, loop: false, pos: [240, -90] });
    transitions.push({ from: 'Move', to: 'Jump', conditions: [{ param: 'jump', op: 'trigger' }], duration: 0.1 });
  }
  if (fall) {
    states.push({ name: 'Fall', motion: { type: 'clip', clip: fall }, pos: [240, 90] });
    if (jump) transitions.push({ from: 'Jump', to: 'Fall', conditions: [], exitTime: 1, duration: 0.15 });
    transitions.push({ from: 'Move', to: 'Fall', conditions: [{ param: 'grounded', op: 'false' }], duration: 0.2 });
    transitions.push({ from: 'Fall', to: 'Move', conditions: [{ param: 'grounded', op: 'true' }], duration: 0.15 });
  } else if (jump) transitions.push({ from: 'Jump', to: 'Move', conditions: [], exitTime: 1, duration: 0.15 });
  return {
    format: 'zron-anim-graph', version: 1,
    params: [{ name: 'speed', type: 'float', default: 0 }, { name: 'grounded', type: 'bool', default: true }, { name: 'jump', type: 'trigger' }],
    layers: [{ name: 'Base', weight: 1, blend: 'override', entry: 'Move', states, transitions }],
  };
}
