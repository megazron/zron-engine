// Sample: Material Gallery. Every starter material from the material editor on a ring of plinths, plus
// three instances of one material with different parameter overrides (one shader program, three looks).
// Drag to orbit, wheel to zoom, 1-9 to jump to a plinth, Space to pause the turntable.
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import * as Z from '../../src/engine/index';
import { Transform, MeshRenderer } from '../../src/engine/index';
import { Hud } from '../shared/hud';
import { block, light, stoneTiles } from '../shared/build';

const hud = new Hud('Material Gallery', 'The starter materials from the node-graph material editor. Each one is a graph you can open, change and copy in the editor.',
  '<kbd>Drag</kbd> orbit &nbsp; <kbd>Wheel</kbd> zoom &nbsp; <kbd>1</kbd>-<kbd>9</kbd> visit a plinth &nbsp; <kbd>Space</kbd> pause turntable &nbsp; <kbd>F3</kbd> perf');
const q = new URLSearchParams(location.search);
const low = q.get('q') === 'low';
const app = await Z.createApp({
  canvas: document.getElementById('game') as HTMLCanvasElement,
  libPath: '../../zron-libs/',
  physics: false,
  render: {
    toneMapping: 'agx', exposure: 1, environment: 'sky', envIntensity: 0.9,
    sky: { sun: [210, 32], zenith: '#16213a', horizon: '#3a4660', ground: '#141820', sunColor: '#ffe6c4', sunIntensity: 30 },
    bloom: { enabled: true, strength: 0.55, radius: 0.55, threshold: 0.9 },
    msaa: low ? 0 : 4, pixelRatio: low ? 0.75 : 1,
    grade: { contrast: 1.06, saturation: 1.05, temperature: 0, tint: 0, vignette: 0.3, lift: 0 },
    shadowMapSize: 2048,
  },
});
Z.registerBuiltinScripts();
const w = app.world;
hud.progress(0.2, 'Setting out the plinths');

block(w, 'Floor', [0, -0.1, 0], [60, 0.2, 60], { map: stoneTiles('#3a4048', 21), uv: [14, 14], rough: 0.7, color: '#ffffff', collider: false });
const sun = light(w, 'Sun', [8, 14, 6], { type: 'directional', color: '#ffe8cc', intensity: 2.6, castShadow: true, shadowSize: 34, rot: [-55, 35, 0] });
light(w, 'Fill', [0, 10, 0], { type: 'hemisphere', color: '#8fb0ff', groundColor: '#2a2420', intensity: 0.45 });

type Item = { name: string; shape: string; params?: Record<string, unknown>; label?: string; scale?: number };
const ITEMS: Item[] = [
  { name: 'Hologram', shape: 'capsule' },
  { name: 'Lava', shape: 'sphere' },
  { name: 'Glass', shape: 'sphere' },
  { name: 'Stylised water', shape: 'plane', scale: 2.6 },
  { name: 'Foliage', shape: 'cone' },
  { name: 'Toon ramp', shape: 'torus' },
  { name: 'Painterly', shape: 'sphere' },
  { name: 'Dissolve', shape: 'sphere', params: { animate: 1 }, label: 'Dissolve (animated)' },
  { name: 'Dissolve', shape: 'box', params: { animate: 0, amount: 0.35, edge_colour: '#ffc23d', base: '#6b7480' }, label: 'Dissolve instance: 35 %, amber edge' },
  { name: 'Dissolve', shape: 'box', params: { animate: 0, amount: 0.62, edge_colour: '#2bb8ff', base: '#c8ccd4' }, label: 'Dissolve instance: 62 %, ion edge' },
];
const R = 9;
const spots: THREE.Vector3[] = [];
const labels: { el: HTMLElement; at: THREE.Vector3 }[] = [];
const labelCss = 'position:fixed;transform:translate(-50%,-100%);font:600 12px system-ui;letter-spacing:.06em;color:#dfffee;background:rgba(7,12,10,.62);border:1px solid rgba(61,250,154,.28);padding:3px 9px;border-radius:12px;pointer-events:none;white-space:nowrap;z-index:4;backdrop-filter:blur(6px)';
ITEMS.forEach((it, i) => {
  const a = (i / ITEMS.length) * Math.PI * 2;
  const x = Math.sin(a) * R, z = Math.cos(a) * R;
  block(w, 'Plinth ' + (i + 1), [x, 0.5, z], [1.8, 1, 1.8], { color: '#1b2026', rough: 0.5, metal: 0.2, collider: false });
  const e = w.create(it.label ?? it.name);
  const s = it.scale ?? 1.5;
  const y = it.shape === 'plane' ? 1.02 : 1 + s * 0.55;
  w.add(e, Transform, { position: [x, y, z], scale: it.shape === 'plane' ? [s * 0.68, 1, s * 0.68] : [s, s, s], rotation: [0, (a * 180) / Math.PI, 0] });
  w.add(e, MeshRenderer, { shape: it.shape as any, castShadow: it.name !== 'Hologram' && it.name !== 'Glass' });
  w.add(e, Z.GraphMaterial, { material: it.name, params: it.params ?? {} });
  spots.push(new THREE.Vector3(x, y, z));
  const el = document.createElement('div');
  el.style.cssText = labelCss;
  el.textContent = `${i + 1}  ${it.label ?? it.name}`;
  document.body.append(el);
  labels.push({ el, at: new THREE.Vector3(x, y + s * 0.75 + 0.35, z) });
});
// a lava pool in the middle, water around it would fight; one big lava disc reads well from every side
const pool = w.create('Lava pool');
w.add(pool, Transform, { position: [0, 0.02, 0], scale: [5, 1, 5] });
w.add(pool, MeshRenderer, { shape: 'cylinder', castShadow: false });
w.get(pool, Transform)!.scale = [5, 0.05, 5];
w.add(pool, Z.GraphMaterial, { material: 'Lava', params: { glow: 4 } });

// camera: the editor-style orbit, with a slow turntable
const camera = new THREE.PerspectiveCamera(50, 1, 0.1, 400);
camera.position.set(0, 7, 19);
app.renderer.setCamera(camera);
app.sync.useSceneCamera = false;
const orbit = new OrbitControls(camera, app.renderer.canvas as HTMLCanvasElement);
orbit.target.set(0, 1.6, 0);
orbit.enableDamping = true;
orbit.maxPolarAngle = Math.PI * 0.48;
orbit.minDistance = 2.5;
orbit.maxDistance = 40;
let spin = true;
let focus: THREE.Vector3 | null = null;
window.addEventListener('keydown', (e) => {
  if (e.code === 'Space') spin = !spin;
  const n = Number(e.key);
  if (n >= 1 && n <= 9) visit(n - 1);
  if (e.key === '0') visit(9);
});
function visit(i: number) {
  const p = spots[i];
  if (!p) return;
  spin = false;
  focus = p.clone();
}
const tmp = new THREE.Vector3();
app.onFrame.add((dt) => {
  if (spin) {
    const off = camera.position.clone().sub(orbit.target);
    off.applyAxisAngle(new THREE.Vector3(0, 1, 0), dt * 0.12);
    camera.position.copy(orbit.target).add(off);
  }
  if (focus) {
    const dir = focus.clone().setY(0).normalize();
    const want = focus.clone().add(dir.multiplyScalar(4.2)).setY(focus.y + 1.2);
    camera.position.lerp(want, Math.min(1, dt * 3));
    orbit.target.lerp(focus, Math.min(1, dt * 3));
    if (camera.position.distanceTo(want) < 0.05) focus = null;
  }
  orbit.update();
  const W = innerWidth, H = innerHeight;
  for (const L of labels) {
    tmp.copy(L.at).project(camera);
    const vis = tmp.z < 1 && Math.abs(tmp.x) < 1.1 && Math.abs(tmp.y) < 1.1;
    L.el.style.display = vis ? 'block' : 'none';
    if (vis) { L.el.style.left = ((tmp.x * 0.5 + 0.5) * W).toFixed(0) + 'px'; L.el.style.top = ((-tmp.y * 0.5 + 0.5) * H).toFixed(0) + 'px'; }
  }
});

hud.progress(0.6, 'Compiling the material graphs');
const report = await app.prewarm();
hud.progress(1, `Ready (${report.programsAfter} shader programs in ${report.ms.toFixed(0)} ms)`);
hud.hint('Open the editor and press Materials to see and change these graphs');
app.start();
hud.ready();
hud.onStart = () => {};
(window as any).__zron = {
  ready: true, app, report, visit, spin: (on: boolean) => { spin = on; },
  pos: () => camera.position.toArray(),
  errors: () => [...app.materials.errors.entries()],
  sun: w.get(sun, Transform),
};
