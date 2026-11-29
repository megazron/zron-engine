import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import { defineComponent } from '../ecs/component';
import type { Entity, System, World } from '../ecs/world';
import { Transform } from '../components';
import type { RenderSync } from '../render/sync';
import type { Renderer } from '../render/renderer';
import type { Physics } from '../physics/physics';
import { resolveEffect, type EffectDef } from './effect';
import { effectPreset, PRESET_NAMES } from './presets';
import { ParticleSim, type Raycaster } from './sim';
import { ParticleRenderer, SceneDepth, particleMaterial } from './render';

/**
 * A particle emitter. Pick a preset, then override any part of it in `effect` (the Particles panel
 * writes there). An empty `effect` uses the preset as it is.
 */
export const ParticleEmitter = defineComponent(
  'ParticleEmitter',
  {
    preset: { kind: 'enum', default: 'fire', options: [...PRESET_NAMES, 'custom'] },
    effect: { kind: 'json', default: null, label: 'effect (JSON overrides)' },
    playing: { kind: 'boolean', default: true },
    /** Simulation speed multiplier. */
    speed: { kind: 'number', default: 1, min: 0, max: 10, step: 0.05 },
    /** Run in the editor while not playing (preview). */
    preview: { kind: 'boolean', default: true, label: 'preview in editor' },
    /** Remove the entity when a non-looping effect finishes (one-shot explosions). */
    autoDestroy: { kind: 'boolean', default: false },
  },
  { category: 'Effects' },
);

/** The effect an emitter component describes: its preset with the `effect` overrides on top. */
export function emitterEffect(c: { preset: string; effect: unknown }): EffectDef {
  const base = c.preset === 'custom' ? {} : effectPreset(c.preset);
  const o = (c.effect ?? {}) as Partial<EffectDef>;
  return resolveEffect(deepMerge(base, o));
}

function deepMerge(a: any, b: any): any {
  if (b === undefined) return a;
  if (!a || typeof a !== 'object' || Array.isArray(a) || !b || typeof b !== 'object' || Array.isArray(b)) return b;
  const out: any = { ...a };
  for (const k of Object.keys(b)) out[k] = deepMerge(a[k], b[k]);
  return out;
}

interface Node {
  sim: ParticleSim;
  rend: ParticleRenderer | null;
  subs: { on: string; count: number; inherit: number; chance: number; node: Node }[];
}

interface Live {
  preset: string;
  /** The component's effect object when built (editors assign a new object on every edit). */
  ref: unknown;
  root: Node;
}

const MAX_DEPTH = 3;
const RAY_BUDGET = 1500;

/**
 * Runs every ParticleEmitter: simulates on the CPU (typed arrays), draws each emitter as one instanced
 * draw call, runs sub-emitters, raycasts the physics world for 'world' collisions (within a per-frame
 * budget), and draws scene depth once per frame when a visible emitter uses soft particles.
 * It runs in the late phase, so the editor shows emitters live while not playing.
 */
export class ParticleSystem implements System {
  name = 'particles';
  phase = 'late' as const;
  order = 120;
  readonly live = new Map<Entity, Live>();
  private depth: SceneDepth | null = null;
  private world!: World;
  private rays = 0;
  /** True while the editor is not in play mode (emitters with preview off stay still). */
  editing = false;
  private ray = new RAPIER.Ray({ x: 0, y: 0, z: 0 }, { x: 0, y: 1, z: 0 });

  constructor(private sync?: RenderSync, private renderer?: Renderer) {}

  init(world: World) {
    this.world = world;
    world.on('entity:destroyed', (e: Entity) => this.drop(e));
    world.on('component:removed', ({ entity, type }: any) => { if (type === ParticleEmitter) this.drop(entity); });
  }

  private drop(e: Entity) {
    const l = this.live.get(e);
    if (!l) return;
    const free = (n: Node) => { n.rend?.dispose(); n.subs.forEach((s) => free(s.node)); };
    free(l.root);
    this.live.delete(e);
  }

  private build(def: EffectDef, depth: number): Node {
    const sim = new ParticleSim(def);
    sim.raycast = this.raycaster;
    const rend = typeof document !== 'undefined' && this.renderer ? new ParticleRenderer(sim) : null;
    const subs: Node['subs'] = [];
    if (depth < MAX_DEPTH)
      for (const s of def.subEmitters ?? []) {
        const sd = resolveEffect(typeof s.effect === 'string' ? effectPreset(s.effect) : s.effect);
        // children are driven by their parent's events only
        sd.rate = 0; sd.bursts = []; sd.loop = false; sd.prewarm = false; sd.space = 'world';
        const node = this.build(sd, depth + 1);
        node.sim.stop();
        subs.push({ on: s.on, count: s.count, inherit: s.inherit ?? 0, chance: s.chance ?? 1, node });
      }
    if (!subs.length) sim.collectEvents = false;
    return { sim, rend, subs };
  }

  private raycaster: Raycaster = (ox, oy, oz, dx, dy, dz, dist) => {
    const phys = this.world?.services.get('physics') as Physics | undefined;
    if (!phys || this.rays++ > RAY_BUDGET) return null;
    const r = this.ray;
    r.origin.x = ox; r.origin.y = oy; r.origin.z = oz;
    r.dir.x = dx; r.dir.y = dy; r.dir.z = dz;
    const pw = (phys as any).world as RAPIER.World;
    const hit = pw.castRayAndGetNormal(r, dist, true, undefined, undefined, undefined, undefined, (c: RAPIER.Collider) => !c.isSensor());
    return hit ? { t: hit.timeOfImpact, nx: hit.normal.x, ny: hit.normal.y, nz: hit.normal.z } : null;
  };

  /** The simulation behind an emitter (for tools, tests and scripts). */
  sim(e: Entity): ParticleSim | undefined {
    return this.live.get(e)?.root.sim;
  }

  /** Live particle count over every emitter and sub-emitter. */
  stats() {
    let particles = 0, emitters = 0;
    const walk = (n: Node) => { particles += n.sim.count; emitters++; n.subs.forEach((s) => walk(s.node)); };
    for (const l of this.live.values()) walk(l.root);
    return { particles, emitters };
  }

  run(world: World, dt: number) {
    this.rays = 0;
    const scene = this.renderer?.scene;
    const cam = this.renderer?.camera;
    let soft = false;
    for (const e of world.query([ParticleEmitter, Transform])) {
      const c = world.get(e, ParticleEmitter)!;
      let l = this.live.get(e);
      let fresh = false;
      if (!l || l.preset !== c.preset || l.ref !== c.effect) {
        this.drop(e);
        l = { preset: c.preset, ref: c.effect, root: this.build(emitterEffect(c), 0) };
        this.live.set(e, l);
        fresh = true;
      }
      const root = l.root, sim = root.sim;
      if (c.playing && !sim.playing && sim.def.loop) sim.play();
      if (!c.playing && sim.playing) sim.stop();
      const obj = this.sync?.object(e);
      if (obj) {
        obj.updateWorldMatrix(true, false);
        sim.matrix.set(obj.matrixWorld.elements);
      } else {
        const t = world.get(e, Transform)!;
        sim.matrix[12] = t.position[0]; sim.matrix[13] = t.position[1]; sim.matrix[14] = t.position[2];
      }
      if (fresh && sim.def.prewarm && c.playing) sim.prewarm();
      const run = !this.editing || c.preview;
      const step = run ? dt * c.speed : 0;
      this.stepNode(root, step);
      if (root.rend && scene && cam) {
        const parent = sim.def.space === 'local' && obj ? obj : scene;
        if (root.rend.group.parent !== parent) parent.add(root.rend.group);
        this.placeSubs(root, scene);
        this.updateNode(root, cam);
        root.rend.group.visible = world.isEnabled(e);
        if ((sim.def.render.soft ?? 0) > 0 && root.rend.group.visible) soft = true;
      }
      if (c.autoDestroy && sim.done && this.subsIdle(root) && !this.editing) world.destroy(e);
    }
    if (soft && scene && cam && (cam as THREE.PerspectiveCamera).isPerspectiveCamera && this.renderer) {
      this.depth ??= new SceneDepth();
      const groups: THREE.Object3D[] = [];
      for (const l of this.live.values()) this.collect(l.root, groups);
      this.depth.render(this.renderer.three, scene, cam, groups);
      for (const l of this.live.values()) this.setDepth(l.root, cam);
    }
  }

  private subsIdle(n: Node): boolean {
    return n.subs.every((s) => s.node.sim.count === 0 && this.subsIdle(s.node));
  }

  private stepNode(n: Node, dt: number) {
    n.sim.step(dt);
    if (n.subs.length && n.sim.events.length) {
      for (const ev of n.sim.events)
        for (const s of n.subs) {
          if (s.on !== ev.kind) continue;
          if (s.chance < 1 && Math.random() > s.chance) continue;
          s.node.sim.emit(s.count, [ev.x, ev.y, ev.z], [ev.vx, ev.vy, ev.vz], s.inherit);
        }
    }
    n.sim.events.length = 0;
    for (const s of n.subs) this.stepNode(s.node, dt);
  }

  private placeSubs(n: Node, scene: THREE.Scene) {
    for (const s of n.subs) {
      if (s.node.rend && s.node.rend.group.parent !== scene) scene.add(s.node.rend.group);
      this.placeSubs(s.node, scene);
    }
  }

  private updateNode(n: Node, cam: THREE.Camera) {
    n.rend?.update(cam);
    for (const s of n.subs) this.updateNode(s.node, cam);
  }

  private collect(n: Node, out: THREE.Object3D[]) {
    if (n.rend) out.push(n.rend.group);
    for (const s of n.subs) this.collect(s.node, out);
  }

  private setDepth(n: Node, cam: THREE.Camera) {
    if (n.rend && (n.sim.def.render.soft ?? 0) > 0) n.rend.setDepth(this.depth, cam);
    for (const s of n.subs) this.setDepth(s.node, cam);
  }

  dispose() {
    for (const e of [...this.live.keys()]) this.drop(e);
    this.depth?.dispose();
  }
}

// ---------------- runtime helpers ----------------

function system(world: World): ParticleSystem | undefined {
  return world.services.get('particles') as ParticleSystem | undefined;
}

/** Spawns a one-shot (or looping) effect at a point as its own entity; one-shots remove themselves when done. */
export function spawnEffect(world: World, effect: string | Partial<EffectDef>, position: [number, number, number], opts: { parent?: Entity; rotation?: [number, number, number]; name?: string } = {}): Entity {
  const e = world.create(opts.name ?? (typeof effect === 'string' ? effect : effect.name ?? 'Effect'), opts.parent ?? 0);
  world.add(e, Transform, { position, rotation: opts.rotation ?? [0, 0, 0] });
  const preset = typeof effect === 'string' ? effect : 'custom';
  const def = typeof effect === 'string' ? null : effect;
  const loop = emitterEffect({ preset, effect: def }).loop;
  world.add(e, ParticleEmitter, { preset, effect: def, autoDestroy: !loop });
  return e;
}

/** Fires `n` extra particles from an emitter now. */
export function burstEffect(world: World, e: Entity, n: number) {
  system(world)?.sim(e)?.emit(n);
}

/** Restarts an emitter from zero (bursts fire again). */
export function restartEffect(world: World, e: Entity) {
  system(world)?.sim(e)?.restart();
}

/**
 * Makes (and registers for shader prewarm) the materials an effect needs, so effects spawned later
 * in play (an explosion on a hit) do not compile shaders mid-game. Call before `app.prewarm()`.
 */
export function warmEffect(effect: string | Partial<EffectDef>) {
  const visit = (d: EffectDef, depth: number) => {
    const r = d.render;
    particleMaterial(r.look, r.blend, r.align ?? 'camera', (r.soft ?? 0) > 0, r.texture);
    if (depth < MAX_DEPTH) for (const s of d.subEmitters ?? []) visit(resolveEffect(typeof s.effect === 'string' ? effectPreset(s.effect) : s.effect), depth + 1);
  };
  visit(resolveEffect(typeof effect === 'string' ? effectPreset(effect) : effect), 0);
}
