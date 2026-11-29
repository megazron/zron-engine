// Sample: AI and navigation. A walled yard baked into a navmesh. Click the ground to send the blue squad
// (crowd avoidance keeps them apart); red guards patrol and chase the squad leader when they see him;
// green critters flee; a sliding gate carves the mesh as it moves; a jump link crosses the gap to the
// raised deck. With no clicks for a while, the squad picks its own destinations (so it also runs by itself).
import * as THREE from 'three';
import * as Z from '../../src/engine/index';
import { Transform, MeshRenderer, type Entity } from '../../src/engine/index';
import { Hud } from '../shared/hud';
import { block, light, panels } from '../shared/build';

const hud = new Hud('AI and navigation', 'Click the ground to send the blue squad. Guards (red) patrol and chase the squad leader when they see him; critters (green) run away. The gate slides and the navmesh follows it.',
  '<kbd>Click</kbd> send the squad &nbsp; <kbd>N</kbd> show the navmesh &nbsp; <kbd>G</kbd> open or close the gate');

const app = await Z.createApp({
  canvas: document.getElementById('game') as HTMLCanvasElement,
  libPath: '../../zron-libs/',
  render: {
    toneMapping: 'agx', exposure: 1.1, environment: 'sky', envIntensity: 0.7,
    sky: { sun: [35, 50], zenith: '#0a1a14', horizon: '#284a3c', ground: '#07100c', sunColor: '#e8fff2', sunIntensity: 18, sunSize: 0.04 },
    bloom: { enabled: true, strength: 0.35, radius: 0.5, threshold: 0.92 },
    msaa: 4, ao: { enabled: false, radius: 0.5, intensity: 1 },
    grade: { contrast: 1.06, saturation: 1.05, temperature: 0, tint: 0, vignette: 0.3, lift: 0.01 },
    fog: { enabled: true, color: '#0b1712', near: 45, far: 110 },
  },
});
const w = app.world;
hud.progress(0.2, 'Building the yard');
const TILE = panels('#4a5650', 4, '#3dfa9a');
type V3 = [number, number, number];

light(w, 'Sun', [12, 30, 8], { type: 'directional', color: '#f2fff8', intensity: 2.2, castShadow: true, shadowSize: 60, rot: [-58, 30, 0] });
light(w, 'Sky', [0, 10, 0], { type: 'hemisphere', color: '#9fd8bf', groundColor: '#18241f', intensity: 0.9 });

// ---------------- the yard ----------------
block(w, 'Ground', [0, -0.5, 0], [44, 1, 32], { map: TILE, uv: [11, 8], color: '#ffffff', rough: 0.85 });
const wall = (name: string, p: V3, s: V3) => block(w, name, p, s, { color: '#26332d', rough: 0.6, emissive: '#3dfa9a', glow: 0.04 });
wall('North wall', [0, 1, -16], [44, 2, 0.6]);
wall('South wall', [0, 1, 16], [44, 2, 0.6]);
wall('West wall', [-22, 1, 0], [0.6, 2, 32]);
wall('East wall', [22, 1, 0], [0.6, 2, 32]);
// an inner maze of low walls
wall('Wall A', [-9.5, 1, -6], [11, 2, 0.6]);
wall('Wall A2', [1, 1, -6], [4, 2, 0.6]);
wall('Wall B', [-1.3, 1, 1], [0.6, 2, 14]);
wall('Wall C', [8, 1, 6], [12, 2, 0.6]);
wall('Wall D', [-13, 1, 7], [0.6, 2, 10]);
// the gate gap in wall A is closed by a sliding gate (a NavObstacle: it carves the mesh where it is)
const gate = block(w, 'Gate', [-2.5, 1, -6.6], [3, 1.6, 0.4], { color: '#ffc23d', emissive: '#ffc23d', glow: 0.25, body: 'kinematic' });
w.add(gate, Z.NavObstacle, { shape: 'box', size: [1, 1, 3], moveThreshold: 0.2 });
// the raised deck, only reachable over the jump link
block(w, 'Deck', [15, 0.6, -10], [10, 1.2, 8], { map: TILE, uv: [3, 2], color: '#cfd8d3', rough: 0.7 });
block(w, 'Deck rim', [15, 1.25, -14.2], [10, 0.1, 0.3], { color: '#000', emissive: '#2bb8ff', glow: 3, collider: false, shadow: false });
const link = w.create('Jump link');
w.add(link, Transform, { position: [8.2, 0, -10] });
w.add(link, Z.NavLink, { start: [0, 0, 0], end: [3.2, 1.2, 0], radius: 0.6, jumpHeight: 1.1 });
block(w, 'Link pad', [8.2, 0.02, -10], [1.2, 0.04, 1.2], { color: '#000', emissive: '#ffc23d', glow: 2, collider: false, shadow: false });
// a ramp up to a ledge on the west side (walkable slope)
block(w, 'Ramp', [-17, 0.55, -11], [4, 0.3, 7], { color: '#55645c', rot: [-9, 0, 0] });
block(w, 'Ledge', [-17, 0.6, -14.5], [4, 1.2, 2.4], { color: '#55645c' });

const surf = w.create('Navigation');
w.add(surf, Transform);
w.add(surf, Z.NavMeshSurface, { agentRadius: 0.4, cellSize: 0.2, maxClimb: 0.35, maxSlope: 40 });

// ---------------- agents ----------------
function agent(name: string, p: V3, color: string, glow: string, speed: number, tags: string[] = []) {
  const e = w.create(name);
  w.add(e, Transform, { position: p });
  w.add(e, Z.NavAgent, { speed, radius: 0.42, acceleration: 14 });
  const body = w.create('Body', e);
  w.add(body, Transform, { position: [0, 0.8, 0], scale: [0.7, 0.8, 0.7] });
  w.add(body, MeshRenderer, { shape: 'capsule', color, roughness: 0.45, metalness: 0.1 });
  const eye = w.create('Visor', e);
  w.add(eye, Transform, { position: [0, 1.25, 0.28], scale: [0.45, 0.12, 0.1] });
  w.add(eye, MeshRenderer, { shape: 'box', color: '#000', emissive: glow, emissiveIntensity: 4, castShadow: false });
  for (const t of tags) w.tag(e, t);
  return e;
}
const squad: Entity[] = [];
for (let i = 0; i < 8; i++) squad.push(agent(i ? `Squad ${i}` : 'Squad leader', [-18 + (i % 4) * 1.3, 0, 12 - Math.floor(i / 4) * 1.3], i ? '#2b6fa8' : '#2bb8ff', '#bfe9ff', i ? 4.2 : 4, i ? [] : ['player']));
const guards: Entity[] = [];
const guardRoutes: V3[][] = [[[-18, 0, -2], [-6, 0, -2], [-6, 0, -12], [-18, 0, -12]], [[4, 0, 2], [18, 0, 2], [18, 0, 12], [4, 0, 12]], [[12, 1.2, -8], [18, 1.2, -12]]];
guardRoutes.forEach((r, i) => {
  const g = agent(`Guard ${i + 1}`, r[0], '#b8442a', '#ff6b3d', 3.2, ['enemy']);
  w.add(g, Z.NavBrain, { behaviour: 'chase', waypoints: r, loop: 'loop', wait: 0.6, sight: 9, fov: 120, memory: 2.5, runMultiplier: 1.35 });
  guards.push(g);
});
const critters: Entity[] = [];
for (let i = 0; i < 6; i++) {
  const c = agent(`Critter ${i + 1}`, [6 + (i % 3) * 3, 0, -2 - Math.floor(i / 3) * 3], '#2fa86a', '#3dfa9a', 4.6);
  w.get(c, Z.NavAgent)!.radius = 0.32;
  const b = w.children(c)[0];
  w.get(b, Transform)!.scale = [0.5, 0.5, 0.5];
  w.get(b, Transform)!.position = [0, 0.5, 0];
  w.add(c, Z.NavBrain, { behaviour: 'flee', range: 6, wait: 1 });
  critters.push(c);
}

// camera: a fixed high view of the whole yard
const cam = w.create('Camera');
w.add(cam, Transform, { position: [0, 30, 25], rotation: [-50, 0, 0] });
w.add(cam, Z.Camera, { fov: 50, far: 200 });

// a target marker where the squad is going
const marker = w.create('Marker');
w.add(marker, Transform, { position: [0, -5, 0], scale: [1.2, 0.04, 1.2] });
w.add(marker, MeshRenderer, { shape: 'cylinder', color: '#000', emissive: '#2bb8ff', emissiveIntensity: 3, castShadow: false });

const nav = app.nav;
let lastClick = -10;
function sendSquad(p: THREE.Vector3) {
  // a loose ring around the point; each agent snaps its own slot to the mesh
  squad.forEach((e, i) => {
    const a = i === 0 ? 0 : ((i - 1) / (squad.length - 1)) * Math.PI * 2;
    const r = i === 0 ? 0 : 1.6;
    nav.setDestination(e, [p.x + Math.cos(a) * r, p.y, p.z + Math.sin(a) * r]);
  });
  const t = w.get(marker, Transform)!;
  t.position = [p.x, p.y + 0.03, p.z];
}
const canvas = app.renderer.canvas;
canvas.addEventListener('pointerdown', (ev) => {
  if (!hud.started) return;
  const r = canvas.getBoundingClientRect();
  const ray = new THREE.Raycaster();
  ray.setFromCamera(new THREE.Vector2(((ev.clientX - r.left) / r.width) * 2 - 1, -((ev.clientY - r.top) / r.height) * 2 + 1), app.renderer.camera);
  const hit = app.physics?.raycast(ray.ray.origin, ray.ray.direction, 200);
  if (!hit) return;
  const q = nav.closest(hit.point.toArray());
  if (!q) { hud.message('Not walkable', '', 1); return; }
  lastClick = w.time;
  sendSquad(new THREE.Vector3(...q));
});

let gateOpen = false, gateT = 0, debugOn = false, auto = 0;
const debug = new Z.NavDebug();
window.addEventListener('keydown', (e) => {
  if (e.code === 'KeyN') { debugOn = !debugOn; if (debugOn) app.renderer.scene.add(debug.group); else debug.group.removeFromParent(); }
  if (e.code === 'KeyG') { gateOpen = !gateOpen; gateT = 0; }
});
const DEST: V3[] = [[16, 1.2, -10], [-17, 1.2, -14.5], [12, 0, 10], [-10, 0, -12], [-18, 0, 12], [4, 0, -12]];
app.onFrame.add((dt) => {
  if (!hud.started) return;
  // the gate slides open and shut on its own every 6 s (or with G)
  gateT += dt;
  if (gateT > 6) { gateOpen = !gateOpen; gateT = 0; }
  const gt = w.get(gate, Transform)!;
  // closed: in the gap of wall A; open: slid along behind wall A2
  const want = gateOpen ? 0.6 : -2.5;
  gt.position = [gt.position[0] + Math.sign(want - gt.position[0]) * Math.min(Math.abs(want - gt.position[0]), dt * 2.5), 1, -6.6];
  // with no clicks the squad picks its own destinations
  if (w.time - lastClick > 9 && (squad.every((e) => nav.arrived(e)) || (auto += dt) > 14)) {
    auto = 0;
    lastClick = w.time - 1;
    const p = DEST[Math.floor(w.time / 9) % DEST.length];
    sendSquad(new THREE.Vector3(...p));
  }
  if (debugOn) debug.update(nav, w);
  const chasing = guards.filter((g) => w.get(g, Z.NavBrain)!.mode === 'chase').length;
  const fleeing = critters.filter((c) => w.get(c, Z.NavBrain)!.mode === 'flee').length;
  hud.setCounter(`${chasing} chasing<small>${fleeing} fleeing · ${nav.lastBake?.polygons ?? 0} polys · gate ${gateOpen ? 'open' : 'shut'}</small>`);
});

hud.progress(0.5, 'Baking the navmesh');
const report = await app.prewarm();
hud.progress(1, 'Ready');
app.start();
app.timeScale = 0;
hud.ready();
hud.hint('Click the ground to send the squad');
hud.onStart = () => { app.timeScale = 1; lastClick = w.time - 7; };
(window as any).__zron = { ready: true, app, report, nav, squad, guards, critters, gate, sendSquad: (p: V3) => sendSquad(new THREE.Vector3(...p)), toggleDebug: () => window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyN' })) };
