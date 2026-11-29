import * as THREE from 'three';
import { solveTwoBoneIK } from '../animation/animation';
import { AnimGraphRuntime, type AnimGraph, type FiredEvent } from './graph';

const targetOf = (trackName: string) => {
  const i = trackName.lastIndexOf('.');
  return i < 0 ? trackName : trackName.slice(0, i);
};

/** Keeps only the tracks whose target bone passes `keep`. */
function subClip(clip: THREE.AnimationClip, keep: (bone: string) => boolean, name: string) {
  return new THREE.AnimationClip(name, clip.duration, clip.tracks.filter((t) => keep(targetOf(t.name))).map((t) => t.clone()));
}

interface RootInfo { start: THREE.Vector3; end: THREE.Vector3; times: Float32Array | number[]; values: Float32Array | number[]; length: number }

function sampleVec(times: ArrayLike<number>, values: ArrayLike<number>, t: number, out: THREE.Vector3) {
  const n = times.length;
  if (t <= times[0]) return out.set(values[0], values[1], values[2]);
  if (t >= times[n - 1]) return out.set(values[(n - 1) * 3], values[(n - 1) * 3 + 1], values[(n - 1) * 3 + 2]);
  let lo = 0, hi = n - 1;
  while (hi - lo > 1) { const m = (lo + hi) >> 1; if (times[m] <= t) lo = m; else hi = m; }
  const u = (t - times[lo]) / (times[hi] - times[lo] || 1);
  return out.set(
    values[lo * 3] + (values[hi * 3] - values[lo * 3]) * u,
    values[lo * 3 + 1] + (values[hi * 3 + 1] - values[lo * 3 + 1]) * u,
    values[lo * 3 + 2] + (values[hi * 3 + 2] - values[lo * 3 + 2]) * u,
  );
}

const _a = new THREE.Vector3(), _b = new THREE.Vector3();

/**
 * Drives a three.js AnimationMixer from an AnimGraph.
 *
 * Layers: an override layer with a bone mask replaces the layers below on those bones only. three's
 * mixer averages every action on a bone by weight, so the player splits each clip into "regions"
 * (groups of bones covered by the same override layers) and scales lower layers by (1 - upper weight)
 * per region. Additive layers use three's additive blend mode on clips made relative to their first frame.
 * Times are set by the graph each frame (actions do not advance on their own), so blend trees stay
 * phase-locked and events fire exactly.
 */
export class AnimGraphPlayer {
  readonly runtime: AnimGraphRuntime;
  readonly mixer: THREE.AnimationMixer;
  /** layer -> region mask -> clip -> action */
  private actions: Map<string, THREE.AnimationAction>[] = [];
  private regions: number[] = [];
  private covers: ((region: number) => boolean)[] = [];
  private clipsByName = new Map<string, THREE.AnimationClip>();
  private root: RootInfo | null = null;
  private rootBoneName = '';
  /** Root travel this frame, in the model's local space (apply it to the entity for root motion). */
  readonly rootDelta = new THREE.Vector3();
  private ikTargets = new Map<string, { target: THREE.Vector3; weight: number; pole?: THREE.Vector3 }>();
  private bones = new Map<string, THREE.Object3D>();
  /** Called after the pose is applied and IK solved, before rendering: put custom procedural tweaks here. */
  onIK: ((p: AnimGraphPlayer) => void) | null = null;
  private listeners = new Set<(e: FiredEvent) => void>();

  constructor(readonly model: THREE.Object3D, clips: THREE.AnimationClip[], readonly graph: AnimGraph) {
    this.mixer = new THREE.AnimationMixer(model);
    model.traverse((o) => { if (o.name) this.bones.set(o.name, o); });
    for (const c of clips) this.clipsByName.set(c.name, c);
    this.runtime = new AnimGraphRuntime(graph, (n) => this.clipsByName.get(n)?.duration ?? 1);
    this.bind();
  }

  /** Bone names under a set of bones (the bones themselves included). */
  private expand(names: string[]): Set<string> {
    const out = new Set<string>();
    for (const n of names) this.bones.get(n)?.traverse((o) => { if (o.name) out.add(o.name); });
    return out;
  }

  private bind() {
    const g = this.graph;
    const layers = g.layers;
    // root motion: remember the root's horizontal travel per clip, then pin it in the clips
    const rm = g.rootMotion?.enabled ? g.rootMotion.bone : '';
    this.rootBoneName = rm;
    const prepared = new Map<string, THREE.AnimationClip>();
    const rootInfo = new Map<string, RootInfo>();
    for (const [name, c0] of this.clipsByName) {
      const c = c0.clone();
      if (rm) {
        const tr = c.tracks.find((t) => t.name === `${rm}.position`);
        if (tr) {
          const v = tr.values, n = tr.times.length;
          rootInfo.set(name, { start: new THREE.Vector3(v[0], v[1], v[2]), end: new THREE.Vector3(v[(n - 1) * 3], v[(n - 1) * 3 + 1], v[(n - 1) * 3 + 2]), times: Float32Array.from(tr.times), values: Float32Array.from(v), length: c.duration });
          for (let i = 0; i < n; i++) { v[i * 3] = v[0]; v[i * 3 + 2] = v[2]; }
        }
      }
      prepared.set(name, c);
    }
    this.rootInfos = rootInfo;
    // masks of override layers above the base, as bone sets
    const masks = layers.map((l) => (l.mask?.length ? this.expand(l.mask) : null));
    const all = new Set<string>();
    for (const c of prepared.values()) for (const t of c.tracks) all.add(targetOf(t.name));
    const regionOf = (bone: string) => {
      let r = 0;
      layers.forEach((l, i) => { if (i > 0 && l.blend === 'override' && (!masks[i] || masks[i]!.has(bone))) r |= 1 << i; });
      return r;
    };
    const regions = new Set<number>();
    for (const b of all) regions.add(regionOf(b));
    this.regions = [...regions];
    this.covers = layers.map((l, i) => (r: number) => i === 0 || l.blend === 'additive' || ((r >> i) & 1) === 1);
    layers.forEach((l, li) => {
      const m = new Map<string, THREE.AnimationAction>();
      const used = new Set<string>();
      for (const s of l.states) {
        const mo = s.motion;
        if (mo.type === 'clip') used.add(mo.clip);
        else mo.points.forEach((p) => used.add(p.clip));
      }
      for (const name of used) {
        const c = prepared.get(name);
        if (!c) continue;
        if (l.blend === 'additive') {
          const sc = subClip(c, (b) => !masks[li] || masks[li]!.has(b), `${name}#L${li}+`);
          THREE.AnimationUtils.makeClipAdditive(sc, 0);
          const a = this.mixer.clipAction(sc);
          a.blendMode = THREE.AdditiveAnimationBlendMode;
          this.prep(a);
          m.set(`a|${name}`, a);
          continue;
        }
        for (const r of this.regions) {
          if (!this.covers[li](r)) continue;
          const sc = subClip(c, (b) => regionOf(b) === r, `${name}#L${li}R${r}`);
          if (!sc.tracks.length) continue;
          const a = this.mixer.clipAction(sc);
          this.prep(a);
          m.set(`${r}|${name}`, a);
        }
      }
      this.actions.push(m);
    });
  }
  private rootInfos = new Map<string, RootInfo>();

  private prep(a: THREE.AnimationAction) {
    a.setLoop(THREE.LoopRepeat, Infinity);
    a.timeScale = 0; // the graph sets times
    a.setEffectiveWeight(0);
    a.play();
  }

  // ---- parameters (forwarded) ----
  set(name: string, v: number | boolean) { this.runtime.set(name, v); }
  get(name: string) { return this.runtime.get(name); }
  trigger(name: string) { this.runtime.trigger(name); }
  get state() { return this.runtime.stateOf(0); }

  /** Listens to clip events (and returns an unsubscribe). */
  on(fn: (e: FiredEvent) => void) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  /** Aims an IK chain from the graph's `ik` list at a world point (null clears it). */
  setIKTarget(name: string, target: THREE.Vector3 | null, weight = 1, pole?: THREE.Vector3) {
    if (!target) this.ikTargets.delete(name);
    else this.ikTargets.set(name, { target: target.clone(), weight, pole });
  }

  /** Names of the clips this player was given. */
  clipNames() {
    return [...this.clipsByName.keys()];
  }
  /** Names of every named object under the model (bones first in tree order). */
  boneNames() {
    return [...this.bones.keys()];
  }

  bone(name: string) {
    return this.bones.get(name);
  }

  /** Root displacement of a clip between two times (unwrapped: loops count their full travel). */
  private rootTravel(info: RootInfo, t0: number, t1: number, out: THREE.Vector3) {
    const L = info.length || 1;
    const f = (t: number, o: THREE.Vector3) => {
      const k = Math.floor(t / L);
      sampleVec(info.times, info.values, t - k * L, o);
      return o.addScaledVector(_b.copy(info.end).sub(info.start), k);
    };
    f(t1, out);
    return out.sub(f(t0, _a.clone()));
  }

  /** Advances the graph by dt and applies the pose. Returns events fired this frame. */
  update(dt: number): FiredEvent[] {
    const rt = this.runtime;
    rt.update(dt);
    const pose = rt.pose();
    const layers = this.graph.layers;
    const lw = rt.layers.map((l) => l.weight);
    for (const m of this.actions) for (const a of m.values()) a.setEffectiveWeight(0);
    this.rootDelta.set(0, 0, 0);
    const tmp = new THREE.Vector3();
    for (const lp of pose) {
      const li = lp.layer, l = layers[li], m = this.actions[li];
      if (!m) continue;
      for (const cw of lp.clips) {
        if (l.blend === 'additive') {
          const a = m.get(`a|${cw.clip}`);
          if (a) { a.time = cw.time; a.setEffectiveWeight(cw.weight * lw[li]); }
          continue;
        }
        for (const r of this.regions) {
          const a = m.get(`${r}|${cw.clip}`);
          if (!a) continue;
          // this layer's share on region r: its weight times what the override layers above leave over
          let f = li === 0 ? 1 : lw[li];
          for (let h = li + 1; h < layers.length; h++) if (layers[h].blend === 'override' && ((r >> h) & 1)) f *= 1 - lw[h];
          a.time = cw.time;
          a.setEffectiveWeight(cw.weight * f);
        }
        if (li === 0 && this.rootBoneName) {
          const info = this.rootInfos.get(cw.clip);
          if (info && cw.delta !== 0) {
            this.rootTravel(info, cw.time - cw.delta, cw.time, tmp);
            this.rootDelta.addScaledVector(tmp, cw.weight);
          }
        }
      }
    }
    this.mixer.update(0);
    this.solveIK();
    this.onIK?.(this);
    for (const e of rt.events) for (const fn of this.listeners) fn(e);
    return rt.events;
  }

  private solveIK() {
    if (!this.ikTargets.size) return;
    for (const c of this.graph.ik ?? []) {
      const t = this.ikTargets.get(c.name);
      const up = this.bones.get(c.upper), lo = this.bones.get(c.lower), end = this.bones.get(c.end);
      if (!t || !up || !lo || !end || t.weight <= 0) continue;
      const q0 = up.quaternion.clone(), q1 = lo.quaternion.clone();
      const pole = t.pole ?? (c.pole ? new THREE.Vector3(...c.pole) : undefined);
      solveTwoBoneIK(up, lo, end, t.target, pole);
      if (t.weight < 1) {
        up.quaternion.slerpQuaternions(q0, up.quaternion.clone(), t.weight);
        lo.quaternion.slerpQuaternions(q1, lo.quaternion.clone(), t.weight);
      }
    }
  }

  dispose() {
    this.mixer.stopAllAction();
    this.mixer.uncacheRoot(this.model);
  }
}

/**
 * Adds forward travel to a clip's root bone (in-place clips become root-motion clips): the root moves
 * `distance` metres along +Z over one cycle. Returns a new clip.
 */
export function withRootTravel(clip: THREE.AnimationClip, bone: string, distance: number, axis: 'x' | 'z' = 'z'): THREE.AnimationClip {
  const c = clip.clone();
  let tr = c.tracks.find((t) => t.name === `${bone}.position`);
  if (!tr) {
    tr = new THREE.VectorKeyframeTrack(`${bone}.position`, [0, c.duration], [0, 0, 0, 0, 0, 0]);
    c.tracks.push(tr);
  }
  const k = axis === 'z' ? 2 : 0;
  for (let i = 0; i < tr.times.length; i++) tr.values[i * 3 + k] += (tr.times[i] / c.duration) * distance;
  return c;
}

/** Bakes a pose function (degrees per bone, t = 0..1) into a looping clip, for small authored clips. */
export function poseClip(name: string, duration: number, fn: (t: number) => Record<string, [number, number, number]>, fps = 30): THREE.AnimationClip {
  const frames = Math.round(duration * fps) + 1;
  const times = Array.from({ length: frames }, (_, i) => (i / (frames - 1)) * duration);
  const poses = times.map((t) => fn(t / duration));
  const bones = new Set<string>();
  poses.forEach((p) => Object.keys(p).forEach((b) => bones.add(b)));
  const e = new THREE.Euler(), q = new THREE.Quaternion(), D = Math.PI / 180;
  const tracks = [...bones].map((b) => {
    const vals: number[] = [];
    for (const p of poses) {
      const r = p[b] ?? [0, 0, 0];
      q.setFromEuler(e.set(r[0] * D, r[1] * D, r[2] * D));
      vals.push(q.x, q.y, q.z, q.w);
    }
    return new THREE.QuaternionKeyframeTrack(`${b}.quaternion`, times, vals);
  });
  return new THREE.AnimationClip(name, duration, tracks);
}
