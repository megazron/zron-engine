/**
 * Automatic LOD meshes: meshoptimizer's simplifier (MIT, WASM, about 30 kB) on three.js geometry.
 */
import * as THREE from 'three';
import { mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { MeshoptSimplifier } from 'meshoptimizer';

let ready: Promise<void> | null = null;
/** Loads the simplifier's WASM once. Every other call here waits for it. */
export function initSimplifier(): Promise<void> {
  ready ??= MeshoptSimplifier.ready;
  return ready;
}
export function simplifierReady() {
  return ready !== null;
}

export interface SimplifyOptions {
  /** Fraction of triangles to keep (0..1). */
  ratio: number;
  /** Largest allowed error as a fraction of the mesh size (0.01 = 1 %). */
  error?: number;
  /** Keep the open borders where they are (for tiles that must line up). */
  lockBorder?: boolean;
}

/**
 * A simplified copy of `geo`. The input may be indexed or not; vertices are welded first so the simplifier
 * can collapse across faces. Normals, UVs and colours are kept on the remaining vertices.
 * Needs `await initSimplifier()` first.
 */
export function simplifyGeometry(geo: THREE.BufferGeometry, o: SimplifyOptions): THREE.BufferGeometry {
  if (!ready) throw new Error('call await initSimplifier() first');
  const src = geo.clone();
  for (const k of Object.keys(src.attributes)) if (!['position', 'normal', 'uv', 'color'].includes(k)) src.deleteAttribute(k);
  for (const k of Object.keys(src.morphAttributes)) delete (src.morphAttributes as Record<string, unknown>)[k];
  const g = mergeVertices(src, 1e-4);
  src.dispose();
  const index = g.index ? new Uint32Array(g.index.array as ArrayLike<number>) : new Uint32Array(g.attributes.position.count).map((_, i) => i);
  const pos = g.attributes.position;
  const positions = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) { positions[i * 3] = pos.getX(i); positions[i * 3 + 1] = pos.getY(i); positions[i * 3 + 2] = pos.getZ(i); }
  const target = Math.max(3, Math.floor((index.length / 3) * Math.max(0, Math.min(1, o.ratio))) * 3);
  const flags: ('LockBorder')[] = o.lockBorder ? ['LockBorder'] : [];
  let [out] = MeshoptSimplifier.simplify(index, positions, 3, target, o.error ?? 0.02, flags);
  // the error bound can stop it early; allow a sloppier pass when it kept far too much
  if (out.length > target * 1.6 && (MeshoptSimplifier as any).simplifySloppy) {
    const [sloppy] = (MeshoptSimplifier as any).simplifySloppy(index, positions, 3, null, target, (o.error ?? 0.02) * 4);
    // the sloppy pass can come back larger (a sphere's last level had 908 triangles after 367 on the level before)
    if (sloppy.length >= 3 && sloppy.length < out.length) out = sloppy;
  }
  // compact: keep only the vertices still used
  const remap = new Int32Array(pos.count).fill(-1);
  let n = 0;
  for (let i = 0; i < out.length; i++) if (remap[out[i]] < 0) remap[out[i]] = n++;
  const res = new THREE.BufferGeometry();
  for (const [k, a] of Object.entries(g.attributes) as [string, THREE.BufferAttribute][]) {
    const arr = new Float32Array(n * a.itemSize);
    for (let v = 0; v < pos.count; v++) {
      const r = remap[v];
      if (r < 0) continue;
      for (let c = 0; c < a.itemSize; c++) arr[r * a.itemSize + c] = a.array[v * a.itemSize + c] as number;
    }
    res.setAttribute(k, new THREE.BufferAttribute(arr, a.itemSize, a.normalized));
  }
  const idx = new Uint32Array(out.length);
  for (let i = 0; i < out.length; i++) idx[i] = remap[out[i]];
  res.setIndex(new THREE.BufferAttribute(idx, 1));
  if (!res.attributes.normal) res.computeVertexNormals();
  res.computeBoundingSphere();
  res.computeBoundingBox();
  g.dispose();
  return res;
}

export function triangleCount(g: THREE.BufferGeometry) {
  return (g.index ? g.index.count : g.attributes.position.count) / 3;
}

const lodCache = new WeakMap<THREE.BufferGeometry, Map<string, THREE.BufferGeometry>>();

/** LOD chain for a geometry: level 0 is the original, then one simplified copy per ratio. Cached per geometry. */
export function lodChain(geo: THREE.BufferGeometry, ratios: number[], error = 0.02): THREE.BufferGeometry[] {
  let m = lodCache.get(geo);
  if (!m) lodCache.set(geo, (m = new Map()));
  const out = [geo];
  for (const r of ratios) {
    const key = `${r}|${error}`;
    let g = m.get(key);
    if (!g) m.set(key, (g = simplifyGeometry(geo, { ratio: r, error })));
    out.push(g);
  }
  return out;
}

/** Distance at which an object of bounding radius `radius` covers `screenSize` of the screen height. */
export function distanceForScreenSize(radius: number, screenSize: number, fovDeg: number) {
  return radius / (Math.max(1e-4, screenSize) * Math.tan((fovDeg * Math.PI) / 360));
}

/** Fraction of the screen height an object of bounding radius `radius` covers at `distance`. */
export function screenSizeAt(radius: number, distance: number, fovDeg: number) {
  return radius / (Math.max(1e-4, distance) * Math.tan((fovDeg * Math.PI) / 360));
}
