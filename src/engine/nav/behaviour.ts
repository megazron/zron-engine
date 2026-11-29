import * as THREE from 'three';
import type { Entity, World } from '../ecs/world';
import { Transform } from '../components';
import type { Physics } from '../physics/physics';
import { NavAgent, NavBrain } from './components';
import type { NavSystem } from './system';

const D2R = Math.PI / 180;

interface BrainState {
  home: [number, number, number];
  baseSpeed: number;
  wp: number;
  dir: 1 | -1;
  wait: number;
  lastSeen: number;
  seenAt: [number, number, number] | null;
  repath: number;
  done: boolean;
}

const states = new WeakMap<NavSystem, Map<Entity, BrainState>>();

/** Finds the entity a brain targets: "tag:<tag>" or an entity name. */
export function brainTarget(world: World, spec: string): Entity | 0 {
  if (!spec) return 0;
  if (spec.startsWith('tag:')) return world.withTag(spec.slice(4)).find((e) => world.isEnabled(e)) ?? 0;
  return world.findByName(spec);
}

function posOf(world: World, e: Entity): [number, number, number] | null {
  const t = world.get(e, Transform);
  return t ? [t.position[0], t.position[1], t.position[2]] : null;
}

/**
 * Whether `e` can see `target`: within range, inside the field of view (around the entity's facing),
 * and, with lineOfSight, nothing solid in between (a physics ray from eye height).
 */
export function canSee(world: World, e: Entity, target: Entity, range: number, fov: number, lineOfSight: boolean): boolean {
  const a = posOf(world, e), b = posOf(world, target);
  if (!a || !b) return false;
  const dx = b[0] - a[0], dz = b[2] - a[2], d = Math.hypot(dx, dz);
  if (d > range) return false;
  if (fov < 360 && d > 1.2) {
    const yaw = (world.get(e, Transform)!.rotation[1] ?? 0) * D2R;
    const ang = Math.atan2(dx, dz) - yaw;
    const off = Math.abs(Math.atan2(Math.sin(ang), Math.cos(ang)));
    if (off > (fov * D2R) / 2) return false;
  }
  if (!lineOfSight) return true;
  const phys = world.services.get('physics') as Physics | undefined;
  if (!phys) return true;
  const from = new THREE.Vector3(a[0], a[1] + 1.2, a[2]);
  const to = new THREE.Vector3(b[0], b[1] + 0.9, b[2]);
  const dir = to.clone().sub(from);
  const len = dir.length();
  const hit = phys.raycast(from, dir.normalize(), len, e);
  return !hit || hit.entity === target || hit.distance >= len - 0.4;
}

function waypoint(world: World, w: unknown): [number, number, number] | null {
  if (Array.isArray(w) && w.length >= 3) return [Number(w[0]), Number(w[1]), Number(w[2])];
  if (typeof w === 'string') { const e = world.findByName(w); return e ? posOf(world, e) : null; }
  return null;
}

/** One think step of a NavBrain: picks where its NavAgent goes and how fast. */
export function runBrain(nav: NavSystem, world: World, e: Entity, dt: number) {
  let map = states.get(nav);
  if (!map) states.set(nav, (map = new Map()));
  const b = world.get(e, NavBrain)!, a = world.get(e, NavAgent)!, t = world.get(e, Transform)!;
  let s = map.get(e);
  if (!s) {
    s = { home: [...t.position] as [number, number, number], baseSpeed: a.speed, wp: 0, dir: 1, wait: 0, lastSeen: -1e9, seenAt: null, repath: 0, done: false };
    map.set(e, s);
  }
  const now = world.time;
  s.repath -= dt;
  const go = (p: [number, number, number], mult: number) => {
    a.speed = s!.baseSpeed * mult;
    if (s!.repath > 0 && a.hasTarget && Math.hypot(a.target[0] - p[0], a.target[2] - p[2]) < 0.6) return;
    s!.repath = 0.25;
    nav.setDestination(e, p);
  };
  const tgt = brainTarget(world, b.target);
  const tp = tgt ? posOf(world, tgt) : null;
  const pos = t.position;

  const patrol = () => {
    const wps = (Array.isArray(b.waypoints) ? b.waypoints : []).map((w: unknown) => waypoint(world, w)).filter(Boolean) as [number, number, number][];
    if (!wps.length) return wander();
    if (s!.done) { b.mode = 'wait'; nav.stop(e); return; }
    if (s!.wp >= wps.length) s!.wp = 0;
    if (s!.wait > 0) { s!.wait -= dt; b.mode = 'wait'; return; }
    b.mode = 'patrol';
    const p = wps[s!.wp];
    go(p, 1);
    if (Math.hypot(pos[0] - p[0], pos[2] - p[2]) < Math.max(0.5, a.stoppingDistance + 0.3)) {
      s!.wait = b.wait;
      if (b.loop === 'loop') s!.wp = (s!.wp + 1) % wps.length;
      else if (b.loop === 'pingpong') {
        if (s!.wp + s!.dir >= wps.length || s!.wp + s!.dir < 0) s!.dir = (-s!.dir) as 1 | -1;
        s!.wp += s!.dir;
      } else if (s!.wp === wps.length - 1) s!.done = true;
      else s!.wp++;
    }
  };
  const wander = () => {
    if (s!.wait > 0) { s!.wait -= dt; b.mode = 'wait'; return; }
    b.mode = 'wander';
    if (!a.hasTarget || nav.arrived(e)) {
      if (a.hasTarget) { s!.wait = b.wait + Math.random() * b.wait; nav.stop(e); return; }
      const p = nav.randomPoint(s!.home, b.range);
      if (p) go(p, 0.7);
    } else a.speed = s!.baseSpeed * 0.7;
  };

  switch (b.behaviour) {
    case 'idle':
      b.mode = 'idle';
      nav.stop(e);
      break;
    case 'patrol':
      patrol();
      break;
    case 'wander':
      wander();
      break;
    case 'chase':
    case 'guard': {
      const guard = b.behaviour === 'guard';
      const inZone = !guard || (tp && Math.hypot(tp[0] - s.home[0], tp[2] - s.home[2]) < b.range);
      const sees = !!(tgt && inZone && canSee(world, e, tgt, b.sight, b.fov, b.lineOfSight));
      if (sees && tp) { s.lastSeen = now; s.seenAt = tp; }
      if (sees && tp) {
        b.mode = 'chase';
        go(tp, b.runMultiplier);
      } else if (s.seenAt && now - s.lastSeen < b.memory) {
        // go to where the target was last seen
        b.mode = 'search';
        go(s.seenAt, b.runMultiplier * 0.85);
      } else if (guard) {
        s.seenAt = null;
        if (Math.hypot(pos[0] - s.home[0], pos[2] - s.home[2]) > 0.6) { b.mode = 'return'; go(s.home, 1); }
        else { b.mode = 'guard'; nav.stop(e); }
      } else {
        s.seenAt = null;
        patrol();
      }
      break;
    }
    case 'flee': {
      const near = tp && Math.hypot(tp[0] - pos[0], tp[2] - pos[2]) < b.range;
      if (near && tp) {
        b.mode = 'flee';
        if (s.repath > 0 && a.hasTarget) break;
        // try a fan of directions away from the target; take the reachable point that ends farthest from it
        const away = Math.atan2(pos[0] - tp[0], pos[2] - tp[2]);
        let best: [number, number, number] | null = null, bd = -1;
        for (const off of [0, 0.6, -0.6, 1.2, -1.2, 1.9, -1.9]) {
          const ang = away + off;
          const cand = nav.closest([pos[0] + Math.sin(ang) * b.range, pos[1], pos[2] + Math.cos(ang) * b.range]);
          if (!cand) continue;
          const d = Math.hypot(cand[0] - tp[0], cand[2] - tp[2]);
          if (d > bd && nav.path(pos, cand)) { bd = d; best = cand; }
        }
        if (best) go(best, b.runMultiplier);
      } else wander();
      break;
    }
  }
}

/** Forgets brain memory (call after loading a new level into the same world). */
export function resetBrains(nav: NavSystem) {
  states.delete(nav);
}
