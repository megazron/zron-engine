import { describe, it, expect, beforeAll } from 'vitest';
import {
  World, Transform, Collider, RigidBody, NavMeshSurface, NavAgent, NavObstacle, NavLink, NavBrain, NavSystem,
  collectNavGeometry, loadRecast, NavMeshData,
} from '../../src/engine/index';

type V3 = [number, number, number];
function box(w: World, name: string, pos: V3, scale: V3, extra: (e: number) => void = () => {}) {
  const e = w.create(name);
  w.add(e, Transform, { position: pos, scale });
  w.add(e, Collider, { shape: 'auto' });
  extra(e);
  return e;
}

/** A 30 x 30 floor with a wall across the middle that has a gap at one end. */
function arena() {
  const w = new World();
  const nav = new NavSystem();
  w.services.set('nav', nav);
  w.addSystem(nav);
  box(w, 'Floor', [0, -0.5, 0], [30, 1, 30]);
  box(w, 'Wall', [-3, 1, 0], [24, 2, 1]); // spans x -15..9, gap from 9 to 15
  const s = w.create('Nav');
  w.add(s, NavMeshSurface, { cellSize: 0.25, agentRadius: 0.4 });
  return { w, nav };
}

const len = (p: V3[]) => p.slice(1).reduce((s, q, i) => s + Math.hypot(q[0] - p[i][0], q[2] - p[i][2]), 0);

beforeAll(async () => { await loadRecast(); }, 30000);

describe('navmesh bake and queries', () => {
  it('collects static colliders and skips dynamic bodies and triggers', () => {
    const w = new World();
    box(w, 'Ground', [0, 0, 0], [10, 1, 10]);
    box(w, 'Crate', [0, 2, 0], [1, 1, 1], (e) => w.add(e, RigidBody, { type: 'dynamic' }));
    box(w, 'Zone', [0, 2, 0], [1, 1, 1], (e) => (w.get(e, Collider)!.sensor = true));
    const g = collectNavGeometry(w);
    expect(g.sources).toBe(1);
    expect(g.indices.length).toBe(36);
  });

  it('bakes a mesh and paths around a wall', async () => {
    const { w, nav } = arena();
    const r = await nav.bake(w);
    expect(r.ok).toBe(true);
    expect(r.polygons).toBeGreaterThan(4);
    const p = nav.path([-5, 0, -6], [-5, 0, 6])!;
    expect(p).not.toBeNull();
    // the straight line is 12 m; around the wall's end it is much longer
    expect(len(p as V3[])).toBeGreaterThan(30);
    // every corner is on the floor, none inside the wall
    for (const q of p) expect(Math.abs(q[2]) > 0.5 || q[0] > 9).toBe(true);
    // the wall top is not walkable from the floor and the mesh does not cover the wall
    expect(nav.closest([-3, 0.1, 0])![2]).not.toBeCloseTo(0, 0);
  });

  it('a carved obstacle closes the gap; removing it opens the gap again', async () => {
    const { w, nav } = arena();
    await nav.bake(w);
    const before = len(nav.path([-5, 0, -6], [-5, 0, 6]) as V3[]);
    const id = nav.mesh.addObstacle({ shape: 'box', center: [12, 0.5, 0], half: [3.5, 1, 1], yaw: 0 });
    expect(id).toBeGreaterThan(0);
    while (!nav.mesh.updateObstacles());
    expect(nav.path([-5, 0, -6], [-5, 0, 6])).toBeNull();
    nav.mesh.removeObstacle(id);
    while (!nav.mesh.updateObstacles());
    expect(len(nav.path([-5, 0, -6], [-5, 0, 6]) as V3[])).toBeCloseTo(before, 0);
  });

  it('off-mesh links join two separate platforms', async () => {
    const w = new World();
    const nav = new NavSystem();
    w.addSystem(nav);
    box(w, 'A', [0, -0.5, 0], [6, 1, 6]);
    box(w, 'B', [10, 0.5, 0], [6, 1, 6]); // 4 m gap, 1 m higher
    const s = w.create('Nav');
    w.add(s, NavMeshSurface, { cellSize: 0.2 });
    await nav.bake(w);
    expect(nav.path([0, 0, 0], [10, 1, 0])).toBeNull();
    const l = w.create('Jump');
    w.add(l, Transform, { position: [2.0, 0, 0] });
    w.add(l, NavLink, { start: [0, 0, 0], end: [6.0, 1, 0], radius: 0.5 });
    const r = await nav.bake(w);
    expect(r.ok).toBe(true);
    const p = nav.path([0, 0, 0], [10, 1, 0]);
    expect(p).not.toBeNull();
    expect(p![p!.length - 1][0]).toBeCloseTo(10, 0);
  });

  it('random points stay on the mesh near the centre', async () => {
    const { w, nav } = arena();
    await nav.bake(w);
    for (let i = 0; i < 20; i++) {
      const p = nav.randomPoint([5, 0, 6], 3)!;
      expect(p).not.toBeNull();
      expect(Math.abs(p[1])).toBeLessThan(0.3);
    }
  });

  it('reports a clear error for an empty scene', async () => {
    const m = new NavMeshData();
    const r = m.bake({ positions: [], indices: [], sources: 0 });
    expect(r.ok).toBe(false);
    expect(r.error).toMatch(/nothing to bake/);
  });
});

describe('crowd agents and behaviours', () => {
  it('agents reach their target around the wall without overlapping', async () => {
    const { w, nav } = arena();
    await nav.bake(w);
    const agents = [0, 1, 2, 3].map((i) => {
      const e = w.create('Agent' + i);
      w.add(e, Transform, { position: [-6 + i * 1.2, 0, -6] });
      w.add(e, NavAgent, { speed: 5, radius: 0.4 });
      return e;
    });
    w.step(1 / 60);
    agents.forEach((e, i) => nav.setDestination(e, [-6 + i * 1.2, 0, 6]));
    let minGap = Infinity;
    for (let f = 0; f < 60 * 25; f++) {
      w.step(1 / 60);
      for (let i = 0; i < agents.length; i++)
        for (let j = i + 1; j < agents.length; j++) {
          const a = w.get(agents[i], Transform)!.position, b = w.get(agents[j], Transform)!.position;
          minGap = Math.min(minGap, Math.hypot(a[0] - b[0], a[2] - b[2]));
        }
      if (agents.every((e) => nav.arrived(e))) break;
    }
    for (const e of agents) expect(w.get(e, Transform)!.position[2]).toBeGreaterThan(4.5);
    expect(minGap).toBeGreaterThan(0.45);
  });

  it('patrol walks the waypoints in order; chase follows a visible target', async () => {
    const { w, nav } = arena();
    await nav.bake(w);
    const g = w.create('Guard');
    w.add(g, Transform, { position: [-8, 0, -8] });
    w.add(g, NavAgent, { speed: 4 });
    w.add(g, NavBrain, { behaviour: 'patrol', waypoints: [[-8, 0, -8], [-2, 0, -8], [-2, 0, -4]], wait: 0, lineOfSight: false });
    const seen: number[] = [];
    for (let f = 0; f < 60 * 10; f++) {
      w.step(1 / 60);
      const p = w.get(g, Transform)!.position;
      if (Math.hypot(p[0] + 2, p[2] + 4) < 0.7 && !seen.includes(2)) seen.push(2);
      if (Math.hypot(p[0] + 2, p[2] + 8) < 0.7 && !seen.includes(1)) seen.push(1);
    }
    expect(seen).toEqual([1, 2]);
    // a target in sight switches it to chase
    const t = w.create('Hero');
    w.tag(t, 'player');
    w.add(t, Transform, { position: [4, 0, -8] });
    const b = w.get(g, NavBrain)!;
    b.behaviour = 'chase'; b.fov = 360; b.sight = 30;
    for (let f = 0; f < 60 * 4; f++) w.step(1 / 60);
    expect(b.mode).toBe('chase');
    const p = w.get(g, Transform)!.position;
    expect(Math.hypot(p[0] - 4, p[2] + 8)).toBeLessThan(1.5);
  });

  it('flee keeps away from the target', async () => {
    const { w, nav } = arena();
    await nav.bake(w);
    const r = w.create('Rabbit');
    w.add(r, Transform, { position: [0, 0, -6] });
    w.add(r, NavAgent, { speed: 5 });
    w.add(r, NavBrain, { behaviour: 'flee', range: 7 });
    const t = w.create('Fox');
    w.tag(t, 'player');
    w.add(t, Transform, { position: [2, 0, -6] });
    for (let f = 0; f < 60 * 3; f++) w.step(1 / 60);
    const p = w.get(r, Transform)!.position;
    expect(Math.hypot(p[0] - 2, p[2] + 6)).toBeGreaterThan(5);
  });

  it('moving obstacles re-carve and agents path around them', async () => {
    const { w, nav } = arena();
    await nav.bake(w);
    const o = w.create('Door');
    w.add(o, Transform, { position: [12, 0.5, 0], scale: [7, 2, 2] });
    w.add(o, NavObstacle, { shape: 'box', size: [1, 1, 1] });
    w.step(1 / 60);
    w.step(1 / 60);
    expect(nav.path([-5, 0, -6], [-5, 0, 6])).toBeNull();
    w.get(o, Transform)!.position = [12, 0.5, 10];
    for (let i = 0; i < 5; i++) w.step(1 / 60);
    expect(nav.path([-5, 0, -6], [-5, 0, 6])).not.toBeNull();
  });

  it('steer() gives script movers the next corner, baking implicitly', async () => {
    const { w, nav } = arena();
    w.destroy(w.query([NavMeshSurface]).entities[0]);
    const e = w.create('Mover');
    w.add(e, Transform, { position: [-5, 0, -6] });
    expect(nav.steer(e, [-5, 0, -6], [-5, 0, 6])).toBeNull(); // starts the bake
    for (let i = 0; i < 100 && !nav.ready; i++) await new Promise((r) => setTimeout(r, 10));
    const via = nav.steer(e, [-5, 0, -6], [-5, 0, 6])!;
    expect(via).not.toBeNull();
    expect(via.x).toBeGreaterThan(8); // heads for the gap, not straight at the wall
  });
});
