import { describe, it, expect, beforeAll } from 'vitest';
import * as THREE from 'three';
import { World, Transform, RigidBody, Collider, initPhysics, Physics, mergeSolids, tilesFromText, tileAt, tileCentre, TILE, SPRITE_SHEETS, NON_SOLID_TILES, resizeTilemap } from '../../src/engine/index';

describe('tilemaps', () => {
  it('reads rows of text into tile data', () => {
    const t = tilesFromText(['  <=>', '#####'], { '<': TILE.topLeft, '=': TILE.top, '>': TILE.topRight, '#': TILE.ground });
    expect(t.width).toBe(5);
    expect(t.height).toBe(2);
    expect(t.data).toEqual([-1, -1, TILE.topLeft, TILE.top, TILE.topRight, 1, 1, 1, 1, 1]);
  });
  it('merges solid cells into few boxes that cover exactly the solid cells', () => {
    const rows = ['##..##', '##..##', '######', '......', '###...'];
    const solid = (c: number, r: number) => rows[r][c] === '#';
    const boxes = mergeSolids(6, 5, solid);
    const covered = new Set<string>();
    for (const b of boxes) for (let r = b.row; r < b.row + b.h; r++) for (let c = b.col; c < b.col + b.w; c++) { expect(solid(c, r)).toBe(true); covered.add(`${c},${r}`); }
    let n = 0;
    rows.forEach((row, r) => [...row].forEach((ch, c) => { if (ch === '#') { n++; expect(covered.has(`${c},${r}`)).toBe(true); } }));
    expect(covered.size).toBe(n);
    expect(boxes.length).toBeLessThanOrEqual(4);
  });
  it('maps cells to world positions and back', () => {
    const tm = { tileSize: 0.5, width: 10, height: 4 };
    for (const [c, r] of [[0, 0], [9, 3], [4, 2]]) {
      const [x, y] = tileCentre(tm, c, r);
      expect(tileAt(tm, x, y)).toEqual([c, r]);
    }
    expect(tileAt(tm, -0.1, 0)).toBeNull();
  });
  it('resizing keeps tiles where they are in the world', () => {
    const T = { width: 2, height: 2, data: [1, 2, 3, 4] };
    resizeTilemap(T, 3, 3);
    expect(T.data).toEqual([-1, -1, -1, 1, 2, -1, 3, 4, -1]);
  });
  it('every built-in sheet clip is inside its sheet; decoration tiles are not solid', () => {
    for (const [name, s] of Object.entries(SPRITE_SHEETS)) for (const c of Object.values(s.clips)) { expect(c.from, name).toBeGreaterThanOrEqual(0); expect(c.to, name).toBeLessThan(s.frames); }
    expect(NON_SOLID_TILES).not.toContain(TILE.ground);
    expect(NON_SOLID_TILES).toContain(TILE.flowers);
  });
});

describe('2D physics', () => {
  beforeAll(async () => { await initPhysics(); });
  it('a plane2d body stays on the XY plane and turns only about z', () => {
    const w = new World();
    const ph = new Physics();
    w.addSystem(ph);
    const floor = w.create();
    w.add(floor, Transform, { position: [0, -0.5, 0], rotation: [0, 0, 8] });
    w.add(floor, Collider, { shape: 'box', size: [20, 1, 4] });
    const box = w.create();
    w.add(box, Transform, { position: [0, 3, 0] });
    w.add(box, RigidBody, { type: 'dynamic', plane2d: true });
    w.add(box, Collider, { shape: 'box', size: [1, 1, 1] });
    w.runPhase('fixed', 1 / 60);
    ph.applyImpulse(box, { x: 1, y: 0, z: 5 });
    for (let i = 0; i < 240; i++) w.runPhase('fixed', 1 / 60);
    const t = w.get(box, Transform)!;
    expect(Math.abs(t.position[2])).toBeLessThan(1e-4);
    expect(Math.abs(t.rotation[0])).toBeLessThan(1e-3);
    expect(Math.abs(t.rotation[1])).toBeLessThan(1e-3);
    // it landed on the floor
    expect(t.position[1]).toBeLessThan(1.6);
    expect(t.position[1]).toBeGreaterThan(-0.2);
    void THREE;
  });
});

import { migrateProject, PROJECT_VERSION } from '../../src/engine/index';
describe('project migrations', () => {
  it('brings a version 1 file up to date and refuses newer or foreign files', () => {
    const r = migrateProject({ format: 'zron-project', version: 1, name: 'Old', scene: { format: 'zron-scene', version: 1, name: 'Main', entities: [] }, scripts: {} });
    expect(r.project.version).toBe(PROJECT_VERSION);
    expect(r.from).toBe(1);
    expect(r.project.scenes).toEqual([{ name: 'Main' }]);
    expect(migrateProject(r.project).steps).toBe(0);
    expect(() => migrateProject({ format: 'zron-project', version: PROJECT_VERSION + 1 })).toThrow(/newer/);
    expect(() => migrateProject({ format: 'something-else', version: 1 })).toThrow(/not a Zron project/);
  });
});

import { makePrefab, registerPrefab, instantiate, updatePrefabInstances, MeshRenderer } from '../../src/engine/index';
describe('nested prefabs', () => {
  it('an outer prefab keeps a reference to an inner one, and changes to the inner one reach every instance', () => {
    const w = new World();
    // inner: a lamp (post + bulb)
    const lamp = w.create('Lamp'); w.add(lamp, Transform, {});
    const bulb = w.create('Bulb', lamp); w.add(bulb, Transform, { position: [0, 2, 0] }); w.add(bulb, MeshRenderer, { shape: 'sphere', color: '#ffffff' });
    registerPrefab(makePrefab(w, lamp, 'Lamp'));
    // outer: a street with two lamps
    const street = w.create('Street'); w.add(street, Transform, {});
    for (const x of [-3, 3]) { const l = instantiate(w, 'Lamp', { Transform: { position: [x, 0, 0] } }, street); void l; }
    const streetP = makePrefab(w, street, 'Street');
    registerPrefab(streetP);
    // the street prefab stores the lamps as references only (no bulbs inside it)
    expect(streetP.entities.filter((d) => d.name === 'Bulb').length).toBe(0);
    expect(streetP.entities.filter((d) => d.prefab === 'Lamp').length).toBe(2);
    const w2 = new World();
    const s2 = instantiate(w2, 'Street');
    const bulbs = () => w2.descendants(s2).filter((e) => w2.name(e) === 'Bulb');
    expect(bulbs().length).toBe(2);
    // lamp positions (the references' overrides) survive
    const xs = w2.children(s2).map((e) => w2.get(e, Transform)!.position[0]).sort();
    expect(xs).toEqual([-3, 3]);
    // change the inner prefab: bulbs go red everywhere
    w.get(bulb, MeshRenderer)!.color = '#ff0000';
    registerPrefab(makePrefab(w, lamp, 'Lamp'));
    expect(updatePrefabInstances(w2, 'Lamp')).toBe(2);
    expect(bulbs().map((e) => w2.get(e, MeshRenderer)!.color)).toEqual(['#ff0000', '#ff0000']);
  });
});
