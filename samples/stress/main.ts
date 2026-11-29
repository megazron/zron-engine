// Sample: Fifty Thousand. A 1 km terrain with 50 000 trees and rocks (change with ?n=), 600 batched crates,
// boulders with generated LODs, and a camera that flies a loop over it all. The panel on the right shows what the
// culling and LOD systems do each frame. Keys: O occlusion culling, L force a LOD level, F fly or walk the camera.
import * as THREE from 'three';
import * as Z from '../../src/engine/index';
import { Transform, MeshRenderer } from '../../src/engine/index';
import { Hud } from '../shared/hud';
import { light, block, planks } from '../shared/build';

const q = new URLSearchParams(location.search);
const N = Math.max(1000, Math.min(200000, Number(q.get('n')) || 50000));
const low = q.get('q') === 'low';
const hud = new Hud('Fifty Thousand', `${N.toLocaleString()} trees and rocks on a 1 km terrain, drawn with GPU instancing, per-instance LODs, impostors and cell culling. The camera flies a loop.`,
  '<kbd>O</kbd> occlusion culling &nbsp; <kbd>L</kbd> force LOD level &nbsp; <kbd>F</kbd> fly or free camera &nbsp; <kbd>F3</kbd> perf');
const app = await Z.createApp({
  canvas: document.getElementById('game') as HTMLCanvasElement,
  libPath: '../../zron-libs/',
  render: {
    toneMapping: 'agx', exposure: 1.05, environment: 'sky', envIntensity: 0.8,
    sky: { sun: [220, 30], zenith: '#3a6cb6', horizon: '#e5d7bf', ground: '#4b5638', sunColor: '#fff0d4', sunIntensity: 50 },
    bloom: { enabled: false, strength: 0.2, radius: 0.4, threshold: 0.95 },
    msaa: low ? 0 : 4, pixelRatio: low ? 0.75 : 1,
    fog: { enabled: true, color: '#c6d3dc', near: 200, far: 950 },
    shadowMapSize: 2048,
  },
});
Z.registerBuiltinScripts();
const w = app.world;
hud.progress(0.1, 'Making the land');
const SIZE = 1024;
const ter = w.create('Terrain');
w.add(ter, Transform);
w.add(ter, Z.Terrain, { size: SIZE, resolution: low ? '257' : '513', generate: 'hills', height: 60, seed: 21, wind: 0.3, cliffAngle: 38,
  foliage: [
    { kind: 'pine', density: 1, minScale: 0.8, maxScale: 1.5, maxSlope: 34 },
    { kind: 'broadleaf', density: 1, minScale: 0.8, maxScale: 1.3, maxSlope: 28 },
    { kind: 'rock', density: 1, minScale: 0.5, maxScale: 2.5, maxSlope: 70 },
  ] });
w.runPhase('late', 0);
const data = app.terrain.data(ter)!;
hud.progress(0.25, `Planting ${N.toLocaleString()} trees and rocks`);
{
  // exact counts: pines 50 %, oaks 25 %, rocks 25 %, spread with a little clumping
  const rand = Z.terrainRng(7);
  const want = [Math.round(N * 0.5), Math.round(N * 0.25), N - Math.round(N * 0.5) - Math.round(N * 0.25)];
  want.forEach((count, layer) => {
    const out: number[] = [];
    let guard = 0;
    while (out.length / 4 < count && guard++ < count * 20) {
      const x = (rand() - 0.5) * (SIZE - 8), z = (rand() - 0.5) * (SIZE - 8);
      const clump = Z.fbm2(x * 0.01 + layer * 9, z * 0.01, 3, 5) * 0.5 + 0.5;
      if (rand() > clump * 1.4) continue;
      if (data.slopeAt(x, z) > (layer === 2 ? 70 : 34)) continue;
      out.push(x, z, rand() * Math.PI * 2, layer === 2 ? 0.5 + rand() * 2 : 0.8 + rand() * 0.6);
    }
    Z.addFoliage(data, layer, out);
  });
  app.terrain.commit(ter);
}

// 600 crates in a ruin, batched into instances (one Batched component each)
const crateTex = planks('#7a5232', 4);
for (let i = 0; i < 600; i++) {
  const gx = i % 30, gz = Math.floor(i / 30);
  const x = 60 + gx * 2.2, z = -40 + gz * 2.2;
  const h = data.heightAt(x, z);
  const e = block(w, 'Crate ' + i, [x, h + 0.5 + (i % 7 === 0 ? 1 : 0), z], [1, 1, 1], { map: crateTex, color: '#ffffff', rough: 0.8, rot: [0, (i * 37) % 90, 0], collider: false, body: 'none' });
  w.add(e, Z.Batched, { cullDistance: 500 });
}
// boulders with generated LODs (meshoptimizer) along the flight path
for (let i = 0; i < 24; i++) {
  const a = (i / 24) * Math.PI * 2, r = 260 + (i % 3) * 40;
  const x = Math.cos(a) * r, z = Math.sin(a) * r;
  const e = w.create('Boulder ' + i);
  w.add(e, Transform, { position: [x, data.heightAt(x, z) + 1, z], scale: [7, 5, 6] });
  w.add(e, MeshRenderer, { shape: 'sphere', color: '#8d877c', roughness: 0.95 });
  w.add(e, Z.LODGroup, { ratios: [0.4, 0.12, 0.03], screenSizes: [0.25, 0.1, 0.04] });
}
// two big walls marked as occluders (and the terrain's hills occlude too)
for (const [x, z, rot] of [[0, 120, 0], [-150, -40, 60]] as [number, number, number][]) {
  const e = block(w, 'Wall', [x, data.heightAt(x, z) + 9, z], [80, 20, 4], { color: '#6d6a66', rough: 0.9, rot: [0, rot, 0], collider: false, body: 'none' });
  w.add(e, Z.Occluder);
}
const cs = w.create('Culling');
w.add(cs, Z.CullingSettings, { occlusion: q.get('occlusion') === '1' });

const sun = light(w, 'Sun', [0, 0, 0], { type: 'directional', color: '#fff0d8', intensity: 3, castShadow: true, shadowSize: 160 });
light(w, 'Sky fill', [0, 30, 0], { type: 'hemisphere', color: '#a9c8ff', groundColor: '#55603d', intensity: 0.5 });
const sunDir = Z.sunDirection({ sun: [220, 30] });
{
  const qq = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, -1), sunDir.clone().negate());
  const e = new THREE.Euler().setFromQuaternion(qq);
  w.get(sun, Transform)!.rotation = [e.x, e.y, e.z].map(THREE.MathUtils.radToDeg) as any;
}

// ---------------- flying camera ----------------
const camera = new THREE.PerspectiveCamera(60, 1, 0.3, 2500);
app.renderer.setCamera(camera);
app.sync.useSceneCamera = false;
const path = new THREE.CatmullRomCurve3(Array.from({ length: 12 }, (_, i) => {
  const a = (i / 12) * Math.PI * 2, r = 300 + Math.sin(i * 1.7) * 90;
  return new THREE.Vector3(Math.cos(a) * r, 0, Math.sin(a) * r);
}), true);
let fly = q.get('fly') !== '0';
let t = 0;
const LOOP = 120; // seconds per loop
const look = new THREE.Vector3();
let yaw = 0, pitch = -0.15;
const keys = new Set<string>();
window.addEventListener('keydown', (e) => {
  keys.add(e.code);
  if (e.code === 'KeyO') { const c = w.get(cs, Z.CullingSettings)!; c.occlusion = !c.occlusion; hud.message(c.occlusion ? 'Occlusion culling on' : 'Occlusion culling off', '', 1.4); }
  if (e.code === 'KeyL') { app.lod.forceLevel = app.lod.forceLevel >= 2 ? -1 : app.lod.forceLevel + 1; hud.message(app.lod.forceLevel < 0 ? 'LODs: automatic' : `LODs: level ${app.lod.forceLevel} everywhere`, '', 1.4); }
  if (e.code === 'KeyF') { fly = !fly; hud.message(fly ? 'Flying the loop' : 'Free camera: WASD + mouse drag', '', 1.6); }
});
window.addEventListener('keyup', (e) => keys.delete(e.code));
window.addEventListener('mousemove', (e) => { if (!fly && e.buttons) { yaw -= e.movementX * 0.003; pitch = Math.max(-1.4, Math.min(1.4, pitch - e.movementY * 0.003)); } });
const ground = (x: number, z: number) => data.heightAt(x, z);
app.onFrame.add((dt) => {
  if (fly) {
    t = (t + dt / LOOP) % 1;
    const p = path.getPointAt(t), p2 = path.getPointAt((t + 0.01) % 1);
    const alt = 26 + Math.sin(t * Math.PI * 6) * 12;
    camera.position.set(p.x, Math.max(ground(p.x, p.z), ground(p2.x, p2.z)) + alt, p.z);
    look.set(p2.x, ground(p2.x, p2.z) + alt * 0.55, p2.z);
    camera.lookAt(look);
  } else {
    const f = new THREE.Vector3(-Math.sin(yaw), 0, -Math.cos(yaw)), r = new THREE.Vector3(-f.z, 0, f.x);
    const v = new THREE.Vector3();
    if (keys.has('KeyW')) v.add(f); if (keys.has('KeyS')) v.sub(f); if (keys.has('KeyD')) v.add(r); if (keys.has('KeyA')) v.sub(r);
    camera.position.addScaledVector(v, dt * (keys.has('ShiftLeft') ? 60 : 20));
    camera.position.y = Math.max(camera.position.y, ground(camera.position.x, camera.position.z) + 2);
    camera.rotation.set(pitch, yaw, 0, 'YXZ');
  }
  camera.updateMatrixWorld();
  // keep the sun's shadow box near the camera
  const s = w.get(sun, Transform)!;
  const back = sunDir.clone().multiplyScalar(120);
  s.position = [camera.position.x + back.x, camera.position.y + back.y - 20, camera.position.z + back.z];
  stats();
});

// ---------------- stats panel ----------------
const panel = document.createElement('div');
panel.style.cssText = 'position:fixed;right:14px;top:64px;z-index:6;width:300px;padding:10px 12px;border-radius:14px;background:rgba(7,12,10,.72);border:1px solid rgba(61,250,154,.25);backdrop-filter:blur(12px);font:12px/1.55 ui-monospace,Consolas,monospace;color:#dfffee;white-space:pre;pointer-events:none';
document.body.append(panel);
let tick = 0;
const frames: number[] = [];
let lastT = performance.now();
function stats() {
  const now = performance.now();
  frames.push(now - lastT);
  lastT = now;
  if (frames.length > 600) frames.shift();
  if (tick++ % 10) return;
  const s = app.lod.stats, st = app.perf.stats();
  const tinfo = app.terrain.info(ter);
  const lv = (tinfo?.fields ?? []).map((f) => f.perLevel.join('/')).join('  ');
  panel.textContent =
    `${st.fps.toFixed(0)} fps   avg ${st.avg.toFixed(1)} ms   p95 ${st.p95.toFixed(1)}\n` +
    `draw calls   ${app.perf.calls}\ntriangles    ${(app.perf.triangles / 1e6).toFixed(2)} M\n` +
    `instances    ${s.instances.toLocaleString()} in ${s.fields} fields\ncells shown  ${s.visibleCells} of ${s.cells}${s.occludedCells ? `  (${s.occludedCells} occluded)` : ''}\n` +
    `per level    ${lv}\n(L0/L1/L2/impostor, sampled)\nLOD boulders L0-3 ${s.perLevel.join('/')}\nterrain      ${tinfo?.nodes ?? 0} patches, 1 draw\n` +
    `occlusion    ${app.lod.occlusionEnabled ? `on, ${s.occlusionMs.toFixed(2)} ms` : 'off (O)'}\nforced LOD   ${app.lod.forceLevel < 0 ? 'auto' : app.lod.forceLevel} (L)`;
}

hud.progress(0.6, 'Building instances and impostors');
const report = await app.prewarm();
hud.progress(1, `Ready (${report.programsAfter} shader programs in ${report.ms.toFixed(0)} ms)`);
app.start();
hud.ready();
hud.onStart = () => {};
(window as any).__zron = {
  ready: true, app, report, N,
  pos: () => camera.position.toArray(),
  setFly: (on: boolean) => { fly = on; },
  setT: (v: number) => { t = v; },
  occlusion: (on: boolean) => { w.get(cs, Z.CullingSettings)!.occlusion = on; },
  /** Frame times over the last `secs` seconds: avg, p95, worst, fps. */
  bench: () => {
    const s = [...frames].sort((a, b) => a - b);
    const avg = frames.reduce((a, b) => a + b, 0) / Math.max(1, frames.length);
    return { frames: frames.length, avg, p95: s[Math.floor(s.length * 0.95)] ?? 0, max: s[s.length - 1] ?? 0, fps: 1000 / avg, calls: app.perf.calls, tris: app.perf.triangles, lod: { ...app.lod.stats } };
  },
  foliage: () => app.terrain.info(ter)?.foliage,
};
