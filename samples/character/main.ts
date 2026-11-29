// Sample: character animation. The built-in robot driven by an animation graph: idle, walk and run in a
// 1D blend tree by speed (walk and run carry root motion, so the feet do not slide), jump and fall states
// with exit times, an upper-body wave layer (override, masked to the right arm), an additive lean layer,
// footstep events that kick up dust, and hand IK that reaches for a floating orb. It plays itself until you
// take over with the keys.
import * as THREE from 'three';
import * as Z from '../../src/engine/index';
import { Transform, type AnimGraph } from '../../src/engine/index';
import { Hud } from '../shared/hud';
import { block, light, panels } from '../shared/build';

const hud = new Hud('Character animation', 'A state machine with blend trees, layers, events, root motion and IK on the built-in robot. It plays a short demo by itself; the keys take over.',
  '<kbd>W</kbd> walk (<kbd>Shift</kbd> run) &nbsp; <kbd>A</kbd>/<kbd>D</kbd> turn &nbsp; <kbd>Space</kbd> jump &nbsp; <kbd>E</kbd> wave &nbsp; <kbd>Q</kbd> reach for the orb');

const app = await Z.createApp({
  canvas: document.getElementById('game') as HTMLCanvasElement,
  libPath: '../../zron-libs/',
  render: {
    toneMapping: 'agx', exposure: 1.1, environment: 'sky', envIntensity: 0.8,
    sky: { sun: [40, 35], zenith: '#08130f', horizon: '#2c4a3e', ground: '#060b09', sunColor: '#eafff4', sunIntensity: 16, sunSize: 0.04 },
    bloom: { enabled: true, strength: 0.35, radius: 0.5, threshold: 0.92 },
    msaa: 4, ao: { enabled: true, radius: 0.4, intensity: 1 },
    grade: { contrast: 1.06, saturation: 1.05, temperature: 0, tint: 0, vignette: 0.3, lift: 0.01 },
    fog: { enabled: true, color: '#0a1511', near: 30, far: 90 },
  },
});
const w = app.world;
hud.progress(0.2, 'Building the robot');
const TILE = panels('#3a4640', 4, '#3dfa9a');
light(w, 'Sun', [8, 20, 6], { type: 'directional', color: '#f2fff8', intensity: 2.4, castShadow: true, shadowSize: 30, rot: [-55, 35, 0] });
light(w, 'Sky', [0, 10, 0], { type: 'hemisphere', color: '#a6dcc4', groundColor: '#151f1b', intensity: 0.8 });
block(w, 'Floor', [0, -0.5, 0], [60, 1, 60], { map: TILE, uv: [15, 15], color: '#ffffff', rough: 0.8 });

// ---------------- clips ----------------
const robot = Z.createRobot({ glow: '#3dfa9a' });
const base = robot.clips;
const clip = (n: string) => base.find((c) => c.name === n)!;
// walk and run with forward root travel (1 m per walk cycle at 1.6 m/s, 2.9 m per run cycle at 4.4 m/s)
const walk = Z.withRootTravel(clip('walk'), 'hips', 1.6);
const run = Z.withRootTravel(clip('run'), 'hips', 0.66 * 4.4);
const wave = Z.poseClip('wave', 1.2, (t) => ({ 'upperArm.R': [-160, 0, -25 + Math.sin(t * Math.PI * 2) * 22], 'lowerArm.R': [-25 - Math.sin(t * Math.PI * 2) * 15, 0, 0], 'hand.R': [0, 0, Math.sin(t * Math.PI * 4) * 10] }));
// additive lean: rotate the spine and chest forward; added on top of whatever plays
const lean = Z.poseClip('lean', 1, () => ({ spine: [9, 0, 0], chest: [6, 0, 0], head: [-8, 0, 0] }));
const clips = [clip('idle'), walk, run, clip('jump'), clip('fall'), wave, lean];

const graph: AnimGraph = {
  format: 'zron-anim-graph', version: 1,
  params: [
    { name: 'speed', type: 'float', default: 0 },
    { name: 'grounded', type: 'bool', default: true },
    { name: 'jump', type: 'trigger' },
    { name: 'wave', type: 'bool', default: false },
  ],
  rootMotion: { bone: 'hips', enabled: true },
  ik: [{ name: 'reach', upper: 'upperArm.L', lower: 'lowerArm.L', end: 'hand.L', pole: [1, 0, -1] }],
  layers: [
    {
      name: 'Base', weight: 1, blend: 'override', entry: 'Move',
      states: [
        { name: 'Move', pos: [0, 0], motion: { type: 'blend1d', param: 'speed', points: [{ clip: 'idle', at: 0 }, { clip: 'walk', at: 1.6 }, { clip: 'run', at: 4.4 }] }, events: [{ time: 0.02, name: 'step' }, { time: 0.52, name: 'step' }] },
        { name: 'Jump', pos: [260, -90], motion: { type: 'clip', clip: 'jump' }, loop: false, speed: 1.2 },
        { name: 'Fall', pos: [260, 90], motion: { type: 'clip', clip: 'fall' } },
      ],
      transitions: [
        { from: 'Move', to: 'Jump', conditions: [{ param: 'jump', op: 'trigger' }], duration: 0.1 },
        { from: 'Jump', to: 'Fall', conditions: [], exitTime: 1, duration: 0.15 },
        { from: 'Fall', to: 'Move', conditions: [{ param: 'grounded', op: 'true' }], duration: 0.18 },
      ],
    },
    {
      name: 'Wave', weight: 1, blend: 'override', mask: ['upperArm.R'], entry: 'Off',
      states: [
        { name: 'Off', pos: [0, 0], motion: { type: 'clip', clip: 'idle' } },
        { name: 'Waving', pos: [240, 0], motion: { type: 'clip', clip: 'wave' } },
      ],
      transitions: [
        { from: 'Off', to: 'Waving', conditions: [{ param: 'wave', op: 'true' }], duration: 0.25 },
        { from: 'Waving', to: 'Off', conditions: [{ param: 'wave', op: 'false' }], duration: 0.3 },
      ],
    },
    { name: 'Lean', weight: 0, blend: 'additive', entry: 'Lean', states: [{ name: 'Lean', pos: [0, 0], motion: { type: 'clip', clip: 'lean' } }], transitions: [] },
  ],
};

const hero = w.create('Robot');
w.add(hero, Transform, { position: [0, 0, 0] });
w.add(hero, Z.AnimGraphComponent, { graph });
w.runPhase('late', 0); // makes the entity's three.js node
app.sync.object(hero)!.add(robot.root);
robot.root.traverse((o: any) => { if (o.isMesh) o.castShadow = true; });
const player = app.animGraphs.attach(w, hero, robot.root, clips)!;
// the wave layer's "Off" state plays idle on the arm; its layer weight fades it in and out, so Off adds nothing
player.runtime.setLayerWeight(1, 0);

// footstep dust from clip events
Z.warmEffect('embers');
const dust: Partial<Z.EffectDef> = {
  name: 'Dust', duration: 0.2, loop: false, rate: 0, bursts: [{ time: 0, count: 8 }], maxParticles: 40,
  shape: { type: 'circle', radius: 0.12, radial: true }, life: [0.4, 0.7], speed: [0.4, 0.9], size: [0.12, 0.22], rotation: [0, 360], spin: [-60, 60],
  sizeOverLife: { keys: [{ t: 0, v: 0.5 }, { t: 1, v: 1.6 }] },
  color: { colors: [{ t: 0, c: '#9fb3a8' }], alpha: [{ t: 0, v: 0.45 }, { t: 1, v: 0 }] },
  gravity: -0.05, drag: 2.5, render: { blend: 'alpha', look: 'smoke', sheet: { cols: 2, rows: 2, mode: 'life', randomStart: true }, intensity: 1 },
};
Z.warmEffect(dust);
let steps = 0;
player.on((ev) => {
  if (ev.name !== 'step' || Math.abs(player.get('speed')) < 0.5) return;
  steps++;
  const t = w.get(hero, Transform)!;
  Z.spawnEffect(w, dust, [t.position[0], 0.03, t.position[2]]);
});

// the orb the left hand can reach for
const orb = block(w, 'Orb', [0, 1.45, 0], [0.22, 0.22, 0.22], { shape: 'sphere', color: '#000', emissive: '#2bb8ff', glow: 5, collider: false, shadow: false });
const orbFx = w.create('Orb glow');
w.add(orbFx, Transform, { position: [0, 1.45, 0] });
w.add(orbFx, Z.ParticleEmitter, { preset: 'custom', effect: { ...Z.effectPreset('magic'), rate: 25, shape: { type: 'sphere', radius: 0.15 }, trail: undefined, orbit: 0, attract: 0, speed: [0.05, 0.2] } });

const cam = w.create('Camera');
w.add(cam, Transform, { position: [0, 2.2, 6] });
w.add(cam, Z.Camera, { fov: 45, far: 150 });

// ---------------- control ----------------
const keys = new Set<string>();
let manual = false;
window.addEventListener('keydown', (e) => { keys.add(e.code); if (['KeyW', 'KeyA', 'KeyD', 'Space', 'KeyE', 'KeyQ'].includes(e.code) && hud.started) manual = true; if (e.code === 'Space') jump(); if (e.code === 'KeyE') player.set('wave', !player.get('wave')); });
window.addEventListener('keyup', (e) => keys.delete(e.code));
let vy = 0, y = 0, airborne = false, reach = 0, waveW = 0;
function jump() {
  if (airborne || !hud.started) return;
  player.trigger('jump');
  vy = 5.2; airborne = true;
  player.set('grounded', false);
}
// the demo: a timeline of what the robot does until a key is pressed
const DEMO: [number, (t: number) => void][] = [
  [3, () => player.set('speed', 0)],
  [4, () => player.set('speed', 1.6)],
  [3, () => player.set('speed', 4.4)],
  [0.1, () => jump()],
  [3, () => player.set('speed', 4.4)],
  [2.5, () => player.set('speed', 1.2)],
  [4, () => { player.set('speed', 0); player.set('wave', true); }],
  [4, () => { player.set('wave', false); reach = 1; }],
];
let demoT = 0, yaw = 0, speed = 0;
const orbPos = new THREE.Vector3();
app.onFrame.add((dt) => {
  if (!hud.started) return;
  const t = w.get(hero, Transform)!;
  if (!manual) {
    demoT += dt;
    let acc = 0, total = DEMO.reduce((s, d) => s + d[0], 0);
    const k = demoT % total;
    let step = DEMO[0];
    for (const d of DEMO) { if (k < acc + d[0]) { step = d; break; } acc += d[0]; }
    if (step[0] === 0.1) { if (!airborne && k - acc < dt * 1.5) step[1](k); } else step[1](k);
    if (step !== DEMO[7]) reach = 0;
    // turn in a slow circle while moving so the robot stays in the middle
    if (player.get('speed') > 0.1) yaw += dt * (player.get('speed') > 3 ? 0.55 : 0.4);
  } else {
    const want = keys.has('KeyW') ? (keys.has('ShiftLeft') || keys.has('ShiftRight') ? 4.4 : 1.6) : 0;
    speed += (want - speed) * (1 - Math.exp(-dt * 6));
    player.set('speed', Math.max(0, speed));
    if (keys.has('KeyA')) yaw += dt * 2.2;
    if (keys.has('KeyD')) yaw -= dt * 2.2;
    reach = keys.has('KeyQ') ? 1 : 0;
  }
  t.rotation = [0, (yaw * 180) / Math.PI, 0];
  // jump arc (the clips are in place vertically; the script owns height)
  if (airborne) {
    vy -= 13 * dt; y += vy * dt;
    if (y <= 0 && vy < 0) { y = 0; airborne = false; player.set('grounded', true); }
  }
  t.position = [t.position[0], y, t.position[2]];
  // lean into speed (additive layer weight)
  player.runtime.setLayerWeight(2, Math.min(1, player.get('speed') / 4.4));
  // wave layer weight follows the state (fade in and out)
  waveW += ((player.get('wave') ? 1 : 0) - waveW) * (1 - Math.exp(-dt * 6));
  player.runtime.setLayerWeight(1, waveW);
  // the orb floats in front-left of the robot; IK reaches for it while Q (or the demo) asks
  const fwd = new THREE.Vector3(Math.sin(yaw), 0, Math.cos(yaw)), left = new THREE.Vector3(Math.cos(yaw), 0, -Math.sin(yaw));
  orbPos.set(t.position[0], 1.25 + y + Math.sin(w.time * 2) * 0.05, t.position[2]).addScaledVector(fwd, 0.42).addScaledVector(left, 0.38);
  w.get(orb, Transform)!.position = orbPos.toArray();
  w.get(orbFx, Transform)!.position = orbPos.toArray();
  player.setIKTarget('reach', reach ? orbPos : null, reach);
  // camera follows
  const ct = w.get(cam, Transform)!;
  const cp = new THREE.Vector3(t.position[0] + Math.sin(yaw + 0.7) * 5.5, 2.3, t.position[2] + Math.cos(yaw + 0.7) * 5.5);
  const cur = new THREE.Vector3(...ct.position).lerp(cp, 1 - Math.exp(-dt * 2));
  ct.position = cur.toArray();
  const m = new THREE.Matrix4().lookAt(cur, new THREE.Vector3(t.position[0], 1 + y * 0.5, t.position[2]), new THREE.Vector3(0, 1, 0));
  const e = new THREE.Euler().setFromRotationMatrix(m);
  ct.rotation = [(e.x * 180) / Math.PI, (e.y * 180) / Math.PI, (e.z * 180) / Math.PI];
  const rt = player.runtime;
  hud.setTitle(`${rt.stateOf(0)}${rt.inTransition(0) ? ' (blending)' : ''}`);
  hud.setCounter(`${player.get('speed').toFixed(1)} m/s<small>${steps} steps · wave ${waveW.toFixed(2)} · lean ${rt.layers[2].weight.toFixed(2)}${reach ? ' · reaching' : ''}${manual ? '' : ' · demo'}</small>`);
});

hud.progress(0.55, 'Compiling shaders');
const report = await app.prewarm();
hud.progress(1, 'Ready');
app.start();
app.timeScale = 0;
hud.ready();
hud.onStart = () => { app.timeScale = 1; };
(window as any).__zron = { ready: true, app, report, player, hero, steps: () => steps, manual: (on: boolean) => (manual = on) };
