import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import {
  AnimGraphRuntime, weights1D, weights2D, validateGraph, AnimGraphPlayer, withRootTravel, poseClip, createRobot,
  World, Transform, AnimGraphComponent, AnimGraphSystem, type AnimGraph,
} from '../../src/engine/index';

const LEN: Record<string, number> = { idle: 3, walk: 1, run: 0.66, jump: 0.5, fall: 1, wave: 1 };
const lengths = (c: string) => LEN[c] ?? 1;

function locomotion(): AnimGraph {
  return {
    format: 'zron-anim-graph', version: 1,
    params: [{ name: 'speed', type: 'float', default: 0 }, { name: 'grounded', type: 'bool', default: true }, { name: 'jump', type: 'trigger' }, { name: 'mode', type: 'int', default: 0 }],
    layers: [{
      name: 'Base', weight: 1, blend: 'override', entry: 'Move',
      states: [
        { name: 'Move', motion: { type: 'blend1d', param: 'speed', points: [{ clip: 'idle', at: 0 }, { clip: 'walk', at: 1.6 }, { clip: 'run', at: 4.5 }] }, events: [{ time: 0.25, name: 'step' }, { time: 0.75, name: 'step' }] },
        { name: 'Jump', motion: { type: 'clip', clip: 'jump' }, loop: false },
        { name: 'Fall', motion: { type: 'clip', clip: 'fall' } },
      ],
      transitions: [
        { from: 'Move', to: 'Jump', conditions: [{ param: 'jump', op: 'trigger' }], duration: 0.1 },
        { from: 'Jump', to: 'Fall', conditions: [], exitTime: 1, duration: 0.15 },
        { from: 'Fall', to: 'Move', conditions: [{ param: 'grounded', op: 'true' }], duration: 0.2 },
        { from: '*', to: 'Fall', conditions: [{ param: 'grounded', op: 'false' }, { param: 'mode', op: 'eq', value: 2 }], duration: 0.1 },
      ],
    }],
  };
}

describe('blend weights', () => {
  it('1D: neighbours share the weight, unsorted points work', () => {
    expect(weights1D([{ at: 2 }, { at: 0 }, { at: 6 }], 1)).toEqual([0.5, 0.5, 0]);
    expect(weights1D([{ at: 0 }, { at: 2 }], 9)).toEqual([0, 1]);
  });
  it('2D: exact at the points, sums to 1, smooth in between', () => {
    const pts = [{ x: 0, y: 0 }, { x: 0, y: 1 }, { x: 1, y: 0 }, { x: -1, y: 0 }, { x: 0, y: -1 }];
    pts.forEach((p, i) => {
      const w = weights2D(pts, p.x, p.y);
      expect(w[i]).toBeCloseTo(1, 5);
    });
    for (let a = 0; a < 6.3; a += 0.4) {
      const w = weights2D(pts, Math.cos(a) * 0.6, Math.sin(a) * 0.6);
      expect(w.reduce((s, x) => s + x, 0)).toBeCloseTo(1, 6);
      w.forEach((x) => expect(x).toBeGreaterThanOrEqual(0));
    }
    const mid = weights2D(pts, 0.5, 0);
    expect(mid[0]).toBeCloseTo(0.5, 5);
    expect(mid[2]).toBeCloseTo(0.5, 5);
  });
});

describe('state machine runtime', () => {
  it('starts in the entry state and blends by parameter', () => {
    const rt = new AnimGraphRuntime(locomotion(), lengths);
    expect(rt.stateOf()).toBe('Move');
    rt.set('speed', 3.05);
    rt.update(0.016);
    const clips = rt.pose()[0].clips;
    const w = Object.fromEntries(clips.map((c) => [c.clip, c.weight]));
    expect(w.walk).toBeCloseTo(0.5, 2);
    expect(w.run).toBeCloseTo(0.5, 2);
    // phase sync: both clips at the same normalised time
    const [a, b] = clips;
    expect(a.time / lengths(a.clip)).toBeCloseTo(b.time / lengths(b.clip), 5);
  });
  it('a trigger fires one transition and is consumed', () => {
    const rt = new AnimGraphRuntime(locomotion(), lengths);
    rt.trigger('jump');
    rt.update(0.016);
    expect(rt.stateOf()).toBe('Jump');
    expect(rt.get('jump')).toBe(0);
    expect(rt.inTransition()).toBe(true);
    rt.update(0.2);
    expect(rt.inTransition()).toBe(false);
  });
  it('exit time waits for the clip, then conditions bring it back', () => {
    const rt = new AnimGraphRuntime(locomotion(), lengths);
    rt.trigger('jump');
    rt.update(0.016);
    rt.set('grounded', false);
    let t = 0;
    while (rt.stateOf() === 'Jump' && t < 2) { rt.update(0.016); t += 0.016; }
    expect(rt.stateOf()).toBe('Fall');
    expect(t).toBeGreaterThan(0.4);
    expect(t).toBeLessThan(0.6);
    for (let i = 0; i < 20; i++) rt.update(0.016);
    rt.set('grounded', true);
    for (let i = 0; i < 30; i++) rt.update(0.016);
    expect(rt.stateOf()).toBe('Move');
  });
  it('any-state transitions use int conditions and do not re-enter', () => {
    const rt = new AnimGraphRuntime(locomotion(), lengths);
    rt.set('grounded', false);
    rt.set('mode', 2.4); // int params round
    expect(rt.get('mode')).toBe(2);
    rt.update(0.016);
    expect(rt.stateOf()).toBe('Fall');
    for (let i = 0; i < 20; i++) { rt.update(0.016); expect(rt.stateOf()).toBe('Fall'); }
  });
  it('cross-fade weights go from source to target and sum to 1', () => {
    const rt = new AnimGraphRuntime(locomotion(), lengths);
    rt.trigger('jump');
    rt.update(0.016);
    rt.update(0.034);
    const clips = rt.pose()[0].clips;
    const total = clips.reduce((s, c) => s + c.weight, 0);
    expect(total).toBeCloseTo(1, 5);
    expect(clips.find((c) => c.clip === 'jump')!.weight).toBeGreaterThan(0.2);
  });
  it('events fire each time the cycle passes them', () => {
    const rt = new AnimGraphRuntime(locomotion(), lengths);
    rt.set('speed', 1.6); // walk, 1 s cycle
    let steps = 0;
    for (let i = 0; i < 125; i++) { rt.update(0.016); steps += rt.events.filter((e) => e.name === 'step').length; }
    expect(steps).toBe(4); // 2 s = 2 cycles x 2 steps
  });
  it('validation finds broken references', () => {
    const g = locomotion();
    g.layers[0].transitions.push({ from: 'Nowhere', to: 'Move', conditions: [{ param: 'nope', op: 'true' }], duration: 0.1 });
    const errs = validateGraph(g, ['idle', 'walk', 'jump', 'fall']);
    expect(errs.some((e) => e.includes('Nowhere'))).toBe(true);
    expect(errs.some((e) => e.includes('nope'))).toBe(true);
    expect(errs.some((e) => e.includes('"run" not found'))).toBe(true);
    expect(validateGraph(locomotion(), ['idle', 'walk', 'run', 'jump', 'fall'])).toEqual([]);
  });
});

describe('three.js player', () => {
  const wave = () => poseClip('wave', 1, (t) => ({ 'upperArm.R': [-150, 0, -20 + Math.sin(t * Math.PI * 2) * 25], 'lowerArm.R': [-30, 0, 0] }));
  it('drives the robot: weights, masked override layer, root motion', () => {
    const robot = createRobot();
    const walk = withRootTravel(robot.clips.find((c) => c.name === 'walk')!, 'hips', 1.4);
    const clips = [...robot.clips.filter((c) => c.name !== 'walk'), walk, wave()];
    const g = locomotion();
    g.rootMotion = { bone: 'hips', enabled: true };
    g.layers.push({ name: 'Wave', weight: 1, blend: 'override', mask: ['upperArm.R'], entry: 'Wave', states: [{ name: 'Wave', motion: { type: 'clip', clip: 'wave' } }], transitions: [] });
    const p = new AnimGraphPlayer(robot.root, clips, g);
    p.set('speed', 1.6);
    let z = 0;
    for (let i = 0; i < 62; i++) { p.update(1 / 60); z += p.rootDelta.z; }
    // one walk cycle travels 1.4 m and the mesh itself stays in place
    expect(z).toBeCloseTo(1.4 * (62 / 60), 1);
    expect(Math.abs(p.bone('hips')!.position.z)).toBeLessThan(1e-3);
    // the right arm follows the wave layer (raised), the left arm the walk
    const armR = new THREE.Euler().setFromQuaternion(p.bone('upperArm.R')!.quaternion);
    expect(armR.x).toBeLessThan(-1.5);
    const armL = new THREE.Euler().setFromQuaternion(p.bone('upperArm.L')!.quaternion);
    expect(Math.abs(armL.x)).toBeLessThan(0.8);
    // dropping the layer weight hands the arm back to the base layer
    p.runtime.setLayerWeight(1, 0);
    p.update(1 / 60);
    expect(new THREE.Euler().setFromQuaternion(p.bone('upperArm.R')!.quaternion).x).toBeGreaterThan(-0.8);
  });
  it('IK pulls a hand to a target', () => {
    const robot = createRobot();
    const g = locomotion();
    g.ik = [{ name: 'handR', upper: 'upperArm.R', lower: 'lowerArm.R', end: 'hand.R' }];
    const p = new AnimGraphPlayer(robot.root, robot.clips, g);
    robot.root.updateMatrixWorld(true);
    const target = new THREE.Vector3(-0.45, 1.25, 0.3);
    p.setIKTarget('handR', target);
    p.update(1 / 60);
    robot.root.updateMatrixWorld(true);
    expect(p.bone('hand.R')!.getWorldPosition(new THREE.Vector3()).distanceTo(target)).toBeLessThan(0.02);
  });
  it('the ECS system attaches, emits events and applies root motion to the Transform', () => {
    const w = new World();
    const sys = new AnimGraphSystem();
    w.services.set('animgraph', sys);
    w.addSystem(sys);
    const robot = createRobot();
    const walk = withRootTravel(robot.clips.find((c) => c.name === 'walk')!, 'hips', 1.4);
    const g = locomotion();
    g.rootMotion = { bone: 'hips', enabled: true };
    const e = w.create('Robot');
    w.add(e, Transform, { position: [0, 0, 0] });
    w.add(e, AnimGraphComponent, { graph: g, params: { speed: 1.6 } });
    sys.attach(w, e, robot.root, [...robot.clips.filter((c) => c.name !== 'walk'), walk]);
    let steps = 0;
    w.on('anim:event', (ev: any) => { if (ev.name === 'step') steps++; });
    for (let i = 0; i < 60; i++) w.runPhase('late', 1 / 60);
    expect(steps).toBe(2);
    expect(w.get(e, Transform)!.position[2]).toBeGreaterThan(1.2);
  });
});
