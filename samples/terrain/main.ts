// Sample: The Valley. A 512 m terrain: a green valley with a lake between ridges, sculpted from code with the
// same brushes the editor uses, painted by slope and height, and planted with pines, oaks, bushes, rocks, grass
// and flowers (GPU instancing, LODs, far impostors, wind). Walk it with the robot; the ground is a Rapier heightfield.
import * as THREE from 'three';
import * as Z from '../../src/engine/index';
import { Transform, MeshRenderer, Light } from '../../src/engine/index';
import { Hud } from '../shared/hud';
import { light, script } from '../shared/build';

const hud = new Hud('The Valley', 'A 512 m valley: hills, cliffs, a lake, forest and meadow. Walk down to the water, climb the ridge and look back.',
  '<kbd>WASD</kbd> move &nbsp; <kbd>Mouse</kbd> look &nbsp; <kbd>Shift</kbd> run &nbsp; <kbd>Space</kbd> jump &nbsp; <kbd>F3</kbd> perf');
const q = new URLSearchParams(location.search);
const quality = q.get('q') ?? 'high';
const low = quality === 'low';
const app = await Z.createApp({
  canvas: document.getElementById('game') as HTMLCanvasElement,
  libPath: '../../zron-libs/',
  render: {
    toneMapping: 'agx', exposure: 1.05, environment: 'sky', envIntensity: 0.85,
    sky: { sun: [235, 26], zenith: '#3d6fb8', horizon: '#e9d9bd', ground: '#4d5a3a', sunColor: '#fff0d0', sunIntensity: 55 },
    bloom: { enabled: true, strength: 0.25, radius: 0.5, threshold: 0.95 },
    msaa: low ? 0 : 4, pixelRatio: low ? 0.75 : 1,
    fog: { enabled: true, color: '#c9d6df', near: 120, far: 620 },
    grade: { contrast: 1.05, saturation: 1.08, temperature: 0.1, tint: 0, vignette: 0.22, lift: 0.01 },
    shadowMapSize: low ? 1024 : 4096,
  },
});
Z.registerBuiltinScripts();
const w = app.world;
hud.progress(0.1, 'Shaping the valley');

// ---------------- terrain ----------------
const SIZE = 512, H = 70, WATER = 6.5;
const ter = w.create('Terrain');
w.add(ter, Transform, { position: [0, 0, 0] });
w.add(ter, Z.Terrain, { size: SIZE, resolution: low ? '257' : '513', generate: 'flat', height: H, seed: 11, wind: 0.45, windDirection: 25, cliffAngle: 40 });
w.runPhase('late', 0);
const data = app.terrain.data(ter)!;
{
  // ridges around the edge, a valley floor, a lake basin and a winding stream bed
  const r = data.res;
  for (let j = 0; j < r; j++)
    for (let i = 0; i < r; i++) {
      const [x, z] = data.toLocal(i, j);
      const rr = Math.hypot(x * 0.9, z * 1.1) / (SIZE / 2);
      const rim = Math.pow(THREE.MathUtils.smoothstep(rr, 0.35, 0.95), 1.6) * H;
      const hills = Z.fbm2(x * 0.006, z * 0.006, 6, 4) * 18 + Z.fbm2(x * 0.02, z * 0.02, 4, 8) * 4;
      const ridged = (1 - Math.abs(Z.fbm2(x * 0.004 + 9, z * 0.004, 5, 2))) ** 3 * 30 * THREE.MathUtils.smoothstep(rr, 0.45, 0.9);
      const lake = Math.max(0, 1 - Math.hypot(x + 40, z - 30) / 70);
      const stream = Math.max(0, 1 - Math.abs(z - 30 - Math.sin(x * 0.02) * 25 + (x > -40 ? (x + 40) * 0.6 : 0)) / 10) * (x > -40 ? 1 : 0);
      data.heights[j * r + i] = 10 + rim + hills + ridged - lake * lake * 16 - stream * 4;
    }
  data.touch();
  // a flat terrace by the spawn and a smoothed path up the ridge, with the editor's own brushes
  Z.sculpt(data, 'flatten', { x: 40, z: -60, radius: 14, strength: 1, falloff: 0.5, target: data.heightAt(40, -60) });
  for (let k = 0; k < 30; k++) Z.sculpt(data, 'smooth', { x: 40 + k * 4, z: -60 - k * 3, radius: 7, strength: 0.8, falloff: 0.6 });
  // a cave mouth hole in the ridge (holes cut the drawing and the collider)
  Z.paintHoles(data, { x: 175, z: -120, radius: 3, strength: 1, falloff: 0 }, true);
  const [lo, hi] = data.minMax();
  const span = hi - lo;
  Z.autoSplat(data, [
    { layer: 0 },
    { layer: 5, minHeight: lo + span * 0.25, maxSlope: 30 },
    { layer: 3, maxHeight: WATER + 1.2 },
    { layer: 2, minSlope: 24, maxSlope: 34 },
    { layer: 1, minSlope: 34 },
    { layer: 4, minHeight: lo + span * 0.8, maxSlope: 36 },
  ]);
  // a dirt path painted on top
  for (let k = 0; k < 40; k++) Z.paintSplat(data, 2, { x: 40 + k * 3.2 - 60, z: -60 + Math.sin(k * 0.3) * 6, radius: 2.6, strength: 0.8, falloff: 0.6 });
  hud.progress(0.3, 'Planting the forest');
  // foliage layers: 0 pine, 1 broadleaf, 2 rock, 3 bush, 4 grass, 5 flower (Terrain.foliage defaults)
  const rule = (L: number, density: number, extra: Partial<Z.ScatterRule> = {}) => {
    const step = 16;
    let n = 0;
    for (let z = -SIZE / 2 + step / 2; z < SIZE / 2; z += step)
      for (let x = -SIZE / 2 + step / 2; x < SIZE / 2; x += step)
        n += Z.paintFoliage(data, L, { x, z, radius: step * 0.71, strength: 1, falloff: 0, seed: (x * 13 + z * 7 + L) | 0 },
          { density, minScale: 0.8, maxScale: 1.4, maxSlope: 32, minHeight: WATER + 1.5, ...extra });
    return n;
  };
  const pines = rule(0, low ? 0.9 : 1.6, { minHeight: lo + span * 0.3, maxSlope: 34 });
  const oaks = rule(1, low ? 0.25 : 0.45, { maxHeight: lo + span * 0.45, maxSlope: 22 });
  const rocks = rule(2, 0.35, { minScale: 0.5, maxScale: 2.4, maxSlope: 70, minHeight: -1e9 });
  const bushes = rule(3, low ? 0.8 : 1.6, { maxSlope: 28 });
  // grass and flowers in the meadow around the spawn (dense, drawn only up close)
  let grass = 0, flowers = 0;
  for (let z = -140; z < 40; z += 8)
    for (let x = -60; x < 140; x += 8) {
      grass += Z.paintFoliage(data, 4, { x, z, radius: 5.7, strength: 1, falloff: 0, seed: (x * 31 + z) | 0 }, { density: low ? 40 : 110, minScale: 0.7, maxScale: 1.3, maxSlope: 30, minHeight: WATER + 1 });
      flowers += Z.paintFoliage(data, 5, { x, z, radius: 5.7, strength: 1, falloff: 0, seed: (x * 17 + z * 3) | 0 }, { density: 6, minScale: 0.8, maxScale: 1.2, maxSlope: 25, minHeight: WATER + 1.5 });
    }
  console.log('[valley] foliage', { pines, oaks, rocks, bushes, grass, flowers });
  // keep the spawn terrace clear
  Z.eraseFoliage(data, -1, { x: 40, z: -60, radius: 6, strength: 1, falloff: 0 });
  app.terrain.commit(ter);
}

// ---------------- water ----------------
const lake = w.create('Lake');
w.add(lake, Transform, { position: [-40, WATER, 30], scale: [190, 1, 190] });
w.add(lake, MeshRenderer, { shape: 'plane', castShadow: false, receiveShadow: true });
w.add(lake, Z.GraphMaterial, { material: 'Stylised water', params: { deep: '#0d4a5e', shallow: '#3cb8a8' } });

// ---------------- light ----------------
const sunDir = Z.sunDirection({ sun: [235, 26] });
const sun = light(w, 'Sun', [0, 0, 0], { type: 'directional', color: '#fff0d8', intensity: 3.2, castShadow: true, shadowSize: 90 });
light(w, 'Sky fill', [0, 30, 0], { type: 'hemisphere', color: '#a9c8ff', groundColor: '#55603d', intensity: 0.5 });
{
  const qq = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, -1), sunDir.clone().negate());
  const e = new THREE.Euler().setFromQuaternion(qq);
  w.get(sun, Transform)!.rotation = [e.x, e.y, e.z].map(THREE.MathUtils.radToDeg) as any;
}

// ---------------- player ----------------
const spawn: [number, number, number] = [40, data.heightAt(40, -60) + 0.6, -60];
const player = w.create('Player');
w.add(player, Transform, { position: spawn, rotation: [0, 200, 0] });
script(w, player, 'ThirdPerson', { glow: '#3dfa9a' });

app.onFrame.add(() => {
  // the follow camera is made by the ThirdPerson script; let it see to the far ridges
  const c = app.renderer.camera as THREE.PerspectiveCamera;
  if (c.isPerspectiveCamera && c.far < 1500) { c.far = 1500; c.updateProjectionMatrix(); }
  const pt = w.get(player, Transform)!.position;
  const s = w.get(sun, Transform)!;
  const back = sunDir.clone().multiplyScalar(60);
  s.position = [pt[0] + back.x, pt[1] + back.y, pt[2] + back.z];
  // fell into the cave mouth or off the world: back to the terrace
  if (pt[1] < -30) { w.get(player, Transform)!.position = [...spawn]; }
});

hud.progress(0.6, 'Compiling shaders');
const report = await app.prewarm();
hud.progress(1, `Ready (${report.programsAfter} shader programs in ${report.ms.toFixed(0)} ms)`);
Z.addTouchControls(app.input, document.getElementById('stage')!);
hud.hint('Head down to the lake, then up the dirt path to the ridge');
app.start();
app.timeScale = 0;
hud.ready();
hud.onStart = () => {
  app.timeScale = 1;
  app.audio?.unlock();
  (app.renderer.canvas as HTMLCanvasElement).requestPointerLock?.()?.catch?.(() => {});
};
(window as any).__zron = {
  ready: true, app, player, terrain: ter, report,
  pos: () => [...w.get(player, Transform)!.position],
  ground: (x: number, z: number) => app.terrain.heightAt(x, z),
  info: () => ({ terrain: app.terrain.info(ter), lod: { ...app.lod.stats } }),
  light: w.get(sun, Light),
};
