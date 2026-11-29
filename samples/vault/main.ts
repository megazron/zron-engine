// Sample 2: The Vault. A short platform and puzzle run through a dark vault: jumps, a moving bridge,
// a pressure plate that needs something heavy on it, a jump pad, a lift, and checkpoints that save.
import * as THREE from 'three';
import * as Z from '../../src/engine/index';
import { Transform, MeshRenderer, type Entity } from '../../src/engine/index';
import { Hud } from '../shared/hud';
import { block, light, script, sound, panels, stripes, planks } from '../shared/build';

const hud = new Hud('The Vault', 'Climb through the vault to the exit ring. The door in the hall only stays open while something heavy sits on its plate. Checkpoints save your progress.',
  '<kbd>WASD</kbd> move &nbsp; <kbd>Mouse</kbd> look &nbsp; <kbd>Space</kbd> jump (hold for higher) &nbsp; <kbd>Shift</kbd> run &nbsp; <kbd>R</kbd> back to checkpoint');

const quality = new URLSearchParams(location.search).get('q') ?? 'high';
const low = quality === 'low';
const app = await Z.createApp({
  canvas: document.getElementById('game') as HTMLCanvasElement,
  libPath: '../../zron-libs/',
  render: {
    toneMapping: 'agx',
    exposure: 1.15,
    environment: 'sky',
    envIntensity: 0.8,
    sky: { sun: [150, 40], zenith: '#04050b', horizon: '#1b2a4a', ground: '#030409', sunColor: '#9fc2ff', sunIntensity: 25, sunSize: 0.05 },
    bloom: { enabled: true, strength: 0.5, radius: 0.55, threshold: 0.95 },
    msaa: low ? 0 : 4,
    pixelRatio: low ? 0.75 : 1,
    ao: { enabled: quality === 'high', radius: 0.5, intensity: 1 },
    grade: { contrast: 1.1, saturation: 1.1, temperature: -0.3, tint: 0, vignette: 0.35, lift: 0.015 },
    fog: { enabled: true, color: '#0b1222', near: 25, far: 110 },
  },
});
Z.registerBuiltinScripts();
const w = app.world;
hud.progress(0.15, 'Building the vault');

const METAL = panels('#58606e', 4, '#2bb8ff');
const HAZARD = stripes();
const WOOD = planks('#9a6a3e', 21);

light(w, 'Moon', [10, 30, 10], { type: 'directional', color: '#a9c6ff', intensity: 1.6, castShadow: true, shadowSize: 60, rot: [-60, 40, 0] });
light(w, 'Ambient', [0, 10, 0], { type: 'hemisphere', color: '#5070b0', groundColor: '#141826', intensity: 1.1 });

type V3 = [number, number, number];
/** A platform: metal slab with glowing edge strips. `top` is the walkable height. */
const plat = (name: string, x: number, top: number, z: number, sx: number, sz: number, thick = 1, color = '#2bb8ff', extra: Parameters<typeof block>[4] = {}) => {
  const p = block(w, name, [x, top - thick / 2, z], [sx, thick, sz], { map: METAL, uv: [sx / 2, sz / 2], color: '#ffffff', rough: 0.45, metal: 0.6, ...extra });
  // edge strips are children, so they ride along with moving platforms; child space is the platform's unit box
  const ty = 0.5 + 0.02 / thick, sy = 0.06 / thick;
  const edges: [V3, V3][] = [[[0, ty, 0.5], [1, sy, 0.05 / sz]], [[0, ty, -0.5], [1, sy, 0.05 / sz]], [[0.5, ty, 0], [0.05 / sx, sy, 1]], [[-0.5, ty, 0], [0.05 / sx, sy, 1]]];
  for (const [pos, scl] of edges) block(w, 'Edge', pos, scl, { color: '#000', emissive: color, glow: 4, collider: false, shadow: false, parent: p });
  return p;
};

// ---------------- the route ----------------
plat('Start', 0, 0, 0, 8, 8);
plat('Step 1', 0, 0.6, -6.5, 3, 3);
plat('Step 2', 2.6, 1.2, -10, 3, 3);
plat('Step 3', 0, 1.8, -13.5, 3, 3);
plat('Landing', 0, 1.8, -19.5, 6, 6);
const bridge = plat('Moving bridge', 0, 1.8, -25, 3.2, 3.2, 0.4, '#ffc23d', { body: 'kinematic', tags: ['platform'] });
script(w, bridge, 'Mover', { offset: [0, 0, -9], period: 3.2, pause: 1.0 });
plat('Far landing', 0, 1.8, -39, 7, 6);
// the hall: plate, door, crate on a ledge
plat('Hall', 0, 1.8, -49, 16, 14);
block(w, 'Ledge', [5.5, 1.8 + 0.75, -46], [3.4, 1.5, 3.4], { map: METAL, uv: [2, 1], color: '#c8d0dc', rough: 0.5, metal: 0.5 });
block(w, 'Ledge step', [3.3, 1.8 + 0.4, -43.6], [1.4, 0.8, 1.4], { map: METAL, color: '#c8d0dc', rough: 0.5, metal: 0.5 });
const crate = block(w, 'Heavy crate', [5.5, 3.3 + 0.5, -46.4], [1, 1, 1], { map: WOOD, color: '#ffffff', rough: 0.8, body: 'dynamic', mass: 4, friction: 0.5 });
block(w, 'Pressure plate', [2.9, 1.83, -46.4], [1.8, 0.06, 1.8], { map: HAZARD, uv: [2, 2], color: '#ffffff', rough: 0.6, collider: false });
const plateGlow = block(w, 'Plate light', [2.9, 1.87, -46.4], [1.2, 0.02, 1.2], { color: '#000', emissive: '#ff6b3d', glow: 3, collider: false, shadow: false });
// door wall
for (const x of [-5.25, 5.25]) block(w, 'Wall', [x, 1.8 + 2.5, -56], [5.5, 5, 0.6], { map: METAL, uv: [3, 3], color: '#9aa3b2', rough: 0.5, metal: 0.6 });
block(w, 'Wall top', [0, 1.8 + 4.25, -56], [5, 1.5, 0.6], { map: METAL, color: '#9aa3b2', rough: 0.5, metal: 0.6 });
const door = block(w, 'Door', [0, 1.8 + 1.75, -56], [5, 3.5, 0.4], { map: HAZARD, uv: [3, 2], color: '#ffffff', rough: 0.5, metal: 0.3, body: 'kinematic' });
const doorY0 = 1.8 + 1.75;
// beyond the door: jump pad up, then a lift to the exit
plat('Corridor', 0, 1.8, -61, 6, 9);
// the pad sits right at the foot of the upper deck so walking onto it carries you up and over the edge (v3: from
// the middle of the corridor a straight-up launch landed back on the pad and looped)
const pad = block(w, 'Jump pad', [0, 1.86, -64.6], [1.8, 0.12, 1.8], { shape: 'cylinder', color: '#000', emissive: '#3dfa9a', glow: 1.2, collider: false, shadow: false });
plat('Upper deck', 0, 5.4, -68.5, 6, 5);
const lift = plat('Lift', 0, 5.4, -73.5, 3, 3, 0.4, '#3dfa9a', { body: 'kinematic', tags: ['platform'] });
script(w, lift, 'Mover', { offset: [0, 4.2, 0], period: 2.6, pause: 1.4 });
plat('Exit deck', 0, 9.6, -79.5, 7, 7);
const exitRing = block(w, 'Exit ring', [0, 11.4, -81], [3.2, 3.2, 3.2], { shape: 'torus', color: '#000', emissive: '#2bb8ff', glow: 6, collider: false, shadow: false });
script(w, exitRing, 'Spin', { speed: [0, 0, 40] });
light(w, 'Exit light', [0, 11.4, -80.5], { type: 'point', color: '#2bb8ff', intensity: 30, range: 14 });
sound(w, 'Exit hum', [0, 11.4, -81], 'hum', 0.3, 'ambience', 3);
sound(w, 'Vault air', [0, 6, -40], 'wind', 0.25, 'ambience', 30);

// scenery: distant rings and pillars for scale
for (let i = 0; i < 5; i++) {
  const r = block(w, 'Far ring', [(i % 2 ? 1 : -1) * (42 + i * 4), 10 + i * 2, -10 - i * 18], [18, 18, 18], { shape: 'torus', rot: [0, 90, 0], color: '#0c1020', emissive: '#2bb8ff', glow: 0.3, collider: false, shadow: false, metal: 0.9, rough: 0.3 });
  script(w, r, 'Spin', { speed: [0, 0, 6 + i * 2] });
}
for (let i = 0; i < 14; i++) {
  const x = (i % 2 ? 1 : -1) * (12 + (i * 7) % 9), z = -i * 6.5;
  block(w, 'Pillar', [x, -14 + (i % 3) * 2, z], [2.2, 30, 2.2], { map: METAL, uv: [1, 10], color: '#6a7384', rough: 0.5, metal: 0.6, collider: false });
}

// ---------------- checkpoints ----------------
const CPS: V3[] = [[0, 0, 2], [0, 1.8, -19.5], [0, 1.8, -40], [0, 1.8, -59.5], [0, 9.6, -78]];
const cpMarks: Entity[] = CPS.map((p, i) => {
  const m = block(w, 'Checkpoint', [p[0], p[1] + 0.03, p[2]], [1.6, 0.04, 1.6], { shape: 'cylinder', color: '#000', emissive: i === 0 ? '#3dfa9a' : '#2bb8ff', glow: 2.5, collider: false, shadow: false });
  return m;
});

// ---------------- player ----------------
const save = new Z.SaveSystem<{ checkpoint: number; time: number }>('zron-vault', 1);
const saved = (await save.load('run'))?.data;
let cp = saved?.checkpoint ?? 0;
const player = w.create('Player');
w.add(player, Transform, { position: [...CPS[cp]] as V3, rotation: [0, 180, 0] });
script(w, player, 'ThirdPerson', { glow: '#2bb8ff', camDistance: 5.5 });

// ---------------- logic ----------------
let elapsed = saved?.time ?? 0;
let done = false;
let doorOpen = 0;
const tp = () => app.scripts.instance(player)?.state.tp;
const setCp = (i: number) => {
  if (i <= cp && i !== 0) return;
  cp = i;
  for (let k = 0; k <= i; k++) w.get(cpMarks[k], MeshRenderer)!.emissive = '#3dfa9a';
  void save.save('run', { checkpoint: cp, time: elapsed });
  if (i > 0) {
    app.audio?.synth('chime', { volume: 0.4 });
    hud.message('Checkpoint', `progress saved (${i} of ${CPS.length - 1})`, 1.8);
  }
};
for (let k = 0; k <= cp; k++) w.get(cpMarks[k], MeshRenderer)!.emissive = '#3dfa9a';
const toCheckpoint = () => {
  const s = tp();
  if (!s) return;
  const p = CPS[cp];
  s.body.teleport(new THREE.Vector3(p[0], p[1] + 1, p[2]));
  s.speed = 0;
};
const titles = ['Climb the steps', 'Ride the moving bridge', 'Open the door: the plate needs something heavy', 'Use the jump pad and the lift', 'Step into the exit ring'];
hud.setTitle(titles[cp]);

const on = (e: Entity, x: number, z: number, hx: number, hz: number, y: number, dy = 0.9) => {
  const p = w.get(e, Transform)!.position;
  return Math.abs(p[0] - x) < hx && Math.abs(p[2] - z) < hz && p[1] > y - 0.2 && p[1] < y + dy;
};

app.onFrame.add((dt) => {
  if (!hud.started) return;
  if (!done) elapsed += dt;
  hud.setCounter(`${Math.floor(elapsed / 60)}:${(elapsed % 60).toFixed(1).padStart(4, '0')}<small>checkpoint ${cp} of ${CPS.length - 1}</small>`);
  const s = tp();
  if (!s) return;
  const pos = s.body.position;
  // checkpoints
  CPS.forEach((c, i) => {
    if (i > cp && Math.hypot(pos.x - c[0], pos.z - c[2]) < 2.2 && Math.abs(pos.y - 0.9 - c[1]) < 0.6) {
      setCp(i);
      hud.setTitle(titles[i]);
    }
  });
  // falling off: back to the last checkpoint
  if (pos.y < -6) {
    toCheckpoint();
    app.audio?.synth('error', { volume: 0.25 });
    hud.message('Back to the checkpoint', '', 1.2);
  }
  if (app.input.pressed('reset')) toCheckpoint();
  // the plate: the crate or the player
  const pressed = on(crate, 2.9, -46.4, 1.2, 1.2, 1.8, 1.2) || on(player, 2.9, -46.4, 0.95, 0.95, 1.8);
  w.get(plateGlow, MeshRenderer)!.emissive = pressed ? '#3dfa9a' : '#ff6b3d';
  const want = pressed ? 1 : 0;
  const before = doorOpen;
  doorOpen = Z.damp(doorOpen, want, pressed ? 4 : 2.2, dt);
  if (before < 0.05 && doorOpen >= 0.05) app.audio?.synth('door', { at: new THREE.Vector3(0, 3, -56), volume: 0.6 });
  w.get(door, Transform)!.position[1] = doorY0 + doorOpen * 3.6;
  // the jump pad
  if (Math.hypot(pos.x, pos.z + 64.6) < 0.95 && Math.abs(pos.y - 0.9 - 1.8) < 0.3 && s.body.velocity.y <= 0.5) {
    s.body.velocity.y = 13.5;
    s.body.airTime = 1;
    app.audio?.synth('jump', { pitch: 1.6, volume: 0.5 });
    w.get(pad, MeshRenderer)!.emissiveIntensity = 3; // was 6: with the camera close it washed the screen green
  }
  const pm = w.get(pad, MeshRenderer)!;
  pm.emissiveIntensity = Z.damp(pm.emissiveIntensity, 1.2, 4, dt);
  // the crate fell off the level: put it back on its ledge
  const ct = w.get(crate, Transform)!;
  if (ct.position[1] < -6) {
    ct.position = [5.5, 3.8, -46.4];
    w.changed(crate, Transform);
  }
  // the exit
  if (!done && pos.distanceTo(new THREE.Vector3(0, 11.0, -81)) < 2.2) {
    done = true;
    app.audio?.synth('win', { volume: 0.5 });
    hud.message('Vault cleared', `${Math.floor(elapsed / 60)}:${(elapsed % 60).toFixed(1).padStart(4, '0')}. Press R to start again`, 0);
    hud.setTitle('Cleared');
    void save.remove('run');
    app.input.rebind('reset', []);
    window.addEventListener('keydown', (e) => e.code === 'KeyR' && location.reload());
  }
});

// ---------------- prewarm and start ----------------
hud.progress(0.55, 'Compiling shaders');
const report = await app.prewarm();
hud.progress(1, 'Ready');
Z.addTouchControls(app.input, document.getElementById('stage')!);
hud.hint(saved ? `Continuing from checkpoint ${cp} (saved in this browser)` : 'Hold Space for a higher jump');
app.start();
app.timeScale = 0;
hud.ready();
hud.onStart = () => {
  app.timeScale = 1;
  app.audio?.unlock();
  app.renderer.canvas.requestPointerLock?.()?.catch?.(() => {});
};
(window as any).__zron = { ready: true, app, player, pos: () => [...w.get(player, Transform)!.position], ents: { bridge, lift, door, crate }, report, tp, checkpoint: () => cp, door: () => doorOpen, crate, setCheckpoint: (i: number) => { cp = i; toCheckpoint(); } };
