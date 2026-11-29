import * as THREE from 'three';
import type * as RC from 'recast-navigation';
import type { Entity, System, World } from '../ecs/world';
import { Transform } from '../components';
import { NavAgent, NavLink, NavMeshSurface, NavObstacle, NavBrain } from './components';
import { collectNavGeometry, excluded } from './geometry';
import { Collider } from '../components';
import { NavMeshData, loadRecast, recastLoaded, type BakeReport, type OffMeshLink } from './navmesh';
import { runBrain } from './behaviour';
import { NavDebug } from './debug';

const D2R = Math.PI / 180;
const AVOID: Record<string, number> = { off: 0, low: 1, medium: 2, high: 3 };

interface AgentRec {
  agent: RC.CrowdAgent;
  /** The target last sent to Detour, to avoid re-requesting every frame. */
  sent: [number, number, number] | null;
  link: OffMeshLink | null;
  linkStartY: number;
  params: string;
}

interface ObstacleRec { id: number; at: [number, number, number]; yaw: number; key: string }

/**
 * Navigation: bakes the navmesh (from NavMeshSurface settings, scene colliders and NavLinks), runs
 * a Detour crowd for NavAgents (steering, separation and velocity-obstacle avoidance), carves
 * NavObstacles into the tile cache as they move, and runs NavBrain behaviours. It also gives plain
 * scripts a path service (`steer`, `path`, `closest`) so game AI can follow the mesh without agents.
 */
export class NavSystem implements System {
  name = 'nav';
  phase = 'update' as const;
  order = 50;
  readonly mesh = new NavMeshData();
  crowd: RC.Crowd | null = null;
  private agents = new Map<Entity, AgentRec>();
  private obstacles = new Map<Entity, ObstacleRec>();
  private steerCache = new Map<Entity, { goal: [number, number, number]; path: [number, number, number][]; i: number; t: number }>();
  private baking: Promise<BakeReport> | null = null;
  private retryAt = 0;
  private warned = false;
  private world!: World;
  /** Set by the editor while not playing: agents do not move, brains do not think. */
  editing = false;
  /** Bumped after every bake (debug draw and panels watch it). */
  version = 0;
  lastBake: BakeReport | null = null;
  /** Scene for the in-game debug drawing (NavMeshSurface.showDebug). */
  scene: THREE.Scene | null = null;
  private debug: NavDebug | null = null;
  /** Requested by steer() in scenes without a NavMeshSurface: bake from defaults once. */
  private implicit = false;

  init(world: World) {
    this.world = world;
    world.on('entity:destroyed', (e: Entity) => this.forget(e));
    // new static colliders (a level loaded, play started in the editor) make the mesh stale
    world.on('component:added', ({ entity, type }: any) => {
      if (type === Collider || type === NavLink || type === NavMeshSurface) { this.fresh.add(entity); this.freshAt = world.time; }
    });
    world.on('component:removed', ({ entity, type }: any) => {
      if (type === NavAgent) this.dropAgent(entity);
      if (type === NavObstacle) this.dropObstacle(entity);
    });
  }

  get ready() {
    return this.mesh.ready;
  }

  private forget(e: Entity) {
    this.dropAgent(e);
    this.dropObstacle(e);
    this.steerCache.delete(e);
  }
  private dropAgent(e: Entity) {
    const a = this.agents.get(e);
    if (a && this.crowd) this.crowd.removeAgent(a.agent);
    this.agents.delete(e);
  }
  private dropObstacle(e: Entity) {
    const o = this.obstacles.get(e);
    if (o) this.mesh.removeObstacle(o.id);
    this.obstacles.delete(e);
  }

  /** Off-mesh links from NavLink components, in world space. */
  links(world = this.world): OffMeshLink[] {
    const out: OffMeshLink[] = [];
    for (const e of world.query([NavLink, Transform])) {
      if (!world.isEnabled(e)) continue;
      const l = world.get(e, NavLink)!, t = world.get(e, Transform)!;
      const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, t.rotation[1] * D2R, 0));
      const tw = (p: number[]) => { const x = new THREE.Vector3(p[0], p[1], p[2]).applyQuaternion(q); return [x.x + t.position[0], x.y + t.position[1], x.z + t.position[2]] as [number, number, number]; };
      out.push({ start: tw(l.start), end: tw(l.end), radius: l.radius, bidirectional: l.bidirectional, jumpHeight: l.jumpHeight });
    }
    return out;
  }

  /** Loads Recast (first time) and bakes the navmesh now. Agents and obstacles re-attach after. */
  async bake(world = this.world): Promise<BakeReport> {
    await loadRecast();
    return this.bakeNow(world);
  }

  /** Synchronous bake; only after `loadRecast()` resolved. */
  bakeNow(world = this.world): BakeReport {
    const surf = world.query([NavMeshSurface]).entities[0];
    const s = surf ? world.get(surf, NavMeshSurface)! : NavMeshSurface.create();
    for (const e of [...this.agents.keys()]) this.dropAgent(e);
    this.obstacles.clear();
    this.steerCache.clear();
    this.crowd?.destroy();
    this.crowd = null;
    this.fresh.clear();
    const geo = collectNavGeometry(world, { includeMeshes: s.includeMeshes });
    const report = this.mesh.bake(geo, s, this.links(world));
    if (report.ok) this.crowd = this.mesh.createCrowd(128, Math.max(1, s.agentRadius * 3));
    this.lastBake = report;
    this.version++;
    world.emit('nav:baked', report);
    return report;
  }

  /**
   * Makes sure a navmesh exists when the scene needs one (it has a NavMeshSurface with autoBake, or
   * agents). Call before play starts (App.prewarm does) so the bake happens behind the loading screen.
   */
  async prepare(world = this.world) {
    const surf = world.query([NavMeshSurface]).entities[0];
    const wants = (surf && world.get(surf, NavMeshSurface)!.autoBake) || world.query([NavAgent]).size > 0 || this.implicit;
    if (!wants || (this.mesh.ready && !this.stale)) return this.lastBake;
    this.fresh.clear();
    this.baking ??= this.bake(world).finally(() => (this.baking = null));
    return this.baking;
  }

  // ---------------- queries for scripts ----------------
  path(from: ArrayLike<number>, to: ArrayLike<number>) {
    return this.mesh.path(from, to);
  }
  closest(p: ArrayLike<number>) {
    return this.mesh.closest(p);
  }
  randomPoint(around: ArrayLike<number>, r: number) {
    return this.mesh.randomPoint(around, r);
  }

  /**
   * For script-driven movers: the next point to walk towards on the way to `goal` along the navmesh,
   * or null when there is no mesh or no path (fall back to direct steering). Paths are cached per
   * entity and refreshed when the goal moves or every 0.6 s. Asking with no navmesh baked yet starts
   * a background bake of the scene's static colliders (once).
   */
  steer(e: Entity, pos: ArrayLike<number>, goal: ArrayLike<number>): THREE.Vector3 | null {
    if (!this.mesh.ready) {
      if (!this.implicit && !this.editing) { this.implicit = true; void this.prepareImplicit(); }
      return null;
    }
    let c = this.steerCache.get(e);
    const now = this.world.time;
    const moved = c ? Math.hypot(c.goal[0] - goal[0], c.goal[2] - goal[2]) > 0.8 : true;
    if (!c || moved || now - c.t > 0.6) {
      const p = this.mesh.path(pos, goal);
      if (!p) { this.steerCache.delete(e); return null; }
      c = { goal: [goal[0], goal[1], goal[2]], path: p, i: 1, t: now };
      this.steerCache.set(e, c);
    }
    while (c.i < c.path.length - 1 && Math.hypot(c.path[c.i][0] - pos[0], c.path[c.i][2] - pos[2]) < 0.35) c.i++;
    const n = c.path[Math.min(c.i, c.path.length - 1)];
    return new THREE.Vector3(n[0], pos[1], n[2]);
  }

  private async prepareImplicit() {
    await loadRecast();
    if (this.mesh.ready) return;
    const r = this.bakeNow(this.world);
    if (!r.ok) console.info('[zron] nav: no navmesh for steering:', r.error);
  }

  /** The Detour agent of an entity (velocity, state, corners) for tools. */
  agent(e: Entity) {
    return this.agents.get(e)?.agent;
  }

  /** Sends an agent somewhere (snaps to the mesh). Returns false when the point is off the mesh. */
  setDestination(e: Entity, p: ArrayLike<number>) {
    const a = this.world.get(e, NavAgent);
    if (!a) return false;
    const q = this.mesh.closest(p);
    if (!q) return false;
    a.target = q;
    a.hasTarget = true;
    return true;
  }
  stop(e: Entity) {
    const a = this.world.get(e, NavAgent);
    if (a) a.hasTarget = false;
  }

  /** True when an agent has a target and is within its stopping distance of it. */
  arrived(e: Entity) {
    const a = this.world.get(e, NavAgent), r = this.agents.get(e);
    if (!a || !r) return false;
    const p = r.agent.position();
    return !a.hasTarget || Math.hypot(p.x - a.target[0], p.z - a.target[2]) <= Math.max(0.15, a.stoppingDistance);
  }

  // ---------------- frame ----------------
  run(world: World, dt: number) {
    if (this.editing) return;
    // level geometry changed while running: rebake once it settles (normally prepare() caught it during loading)
    if (this.mesh.ready && this.fresh.size && world.time - this.freshAt > 0.3 && recastLoaded()) {
      if (this.stale) this.bakeNow(world);
      this.fresh.clear();
    }
    if (!this.mesh.ready) {
      // auto-bake as soon as the library is in (normally prepare() already did it behind the loading screen)
      if (!this.baking && (world.query([NavAgent]).size || world.query([NavMeshSurface]).entities.some((e) => world.get(e, NavMeshSurface)!.autoBake))) {
        if (recastLoaded()) this.bakeNow(world);
        else if (world.time >= this.retryAt) {
          // one attempt at a time; after a failed library load wait 2 s before the next (not once per frame)
          this.prepare(world).catch((err: unknown) => {
            this.retryAt = world.time + 2;
            if (!this.warned) { this.warned = true; console.warn('[nav] could not load the navigation library, retrying:', err); }
          });
        }
      }
      if (!this.mesh.ready) return;
    }
    this.syncObstacles(world);
    for (const e of world.query([NavBrain, NavAgent, Transform])) if (world.isEnabled(e)) runBrain(this, world, e, dt);
    this.syncAgents(world);
    if (this.crowd && this.agents.size) this.crowd.update(Math.min(dt, 0.1), undefined, 2);
    this.writeBack(world, dt);
    const surf = world.query([NavMeshSurface]).entities[0];
    const show = !!surf && world.get(surf, NavMeshSurface)!.showDebug;
    if (show && this.scene) {
      if (!this.debug) { this.debug = new NavDebug(); this.scene.add(this.debug.group); }
      this.debug.update(this, world);
    } else if (this.debug) { this.debug.dispose(); this.debug = null; }
  }

  private syncAgents(world: World) {
    if (!this.crowd) return;
    for (const e of world.query([NavAgent, Transform])) {
      const a = world.get(e, NavAgent)!, t = world.get(e, Transform)!;
      let r = this.agents.get(e);
      const params = `${a.speed}|${a.acceleration}|${a.radius}|${a.height}|${a.separation}|${a.avoidance}`;
      if (!world.isEnabled(e)) { if (r) this.dropAgent(e); continue; }
      if (!r) {
        const start = this.mesh.closest([t.position[0], t.position[1] - a.baseOffset, t.position[2]]);
        if (!start) continue;
        const agent = this.crowd.addAgent({ x: start[0], y: start[1], z: start[2] }, this.agentParams(a));
        r = { agent, sent: null, link: null, linkStartY: 0, params };
        this.agents.set(e, r);
      } else if (r.params !== params) {
        r.agent.updateParameters(this.agentParams(a));
        r.params = params;
      }
      if (a.hasTarget) {
        const tg = a.target;
        if (!r.sent || Math.hypot(r.sent[0] - tg[0], r.sent[1] - tg[1], r.sent[2] - tg[2]) > 0.05) {
          r.agent.requestMoveTarget({ x: tg[0], y: tg[1], z: tg[2] });
          r.sent = [tg[0], tg[1], tg[2]];
        }
      } else if (r.sent) {
        r.agent.resetMoveTarget();
        r.sent = null;
      }
    }
  }

  private agentParams(a: ReturnType<typeof NavAgent.create>): Partial<RC.CrowdAgentParams> {
    // update flags: anticipate turns 1, obstacle avoidance 2, separation 4, optimise visibility 8, topology 16
    const flags = 1 | (a.avoidance !== 'off' ? 2 : 0) | (a.separation > 0 ? 4 : 0) | 8 | 16;
    return {
      radius: a.radius, height: a.height, maxAcceleration: a.acceleration, maxSpeed: a.speed,
      collisionQueryRange: a.radius * 12, pathOptimizationRange: a.radius * 30, separationWeight: a.separation,
      updateFlags: flags, obstacleAvoidanceType: Math.max(0, AVOID[a.avoidance] - 1),
    };
  }

  private writeBack(world: World, dt: number) {
    for (const [e, r] of this.agents) {
      const a = world.get(e, NavAgent), t = world.get(e, Transform);
      if (!a || !t) continue;
      const p = r.agent.position();
      let y = p.y + a.baseOffset;
      // off-mesh links: give the crossing an arc (Detour moves agents along them in a straight line)
      if (r.agent.overOffMeshConnection()) {
        if (!r.link) {
          r.link = this.nearestLink(p);
          r.linkStartY = p.y;
        }
        const L = r.link;
        if (L && L.jumpHeight) {
          const ds = Math.hypot(p.x - L.start[0], p.z - L.start[2]), de = Math.hypot(p.x - L.end[0], p.z - L.end[2]);
          const k = ds + de > 1e-3 ? Math.min(ds, de) / ((ds + de) / 2) : 0;
          y += Math.sin((Math.PI / 2) * Math.min(1, k)) * L.jumpHeight;
        }
      } else r.link = null;
      t.position = [p.x, y, p.z];
      const vel = r.agent.velocity();
      const sp = Math.hypot(vel.x, vel.z);
      if (a.turnSpeed > 0 && sp > 0.15) {
        const want = Math.atan2(vel.x, vel.z) / D2R;
        let d = ((want - t.rotation[1] + 540) % 360) - 180;
        const max = a.turnSpeed * dt;
        d = Math.max(-max, Math.min(max, d));
        t.rotation = [t.rotation[0], t.rotation[1] + d, t.rotation[2]];
      }
      world.changed(e, Transform);
    }
  }

  private nearestLink(p: { x: number; z: number }) {
    let best: OffMeshLink | null = null, bd = Infinity;
    for (const l of this.mesh.links) {
      const d = Math.min(Math.hypot(p.x - l.start[0], p.z - l.start[2]), Math.hypot(p.x - l.end[0], p.z - l.end[2]));
      if (d < bd) { bd = d; best = l; }
    }
    return best;
  }

  private syncObstacles(world: World) {
    let dirty = false;
    for (const e of world.query([NavObstacle, Transform])) {
      const o = world.get(e, NavObstacle)!, t = world.get(e, Transform)!;
      const rec = this.obstacles.get(e);
      const key = `${o.shape}|${o.size.join(',')}|${t.scale.join(',')}`;
      const yaw = t.rotation[1] * D2R;
      if (!world.isEnabled(e)) { if (rec) { this.dropObstacle(e); dirty = true; } continue; }
      if (rec) {
        const moved = Math.hypot(rec.at[0] - t.position[0], rec.at[1] - t.position[1], rec.at[2] - t.position[2]) > o.moveThreshold || Math.abs(rec.yaw - yaw) > 0.05 || rec.key !== key;
        if (!moved) continue;
        this.dropObstacle(e);
      }
      const half = [o.size[0] * t.scale[0] * 0.5, o.size[1] * t.scale[1] * 0.5, o.size[2] * t.scale[2] * 0.5];
      const id = o.shape === 'box'
        ? this.mesh.addObstacle({ shape: 'box', center: t.position, half, yaw })
        : this.mesh.addObstacle({ shape: 'cylinder', base: [t.position[0], t.position[1] - o.size[1] * t.scale[1] * 0.5, t.position[2]], radius: o.size[0] * Math.max(t.scale[0], t.scale[2]), height: o.size[1] * t.scale[1] });
      if (id) this.obstacles.set(e, { id, at: [...t.position] as [number, number, number], yaw, key });
      dirty = true;
    }
    if (dirty || this.pendingTiles) {
      this.pendingTiles = !this.mesh.updateObstacles();
      if (dirty) this.version++;
    }
  }
  private pendingTiles = false;
  private fresh = new Set<Entity>();
  private freshAt = 0;

  /** True when colliders that count as ground were added since the last bake. */
  private get stale() {
    if (!this.fresh.size) return false;
    const w = this.world;
    for (const e of this.fresh) {
      if (!w.exists(e)) continue;
      if (w.has(e, NavLink) || w.has(e, NavMeshSurface)) return true;
      const c = w.get(e, Collider);
      if (c && !c.sensor && w.isEnabled(e) && !excluded(w, e)) return true;
    }
    this.fresh.clear();
    return false;
  }

  /** Drops the mesh, agents and obstacles (the next play or prepare bakes again). */
  reset() {
    for (const e of [...this.agents.keys()]) this.dropAgent(e);
    this.obstacles.clear();
    this.steerCache.clear();
    this.crowd?.destroy();
    this.crowd = null;
    this.mesh.dispose();
    this.implicit = false;
    this.version++;
  }

  dispose() {
    this.debug?.dispose();
    this.crowd?.destroy();
    this.crowd = null;
    this.agents.clear();
    this.mesh.dispose();
  }
}

/** The nav service of a world (undefined in worlds without one). */
export function navOf(world: World): NavSystem | undefined {
  return world.services.get('nav') as NavSystem | undefined;
}
