import * as THREE from 'three';
import type { Entity, World } from '../ecs/world';
import { Collider, MeshRenderer, RigidBody, Transform } from '../components';
import { NavAgent, NavObstacle } from './components';

const D2R = Math.PI / 180;

/** Triangles in world space: flat xyz positions and indices, the input format of the baker. */
export interface NavGeometry {
  positions: number[];
  indices: number[];
  /** Entities that contributed, for the panel's readout. */
  sources: number;
}

function unitBox(): [number[], number[]] {
  const p = [-1, -1, -1, 1, -1, -1, 1, 1, -1, -1, 1, -1, -1, -1, 1, 1, -1, 1, 1, 1, 1, -1, 1, 1].map((v) => v * 0.5);
  // outward faces, counter-clockwise seen from outside
  const i = [0, 2, 1, 0, 3, 2, 4, 5, 6, 4, 6, 7, 0, 1, 5, 0, 5, 4, 3, 7, 6, 3, 6, 2, 0, 4, 7, 0, 7, 3, 1, 2, 6, 1, 6, 5];
  return [p, i];
}

function unitCylinder(seg = 16): [number[], number[]] {
  const p: number[] = [], i: number[] = [];
  for (let k = 0; k < seg; k++) {
    const a = (k / seg) * Math.PI * 2;
    p.push(Math.cos(a) * 0.5, -0.5, Math.sin(a) * 0.5, Math.cos(a) * 0.5, 0.5, Math.sin(a) * 0.5);
  }
  const top = p.length / 3; p.push(0, 0.5, 0);
  const bot = p.length / 3; p.push(0, -0.5, 0);
  for (let k = 0; k < seg; k++) {
    const a = k * 2, b = ((k + 1) % seg) * 2;
    i.push(a, a + 1, b + 1, a, b + 1, b);
    i.push(top, b + 1, a + 1);
    i.push(bot, a, b);
  }
  return [p, i];
}

function unitSphere(): [number[], number[]] {
  const g = new THREE.IcosahedronGeometry(0.5, 1);
  const p = Array.from(g.getAttribute('position').array as Float32Array);
  const i = Array.from({ length: p.length / 3 }, (_, k) => k);
  g.dispose();
  return [p, i];
}

const BOX = unitBox(), CYL = unitCylinder(), SPH = unitSphere();
const PLANE: [number[], number[]] = [[-0.5, 0, -0.5, 0.5, 0, -0.5, 0.5, 0, 0.5, -0.5, 0, 0.5], [0, 2, 1, 0, 3, 2]];

const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(), _v = new THREE.Vector3(), _s = new THREE.Vector3(), _p = new THREE.Vector3();

/** World matrix of an entity from Transform data up its parent chain (no three objects needed). */
export function entityMatrix(w: World, e: Entity, out = new THREE.Matrix4()): THREE.Matrix4 {
  out.identity();
  let cur: Entity | 0 = e;
  const tmp = new THREE.Matrix4();
  while (cur) {
    const t = w.get(cur, Transform);
    if (t) {
      _q.setFromEuler(_e.set(t.rotation[0] * D2R, t.rotation[1] * D2R, t.rotation[2] * D2R));
      tmp.compose(_p.set(t.position[0], t.position[1], t.position[2]), _q, _s.set(t.scale[0], t.scale[1], t.scale[2]));
      out.premultiply(tmp);
    }
    cur = w.parent(cur);
  }
  return out;
}

function push(g: NavGeometry, [p, idx]: [number[], number[]], m: THREE.Matrix4) {
  const base = g.positions.length / 3;
  for (let k = 0; k < p.length; k += 3) {
    _v.set(p[k], p[k + 1], p[k + 2]).applyMatrix4(m);
    g.positions.push(_v.x, _v.y, _v.z);
  }
  for (const i of idx) g.indices.push(base + i);
}

/** True for things that move or are agents themselves (they must not become walkable ground). */
export function excluded(w: World, e: Entity) {
  const rb = w.get(e, RigidBody);
  if (rb && rb.type !== 'fixed') return true;
  if (w.has(e, NavAgent) || w.has(e, NavObstacle)) return true;
  if (w.hasTag(e, 'player') || w.hasTag(e, 'enemy') || w.hasTag(e, 'pickup') || w.hasTag(e, 'nav-ignore')) return true;
  return false;
}

/**
 * Collects walkable geometry: every enabled, non-trigger Collider on a fixed (or body-less) entity,
 * shaped like the physics shape. With `includeMeshes`, box/plane/cylinder MeshRenderers without a
 * collider count too. Collider poses match the physics engine (Transform as the world pose).
 */
export function collectNavGeometry(w: World, opts: { includeMeshes?: boolean } = {}): NavGeometry {
  const g: NavGeometry = { positions: [], indices: [], sources: 0 };
  for (const e of w.query([Transform, Collider])) {
    if (!w.isEnabled(e) || excluded(w, e)) continue;
    const c = w.get(e, Collider)!;
    if (c.sensor) continue;
    const t = w.get(e, Transform)!;
    _q.setFromEuler(_e.set(t.rotation[0] * D2R, t.rotation[1] * D2R, t.rotation[2] * D2R));
    let shape = c.shape as string, size: [number, number, number];
    if (shape === 'auto') {
      const mr = w.get(e, MeshRenderer);
      shape = mr && ['sphere', 'capsule', 'cylinder'].includes(mr.shape) ? mr.shape : 'box';
      const s = t.scale;
      const r = Math.max(s[0], s[2]);
      // capsule: half height 0.5*sy plus a radius cap at each end, like the physics shape
      size = shape === 'box' ? [s[0], s[1], s[2]] : shape === 'sphere' ? [Math.max(...s), Math.max(...s), Math.max(...s)] : [r, shape === 'capsule' ? s[1] + r : s[1], r];
    } else if (shape === 'box') size = [...c.size] as [number, number, number];
    else if (shape === 'sphere') size = [c.radius * 2, c.radius * 2, c.radius * 2];
    else size = [c.radius * 2, shape === 'capsule' ? c.height + c.radius * 2 : c.height, c.radius * 2];
    // body pose, then the collider offset in body space, then the unit shape scaled to size
    _m.compose(_p.set(t.position[0], t.position[1], t.position[2]), _q, _s.set(1, 1, 1));
    const off = new THREE.Matrix4().makeTranslation(c.offset[0], c.offset[1], c.offset[2]);
    const sc = new THREE.Matrix4().makeScale(size[0], size[1], size[2]);
    const m = _m.clone().multiply(off).multiply(sc);
    push(g, shape === 'box' ? BOX : shape === 'sphere' ? SPH : CYL, m);
    g.sources++;
  }
  if (opts.includeMeshes)
    for (const e of w.query([Transform, MeshRenderer], [Collider])) {
      if (!w.isEnabled(e) || excluded(w, e)) continue;
      const mr = w.get(e, MeshRenderer)!;
      const shape = mr.shape === 'plane' ? PLANE : mr.shape === 'box' ? BOX : mr.shape === 'cylinder' ? CYL : null;
      if (!shape) continue;
      push(g, shape, entityMatrix(w, e));
      g.sources++;
    }
  // terrains (walkable ground with holes left out), through the terrain service when there is one
  const ter = w.services.get('terrain') as { terrains(): Entity[]; navGeometry(e: Entity, step?: number): { positions: Float32Array; indices: Uint32Array } | null } | undefined;
  if (ter?.terrains)
    for (const e of ter.terrains()) {
      if (!w.isEnabled(e) || excluded(w, e)) continue;
      const t = ter.navGeometry(e, 2);
      if (!t) continue;
      const base = g.positions.length / 3;
      for (let i = 0; i < t.positions.length; i++) g.positions.push(t.positions[i]);
      for (let i = 0; i < t.indices.length; i++) g.indices.push(base + t.indices[i]);
      g.sources++;
    }
  return g;
}

/** Axis-aligned bounds of a geometry. */
export function geometryBounds(g: NavGeometry): [[number, number, number], [number, number, number]] {
  const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < g.positions.length; i += 3)
    for (let k = 0; k < 3; k++) { min[k] = Math.min(min[k], g.positions[i + k]); max[k] = Math.max(max[k], g.positions[i + k]); }
  return [min as any, max as any];
}
