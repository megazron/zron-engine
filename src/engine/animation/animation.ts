import * as THREE from 'three';
import type { Entity, System, World } from '../ecs/world';
import { Animator } from '../components';
import type { RenderSync } from '../render/sync';

/** A 1D blend tree: clips placed along a parameter (e.g. speed 0 = idle, 2 = walk, 5 = run). */
export interface BlendTree1D {
  param: string;
  points: { clip: string; at: number; timeScale?: number }[];
}

/**
 * Weights for each point of a 1D blend tree at value `v`. Only the two neighbours of `v` get weight,
 * and the weights always add up to 1. Points must be sorted by `at`.
 */
export function blendWeights1D(points: { at: number }[], v: number): number[] {
  const w = points.map(() => 0);
  if (!points.length) return w;
  if (v <= points[0].at) { w[0] = 1; return w; }
  const last = points.length - 1;
  if (v >= points[last].at) { w[last] = 1; return w; }
  for (let i = 0; i < last; i++) {
    const a = points[i].at, b = points[i + 1].at;
    if (v >= a && v <= b) {
      const t = b === a ? 0 : (v - a) / (b - a);
      w[i] = 1 - t;
      w[i + 1] = t;
      return w;
    }
  }
  return w;
}

/** Per-entity animation state: a mixer, its actions by clip name, and blend parameters. */
export class AnimatorState {
  readonly mixer: THREE.AnimationMixer;
  readonly actions = new Map<string, THREE.AnimationAction>();
  readonly params = new Map<string, number>();
  current = '';

  constructor(readonly root: THREE.Object3D, readonly clips: THREE.AnimationClip[]) {
    this.mixer = new THREE.AnimationMixer(root);
    for (const c of clips) this.actions.set(c.name, this.mixer.clipAction(c));
  }

  /** Cross-fades to a clip over `fade` seconds. */
  play(name: string, fade = 0.25, loop = true) {
    const next = this.actions.get(name);
    if (!next || name === this.current) return;
    next.reset();
    next.setLoop(loop ? THREE.LoopRepeat : THREE.LoopOnce, Infinity);
    next.clampWhenFinished = !loop;
    next.setEffectiveWeight(1);
    next.play();
    const prev = this.actions.get(this.current);
    if (prev) prev.crossFadeTo(next, fade, false);
    this.current = name;
  }

  set(param: string, v: number) {
    this.params.set(param, v);
  }

  /** Applies a blend tree: every clip in it plays, phase-matched, with weights from the parameter. */
  applyBlend(tree: BlendTree1D) {
    const v = this.params.get(tree.param) ?? 0;
    const weights = blendWeights1D(tree.points, v);
    tree.points.forEach((p, i) => {
      const a = this.actions.get(p.clip);
      if (!a) return;
      if (!a.isRunning()) a.play();
      a.enabled = true;
      a.setEffectiveWeight(weights[i]);
      a.setEffectiveTimeScale(p.timeScale ?? 1);
    });
    // keep cycles in step so feet do not slide between walk and run: sync normalised time to the heaviest clip
    let lead = -1, best = -1;
    weights.forEach((w, i) => { if (w > best) { best = w; lead = i; } });
    const la = this.actions.get(tree.points[lead]?.clip ?? '');
    if (la) {
      const phase = la.time / la.getClip().duration;
      tree.points.forEach((p, i) => {
        const a = this.actions.get(p.clip);
        if (a && i !== lead) a.time = phase * a.getClip().duration;
      });
    }
    this.current = '';
  }

  update(dt: number) {
    this.mixer.update(dt);
  }
}

/** Runs Animator components once their model has loaded. */
export class AnimationSystem implements System {
  name = 'animation';
  phase = 'late' as const;
  order = 110;
  readonly states = new Map<Entity, AnimatorState>();

  constructor(private sync: RenderSync) {}

  init(world: World) {
    const prev = this.sync.onModel;
    this.sync.onModel = (e, model) => {
      prev?.(e, model);
      if (world.has(e, Animator) && model.animations.length) this.states.set(e, new AnimatorState(model.root, model.animations));
    };
    world.on('entity:destroyed', (e: Entity) => this.states.delete(e));
  }

  /** Adds an animator for an object built in code (no glTF needed). */
  attach(e: Entity, root: THREE.Object3D, clips: THREE.AnimationClip[]) {
    const s = new AnimatorState(root, clips);
    this.states.set(e, s);
    return s;
  }

  state(e: Entity) {
    return this.states.get(e);
  }

  run(world: World, dt: number) {
    for (const [e, s] of this.states) {
      const a = world.get(e, Animator);
      const speed = a?.speed ?? 1;
      if (a?.blend) s.applyBlend(a.blend as BlendTree1D);
      else if (a?.clip) s.play(a.clip);
      s.update(dt * speed);
    }
  }
}

// ---------------- IK ----------------

const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3(), _t = new THREE.Vector3();
const _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion();

/**
 * Analytic two-bone IK (hip-knee-ankle, shoulder-elbow-wrist). Rotates `upper` and `lower` so the tip of
 * `end` reaches `target`, bending towards `pole`. Works on any three.js bones or objects. Returns the
 * remaining distance from tip to target (0 when reachable).
 */
export function solveTwoBoneIK(
  upper: THREE.Object3D,
  lower: THREE.Object3D,
  end: THREE.Object3D,
  target: THREE.Vector3,
  pole?: THREE.Vector3,
): number {
  upper.updateWorldMatrix(true, true);
  const a = upper.getWorldPosition(_a);
  const b = lower.getWorldPosition(_b);
  const c = end.getWorldPosition(_c);
  const l1 = a.distanceTo(b), l2 = b.distanceTo(c);
  const t = _t.copy(target);
  const at = t.clone().sub(a);
  const dist = Math.min(at.length(), l1 + l2 - 1e-4);
  // 1) bend the knee so the chain is the right length (law of cosines)
  const cur = c.clone().sub(a).length();
  const angNow = triangleAngle(l1, l2, cur);
  const angWant = triangleAngle(l1, l2, dist);
  const ab = b.clone().sub(a), cb = c.clone().sub(b);
  let axis = new THREE.Vector3().crossVectors(ab, cb);
  if (axis.lengthSq() < 1e-10) {
    // straight chain: bend towards the pole, or any perpendicular
    const p = pole ? pole.clone().sub(a) : new THREE.Vector3(0, 0, 1);
    axis = new THREE.Vector3().crossVectors(ab, p);
    if (axis.lengthSq() < 1e-10) axis.set(1, 0, 0);
  }
  axis.normalize();
  rotateWorld(lower, axis, angNow - angWant);
  // 2) swing the whole chain so the tip points at the target
  upper.updateWorldMatrix(true, true);
  const c2 = end.getWorldPosition(new THREE.Vector3()).sub(a).normalize();
  const want = at.clone().normalize();
  _q.setFromUnitVectors(c2, want);
  rotateWorldQ(upper, _q);
  // 3) twist around the a->target axis so the knee points at the pole
  if (pole) {
    upper.updateWorldMatrix(true, true);
    const bNow = lower.getWorldPosition(new THREE.Vector3()).sub(a);
    const p = pole.clone().sub(a);
    const ax = want;
    const bp = bNow.sub(ax.clone().multiplyScalar(bNow.dot(ax)));
    const pp = p.sub(ax.clone().multiplyScalar(p.dot(ax)));
    if (bp.lengthSq() > 1e-8 && pp.lengthSq() > 1e-8) {
      const ang = Math.atan2(ax.dot(new THREE.Vector3().crossVectors(bp, pp)), bp.dot(pp));
      _q2.setFromAxisAngle(ax, ang);
      rotateWorldQ(upper, _q2);
    }
  }
  upper.updateWorldMatrix(true, true);
  return end.getWorldPosition(new THREE.Vector3()).distanceTo(target);
}

function triangleAngle(l1: number, l2: number, d: number) {
  // interior angle at the middle joint
  const x = (l1 * l1 + l2 * l2 - d * d) / (2 * l1 * l2);
  return Math.acos(THREE.MathUtils.clamp(x, -1, 1));
}

function rotateWorld(o: THREE.Object3D, worldAxis: THREE.Vector3, ang: number) {
  rotateWorldQ(o, new THREE.Quaternion().setFromAxisAngle(worldAxis, ang));
}

/** Applies a world-space rotation to an object's local rotation. */
function rotateWorldQ(o: THREE.Object3D, qWorld: THREE.Quaternion) {
  const parentQ = new THREE.Quaternion();
  o.parent?.getWorldQuaternion(parentQ);
  const objQ = o.getWorldQuaternion(new THREE.Quaternion());
  const newWorld = qWorld.clone().multiply(objQ);
  o.quaternion.copy(parentQ.invert().multiply(newWorld));
}

// ---------------- retargeting ----------------

/**
 * Renames the tracks of a clip from one skeleton's bone names to another's, so clips authored for one
 * rig play on another with the same bone layout but different names (e.g. "mixamorig:LeftArm" -> "upperArm.L").
 * Tracks for bones that are not in the map are dropped. Position tracks are kept only for `rootBone`
 * and scaled by `heightRatio`, so a taller or shorter rig does not float or sink.
 * This is a name-and-scale retarget, not a full rest-pose solve: rigs need matching rest orientations.
 */
export function retargetClip(
  clip: THREE.AnimationClip,
  boneMap: Record<string, string>,
  opts: { rootBone?: string; heightRatio?: number } = {},
): THREE.AnimationClip {
  const tracks: THREE.KeyframeTrack[] = [];
  for (const tr of clip.tracks) {
    const dot = tr.name.lastIndexOf('.');
    const bone = tr.name.slice(0, dot), prop = tr.name.slice(dot + 1);
    const to = boneMap[bone];
    if (!to) continue;
    if (prop === 'position') {
      if (opts.rootBone !== bone) continue;
      const t = tr.clone();
      const r = opts.heightRatio ?? 1;
      for (let i = 0; i < t.values.length; i++) t.values[i] *= r;
      t.name = `${to}.position`;
      tracks.push(t);
      continue;
    }
    const t = tr.clone();
    t.name = `${to}.${prop}`;
    tracks.push(t);
  }
  return new THREE.AnimationClip(clip.name, clip.duration, tracks);
}

/** Builds a bone map by matching names after removing prefixes, separators and side spellings. */
export function autoBoneMap(from: string[], to: string[]): Record<string, string> {
  const norm = (raw: string) => {
    let s = raw.replace(/^.*[:|]/, '');
    let side = '';
    const sides: [RegExp, string][] = [
      [/left/i, 'l'], [/right/i, 'r'],
      [/([._\s-])l$/i, 'l'], [/([._\s-])r$/i, 'r'],
      [/^l([._\s-])/i, 'l'], [/^r([._\s-])/i, 'r'],
    ];
    for (const [re, tag] of sides) {
      if (re.test(s)) { side = tag; s = s.replace(re, ''); break; }
    }
    return s.toLowerCase().replace(/[^a-z0-9]/g, '') + (side ? '_' + side : '');
  };
  const idx = new Map(to.map((n) => [norm(n), n]));
  const out: Record<string, string> = {};
  for (const f of from) {
    const m = idx.get(norm(f));
    if (m) out[f] = m;
  }
  return out;
}
