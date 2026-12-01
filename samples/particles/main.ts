// Sample: particles. Every built-in effect on its own plinth: a campfire (flame sheet + soft smoke + embers
// as sub-emitters), a spark fountain that bounces off the floor and the plinth, a magic circle with trails,
// an explosion that repeats, and rain with splashes where drops land. The camera tours them by itself;
// 1 to 5 jump to one, Space fires the explosion, T toggles the tour.
import * as THREE from 'three';
import * as Z from '../../src/engine/index';
import { Transform, type Entity } from '../../src/engine/index';
import { Hud } from '../shared/hud';
import { block, light, panels } from '../shared/build';

const hud = new Hud('Particles', 'The built-in effects, each one a preset you can open and change in the editor’s Particles window. Everything here is drawn in code: no image files.',
  '<kbd>1</kbd>-<kbd>5</kbd> look at an effect &nbsp; <kbd>Space</kbd> explosion &nbsp; <kbd>T</kbd> camera tour on/off');

const app = await Z.createApp({
  canvas: document.getElementById('game') as HTMLCanvasElement,
  libPath: '../../zron-libs/',
  render: {
    toneMapping: 'agx', exposure: 1.0, environment: 'sky', envIntensity: 0.35, background: '#05080a',
    sky: { sun: [200, 8], zenith: '#020405', horizon: '#0b1712', ground: '#020303', sunColor: '#9fd8bf', sunIntensity: 4, sunSize: 0.03 },
    bloom: { enabled: true, strength: 0.6, radius: 0.55, threshold: 0.85 },
    msaa: 4, ao: { enabled: false, radius: 0.5, intensity: 1 },
    grade: { contrast: 1.08, saturation: 1.08, temperature: 0, tint: 0, vignette: 0.35, lift: 0.01 },
    fog: { enabled: true, color: '#05080a', near: 30, far: 80 },
  },
});
const w = app.world;
hud.progress(0.2, 'Setting the stage');
const TILE = panels('#2a322e', 4, '#3dfa9a');
type V3 = [number, number, number];
light(w, 'Moon', [6, 20, 10], { type: 'directional', color: '#bfe9ff', intensity: 0.6, castShadow: true, shadowSize: 50, rot: [-60, 20, 0] });
light(w, 'Fill', [0, 10, 0], { type: 'hemisphere', color: '#2c4a3c', groundColor: '#05080a', intensity: 0.5 });
block(w, 'Floor', [0, -0.5, 0], [60, 1, 30], { map: TILE, uv: [15, 8], color: '#ffffff', rough: 0.55, metal: 0.2 });

const SPOTS: { name: string; x: number; preset: string; y: number; extra?: (e: Entity) => void }[] = [
  { name: 'Campfire', x: -16, preset: 'fire', y: 0.15 },
  { name: 'Spark fountain', x: -8, preset: 'sparks', y: 1.3 },
  { name: 'Magic circle', x: 0, preset: 'magic', y: 0.2 },
  { name: 'Explosion', x: 8, preset: 'explosion', y: 1.4 },
  { name: 'Rain', x: 16, preset: 'rain', y: 9 },
];
const emitters: Entity[] = [];
for (const s of SPOTS) {
  // plinth
  const plinthH = s.preset === 'sparks' ? 1.2 : 0.12;
  block(w, s.name + ' plinth', [s.x, plinthH / 2, 0], [s.preset === 'rain' ? 7 : 3, plinthH, s.preset === 'rain' ? 7 : 3], { color: '#1a221e', rough: 0.4, metal: 0.4 });
  block(w, s.name + ' rim', [s.x, plinthH + 0.01, 1.5], [3, 0.02, 0.06], { color: '#000', emissive: '#3dfa9a', glow: 2.5, collider: false, shadow: false });
  const e = w.create(s.name);
  w.add(e, Transform, { position: [s.x, s.y, 0] });
  const over: Partial<Z.EffectDef> | null = s.preset === 'rain' ? { shape: { type: 'box', size: [7, 0.1, 7] }, rate: 900, maxParticles: 1800, collision: { enabled: true, mode: 'plane', planeY: 0.12, bounce: 0, lifeLoss: 1 } }
    // the preset is a hit burst; a fountain sprays all the time, upward, on top of the two bursts
    : s.preset === 'sparks' ? { rate: 220, maxParticles: 900, shape: { type: 'cone', radius: 0.08, angle: 22 }, speed: [4, 8] } : null;
  w.add(e, Z.ParticleEmitter, { preset: over ? 'custom' : s.preset, effect: over ? { ...Z.effectPreset(s.preset), ...over } : null });
  emitters.push(e);
}
// the campfire also smokes (a second emitter on the same spot) and glows
const smoke = w.create('Campfire smoke');
w.add(smoke, Transform, { position: [-16, 1.3, 0] });
w.add(smoke, Z.ParticleEmitter, { preset: 'smoke' });
light(w, 'Fire light', [-16, 1.2, 0], { type: 'point', color: '#ff9a4a', intensity: 14, range: 9 });
light(w, 'Magic light', [0, 1, 0], { type: 'point', color: '#3dfa9a', intensity: 5, range: 6 });
light(w, 'Spark light', [-8, 2, 0], { type: 'point', color: '#ffd36a', intensity: 3, range: 6 });
// logs under the fire
for (const [r, dx] of [[25, -0.3], [-25, 0.3], [90, 0]] as [number, number][]) block(w, 'Log', [-16 + dx, 0.25, 0], [0.25, 1.3, 0.25], { shape: 'cylinder', color: '#3a2618', rot: [90, r, 0], collider: false });
// the explosion repeats every 2.5 s by itself (its preset loops); Space fires an extra one on top
Z.warmEffect('explosion');

const cam = w.create('Camera');
w.add(cam, Transform, { position: [0, 4, 14] });
w.add(cam, Z.Camera, { fov: 50, far: 150 });

let tour = true, focus = 0, t = 0;
window.addEventListener('keydown', (e) => {
  const n = Number(e.key);
  if (n >= 1 && n <= 5) { focus = n - 1; tour = false; }
  if (e.code === 'KeyT') tour = !tour;
  if (e.code === 'Space' && hud.started) { Z.spawnEffect(w, { ...Z.effectPreset('explosion'), loop: false, duration: 0.2 }, [8, 1.4, 0]); hud.message('Boom', '', 0.8); }
});
const camPos = new THREE.Vector3(0, 4, 14), look = new THREE.Vector3();
app.onFrame.add((dt) => {
  t += dt;
  if (tour) focus = Math.floor(t / 7) % SPOTS.length;
  const s = SPOTS[focus];
  // orbit gently around the focused effect
  const a = Math.sin(t * 0.25) * 0.5;
  const want = new THREE.Vector3(s.x + Math.sin(a) * 9, s.preset === 'rain' ? 5 : 3.2, Math.cos(a) * 9);
  camPos.lerp(want, 1 - Math.exp(-dt * 1.6));
  look.lerp(new THREE.Vector3(s.x, s.preset === 'rain' ? 2.5 : 1.3, 0), 1 - Math.exp(-dt * 2.2));
  const ct = w.get(cam, Transform)!;
  ct.position = [camPos.x, camPos.y, camPos.z];
  const m = new THREE.Matrix4().lookAt(camPos, look, new THREE.Vector3(0, 1, 0));
  const e = new THREE.Euler().setFromRotationMatrix(m);
  ct.rotation = [(e.x * 180) / Math.PI, (e.y * 180) / Math.PI, (e.z * 180) / Math.PI];
  const st = app.particles.stats();
  hud.setTitle(s.name);
  hud.setCounter(`${st.particles}<small>particles in ${st.emitters} emitters</small>`);
});

hud.progress(0.55, 'Compiling shaders');
const report = await app.prewarm();
hud.progress(1, 'Ready');
app.start();
app.timeScale = 0;
hud.ready();
hud.onStart = () => { app.timeScale = 1; };
(window as any).__zron = { ready: true, app, report, emitters, focus: (i: number) => { focus = i; tour = false; }, tour: (on: boolean) => (tour = on) };
