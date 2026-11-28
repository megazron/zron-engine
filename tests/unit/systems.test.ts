import { describe, it, expect, beforeAll } from 'vitest';
import * as THREE from 'three';
import {
  blendWeights1D, solveTwoBoneIK, retargetClip, autoBoneMap, SaveSystem, MemoryStorage, PerfMonitor,
  World, Transform, Script, ScriptSystem, defineScript, damp, wrapAngle, rng, deadzone,
  initPhysics, Physics, RigidBody, Collider, collectMaterials, createRobot, ROBOT_BONES,
} from '../../src/engine/index';
import { crc32, zipBytes } from '../../src/editor/zip';

describe('animation', () => {
  it('blend weights pick the two neighbours and sum to 1', () => {
    const pts = [{ at: 0 }, { at: 2 }, { at: 6 }];
    expect(blendWeights1D(pts, -1)).toEqual([1, 0, 0]);
    expect(blendWeights1D(pts, 1)).toEqual([0.5, 0.5, 0]);
    expect(blendWeights1D(pts, 4)).toEqual([0, 0.5, 0.5]);
    expect(blendWeights1D(pts, 9)).toEqual([0, 0, 1]);
    for (let v = -1; v < 8; v += 0.37) expect(blendWeights1D(pts, v).reduce((a, b) => a + b, 0)).toBeCloseTo(1);
  });

  it('two-bone IK reaches a reachable target and bends towards the pole', () => {
    const upper = new THREE.Object3D(), lower = new THREE.Object3D(), end = new THREE.Object3D();
    upper.add(lower); lower.add(end);
    lower.position.set(0, -1, 0); end.position.set(0, -1, 0);
    const scene = new THREE.Scene(); scene.add(upper);
    const target = new THREE.Vector3(0.6, -1.2, 0.3);
    const pole = new THREE.Vector3(0, -1, 2);
    const err = solveTwoBoneIK(upper, lower, end, target, pole);
    expect(err).toBeLessThan(1e-3);
    const knee = lower.getWorldPosition(new THREE.Vector3());
    expect(knee.z).toBeGreaterThan(0);
    // bone lengths are preserved
    expect(knee.length()).toBeCloseTo(1, 5);
  });

  it('two-bone IK stretches towards an unreachable target', () => {
    const upper = new THREE.Object3D(), lower = new THREE.Object3D(), end = new THREE.Object3D();
    upper.add(lower); lower.add(end);
    lower.position.set(0, -1, 0); end.position.set(0, -1, 0);
    const err = solveTwoBoneIK(upper, lower, end, new THREE.Vector3(3, 0, 0));
    expect(err).toBeCloseTo(1, 2);
    expect(end.getWorldPosition(new THREE.Vector3()).x).toBeGreaterThan(1.99);
  });

  it('retargets clip tracks by bone map and scales root motion', () => {
    const clip = new THREE.AnimationClip('walk', 1, [
      new THREE.QuaternionKeyframeTrack('mixamorig:LeftArm.quaternion', [0, 1], [0, 0, 0, 1, 0, 0, 0, 1]),
      new THREE.VectorKeyframeTrack('mixamorig:Hips.position', [0, 1], [0, 1, 0, 0, 2, 0]),
      new THREE.VectorKeyframeTrack('mixamorig:LeftArm.position', [0, 1], [0, 1, 0, 0, 1, 0]),
      new THREE.QuaternionKeyframeTrack('mixamorig:Tail.quaternion', [0, 1], [0, 0, 0, 1, 0, 0, 0, 1]),
    ]);
    const out = retargetClip(clip, { 'mixamorig:LeftArm': 'upperArm.L', 'mixamorig:Hips': 'hips' }, { rootBone: 'mixamorig:Hips', heightRatio: 0.5 });
    expect(out.tracks.map((t) => t.name).sort()).toEqual(['hips.position', 'upperArm.L.quaternion']);
    expect(Array.from(out.tracks.find((t) => t.name === 'hips.position')!.values)).toEqual([0, 0.5, 0, 0, 1, 0]);
  });

  it('auto bone maps match across naming styles', () => {
    const m = autoBoneMap(['mixamorig:LeftArm', 'mixamorig:RightArm', 'mixamorig:Hips', 'Spine'], ['arm.L', 'arm.R', 'hips', 'spine']);
    expect(m).toEqual({ 'mixamorig:LeftArm': 'arm.L', 'mixamorig:RightArm': 'arm.R', 'mixamorig:Hips': 'hips', Spine: 'spine' });
  });

  it('the built-in robot is a skinned mesh with every bone and its clips', () => {
    const r = createRobot();
    expect(r.mesh.isSkinnedMesh).toBe(true);
    expect(r.mesh.skeleton.bones.map((b) => b.name)).toEqual(ROBOT_BONES);
    expect(r.clips.map((c) => c.name)).toEqual(['idle', 'walk', 'run', 'jump', 'fall']);
    expect(collectMaterials(r.root).length).toBe(3);
    for (const c of r.clips) expect(c.validate()).toBe(true);
  });
});

describe('save system', () => {
  it('saves, loads, lists and migrates', async () => {
    const st = new MemoryStorage();
    const v1 = new SaveSystem<{ coins: number }>('g', 1, st);
    await v1.save('slot1', { coins: 3 });
    expect((await v1.load('slot1'))!.data.coins).toBe(3);
    const v2 = new SaveSystem<{ coins: number; gems: number }>('g', 2, st).migrate(1, (d) => ({ ...d, gems: 0 }));
    const f = await v2.load('slot1');
    expect(f!.version).toBe(2);
    expect(f!.data).toEqual({ coins: 3, gems: 0 });
    expect(await v2.slots()).toEqual(['slot1']);
    expect(await new SaveSystem('other', 1, st).load('slot1')).toBeNull();
    await st.set('zron-save:g:bad', '{nope');
    expect(await v2.load('bad')).toBeNull();
  });
  it('round-trips export and import', async () => {
    const a = new SaveSystem('g', 1, new MemoryStorage());
    await a.save('s', { x: 1 });
    const b = new SaveSystem('g', 1, new MemoryStorage());
    await b.import((await a.export('s'))!);
    expect((await b.load('s'))!.data).toEqual({ x: 1 });
  });
});

describe('scripts', () => {
  it('starts, updates and hot-swaps without losing state', () => {
    const w = new World();
    w.addSystem(new ScriptSystem());
    defineScript('TestCounter', { start: (c) => (c.state.n = 0), update: (c) => (c.state.n += 1) });
    const e = w.create();
    w.add(e, Transform);
    w.add(e, Script, { name: 'TestCounter' });
    w.step(0.016); w.step(0.016);
    const sys = w.getSystem<ScriptSystem>('scripts')!;
    expect(sys.instance(e)!.state.n).toBe(2);
    defineScript('TestCounter', { start: (c) => (c.state.n = 0), update: (c) => (c.state.n += 10) });
    w.step(0.016);
    expect(sys.instance(e)!.state.n).toBe(12);
  });
  it('isolates a failing script', () => {
    const w = new World();
    w.addSystem(new ScriptSystem());
    defineScript('TestBoom', { update() { throw new Error('boom'); } });
    defineScript('TestOk', { update: (c) => (c.state.ran = true) });
    const a = w.create(), b = w.create();
    w.add(a, Script, { name: 'TestBoom' }); w.add(b, Script, { name: 'TestOk' });
    const orig = console.error; console.error = () => {};
    w.step(0.016);
    console.error = orig;
    const sys = w.getSystem<ScriptSystem>('scripts')!;
    expect(sys.instance(b)!.state.ran).toBe(true);
    expect(sys.errors.length).toBe(1);
  });
});

describe('physics', () => {
  beforeAll(async () => { await initPhysics(); });
  it('drops a dynamic box onto a fixed floor', () => {
    const w = new World();
    w.addSystem(new Physics());
    const floor = w.create();
    w.add(floor, Transform, { scale: [10, 1, 10] });
    w.add(floor, Collider, { shape: 'box', size: [10, 1, 10] });
    const box = w.create();
    w.add(box, Transform, { position: [0, 5, 0] });
    w.add(box, RigidBody, { type: 'dynamic' });
    w.add(box, Collider, {});
    for (let i = 0; i < 240; i++) w.runPhase('fixed', 1 / 60);
    expect(w.get(box, Transform)!.position[1]).toBeCloseTo(1, 1);
    const hit = w.getSystem<Physics>('physics')!.raycast(new THREE.Vector3(0, 10, 0), new THREE.Vector3(0, -1, 0));
    expect(hit!.entity).toBe(box);
    expect(hit!.distance).toBeCloseTo(8.5, 1);
  });
});

describe('perf, maths, input helpers, zip', () => {
  it('logs long frames after warm-up with their marks', () => {
    const p = new PerfMonitor(8);
    for (let i = 0; i < 5; i++) p.record(16);
    p.mark('spawned crates');
    p.record(80);
    expect(p.longFrames.length).toBe(1);
    expect(p.longFrames[0].marks).toEqual(['spawned crates']);
    expect(p.samples().length).toBe(6);
    expect(p.stats().max).toBe(80);
  });
  it('damps frame-rate independently', () => {
    let a = 0; for (let i = 0; i < 60; i++) a = damp(a, 1, 5, 1 / 60);
    let b = 0; for (let i = 0; i < 30; i++) b = damp(b, 1, 5, 1 / 30);
    expect(a).toBeCloseTo(b, 6);
    expect(wrapAngle(Math.PI * 3)).toBeCloseTo(-Math.PI);
    const r1 = rng(7), r2 = rng(7);
    expect([r1(), r1()]).toEqual([r2(), r2()]);
    expect(deadzone(0.1)).toBe(0);
    expect(deadzone(1)).toBe(1);
    expect(deadzone(-0.575, 0.15)).toBeCloseTo(-0.5);
  });
  it('crc32 and zip layout', () => {
    expect(crc32(new TextEncoder().encode('123456789'))).toBe(0xcbf43926);
    const z = zipBytes([{ name: 'a.txt', data: new TextEncoder().encode('hi') }]);
    const dv = new DataView(z.buffer);
    expect(dv.getUint32(0, true)).toBe(0x04034b50);
    expect(dv.getUint32(z.length - 22, true)).toBe(0x06054b50);
  });
});
