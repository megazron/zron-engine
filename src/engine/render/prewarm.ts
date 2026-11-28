import * as THREE from 'three';
import type { Renderer } from './renderer';

/**
 * Shader prewarm. WebGL compiles a material's program the first time it is drawn, and on many GPUs
 * that takes tens to hundreds of milliseconds: the game hitches the moment a new effect, light or
 * object appears. Prewarm draws everything once, hidden behind the loading screen, so those compiles
 * happen before play starts.
 *
 * What it covers:
 * - every material in the scene, including hidden objects (they are shown for the warm-up);
 * - "variants" you register: materials that only appear later (spawned effects, pickups), each
 *   drawn on a tiny mesh, so the program for that material + the scene's lights exists;
 * - shadow-map programs (a shadow pass is rendered);
 * - the post chain (every pass, even disabled ones, is run once).
 * Programs depend on the light setup, so prewarm after the level's lights are in place.
 * three.js `compileAsync` is used when available, which lets drivers with KHR_parallel_shader_compile
 * build programs without blocking the main thread.
 */
export interface PrewarmReport {
  programsBefore: number;
  programsAfter: number;
  materials: number;
  ms: number;
}

const variants: THREE.Material[] = [];

/** Registers a material that will appear later so prewarm compiles it now. */
export function registerWarmMaterial(m: THREE.Material) {
  if (!variants.includes(m)) variants.push(m);
}

/** Every material reachable from an object, deduplicated (exported for tests and tools). */
export function collectMaterials(root: THREE.Object3D): THREE.Material[] {
  const set = new Set<THREE.Material>();
  root.traverse((o: any) => {
    if (!o.material) return;
    for (const m of Array.isArray(o.material) ? o.material : [o.material]) set.add(m);
  });
  return [...set];
}

export async function prewarm(r: Renderer, extra: THREE.Material[] = []): Promise<PrewarmReport> {
  const t0 = performance.now();
  const gl = r.three;
  const before = gl.info.programs?.length ?? 0;
  const scene = r.scene;
  // show hidden objects for the warm-up and frustum-culled ones too
  const restore: [THREE.Object3D, boolean, boolean][] = [];
  scene.traverse((o) => {
    restore.push([o, o.visible, o.frustumCulled]);
    o.visible = true;
    o.frustumCulled = false;
  });
  // variants, drawn on a small mesh in front of the camera
  const holder = new THREE.Group();
  const geo = new THREE.BoxGeometry(0.01, 0.01, 0.01);
  for (const m of [...variants, ...extra]) {
    const mesh = new THREE.Mesh(geo, m);
    mesh.castShadow = true;
    mesh.frustumCulled = false;
    holder.add(mesh);
  }
  scene.add(holder);
  holder.position.copy(r.camera.position);
  const mats = collectMaterials(scene);
  try {
    if ((gl as any).compileAsync) await (gl as any).compileAsync(scene, r.camera);
    else gl.compile(scene, r.camera);
  } catch {
    gl.compile(scene, r.camera);
  }
  // one real frame: shadow maps, then every post pass
  const sm = gl.shadowMap.needsUpdate;
  gl.shadowMap.needsUpdate = true;
  r.render();
  r.warmPost();
  gl.shadowMap.needsUpdate = sm;
  scene.remove(holder);
  geo.dispose();
  for (const [o, v, f] of restore) { o.visible = v; o.frustumCulled = f; }
  const after = gl.info.programs?.length ?? 0;
  return { programsBefore: before, programsAfter: after, materials: mats.length, ms: performance.now() - t0 };
}
