import * as THREE from 'three';
import { defineComponent } from '../ecs/component';
import type { Entity, System, World } from '../ecs/world';
import { Transform } from '../components';
import type { RenderSync } from '../render/sync';
import type { AnimationSystem } from '../animation/animation';
import { AnimGraphPlayer } from './player';
import type { AnimGraph } from './graph';

/**
 * Plays an animation graph (state machine + blend trees + layers) on the entity's model.
 * Use it instead of Animator. Scripts drive it with parameters: `animGraph(world, e)?.set('speed', 3)`.
 */
export const AnimGraphComponent = defineComponent(
  'AnimGraph',
  {
    graph: { kind: 'json', default: null, label: 'graph (edit in the Animator panel)' },
    speed: { kind: 'number', default: 1, min: 0, max: 5, step: 0.05 },
    /** Move the entity by the root bone's travel (needs graph.rootMotion). */
    applyRootMotion: { kind: 'boolean', default: true, label: 'apply root motion' },
    /** Initial parameter values, by name. */
    params: { kind: 'json', default: {} },
  },
  { category: 'Animation' },
);

const _d = new THREE.Vector3(), _q = new THREE.Quaternion(), _s = new THREE.Vector3(), _p = new THREE.Vector3();

/** Runs AnimGraph components. Phase late, after render sync, so models exist and script parameters are set. */
export class AnimGraphSystem implements System {
  name = 'animgraph';
  phase = 'late' as const;
  order = 112;
  readonly players = new Map<Entity, AnimGraphPlayer>();
  private sources = new Map<Entity, { root: THREE.Object3D; clips: THREE.AnimationClip[]; graph: unknown }>();
  /** Root motion moves entities only while the game runs (the editor sets this while editing). */
  editing = false;

  constructor(private sync?: RenderSync) {}

  init(world: World) {
    if (this.sync) {
      const prev = this.sync.onModel;
      this.sync.onModel = (e, model) => {
        prev?.(e, model);
        if (world.has(e, AnimGraphComponent) && model.animations.length) this.attach(world, e, model.root, model.animations);
      };
    }
    world.on('entity:destroyed', (e: Entity) => this.detach(e));
    world.on('component:removed', ({ entity, type }: any) => { if (type === AnimGraphComponent) this.detach(entity); });
  }

  /** Plays the entity's graph on an object built in code (the built-in robot, procedural rigs). */
  attach(world: World, e: Entity, root: THREE.Object3D, clips: THREE.AnimationClip[]) {
    this.detach(e);
    this.sources.set(e, { root, clips, graph: null });
    // an Animator on the same model would fight over the bones
    (world.services.get('animation') as AnimationSystem | undefined)?.states.delete(e);
    return this.rebuild(world, e);
  }

  private rebuild(world: World, e: Entity) {
    const src = this.sources.get(e);
    const c = world.get(e, AnimGraphComponent);
    if (!src || !c?.graph) return undefined;
    this.players.get(e)?.dispose();
    const p = new AnimGraphPlayer(src.root, src.clips, c.graph as AnimGraph);
    for (const [k, v] of Object.entries((c.params ?? {}) as Record<string, number | boolean>)) p.set(k, v);
    p.on((ev) => world.emit('anim:event', { entity: e, ...ev }));
    src.graph = c.graph;
    this.players.set(e, p);
    return p;
  }

  detach(e: Entity) {
    this.players.get(e)?.dispose();
    this.players.delete(e);
    this.sources.delete(e);
  }

  player(e: Entity) {
    return this.players.get(e);
  }

  run(world: World, dt: number) {
    // a graph added after the model loaded (the editor does this): attach now
    if (this.sync)
      for (const e of world.query([AnimGraphComponent])) {
        if (this.sources.has(e)) continue;
        const m = this.sync.model(e);
        if (m?.animations.length) this.attach(world, e, m.root, m.animations);
      }
    for (const [e, src] of this.sources) {
      const c = world.get(e, AnimGraphComponent);
      if (!c) continue;
      // the editor replaces the graph object on every edit: rebuild then (keeps parameter values)
      if (c.graph !== src.graph) {
        const old = this.players.get(e);
        const p = this.rebuild(world, e);
        if (old && p) for (const [k, v] of old.runtime.params) if (p.runtime.types.has(k)) p.runtime.params.set(k, v);
      }
      const p = this.players.get(e);
      if (!p || !world.isEnabled(e)) continue;
      p.update(dt * c.speed);
      if (c.applyRootMotion && !this.editing && p.rootDelta.lengthSq() > 0) {
        const t = world.get(e, Transform);
        if (!t) continue;
        // model-space travel -> world: rotate and scale by the model's world transform
        p.model.updateWorldMatrix(true, false);
        p.model.matrixWorld.decompose(_p, _q, _s);
        _d.copy(p.rootDelta).multiply(_s).applyQuaternion(_q);
        t.position = [t.position[0] + _d.x, t.position[1], t.position[2] + _d.z];
      }
    }
  }

  dispose() {
    for (const e of [...this.sources.keys()]) this.detach(e);
  }
}

/** The graph player on an entity, for scripts: set parameters, fire triggers, read the state, aim IK. */
export function animGraph(world: World, e: Entity): AnimGraphPlayer | undefined {
  return (world.services.get('animgraph') as AnimGraphSystem | undefined)?.player(e);
}
