/**
 * Terrain data with no rendering in it: a square grid of heights, splat weights for up to 8 texture layers,
 * a hole mask and painted foliage. Everything here is plain typed arrays and maths, so it runs (and is tested)
 * in Node as well as the browser.
 *
 * Coordinates: the terrain is centred on its entity. Local x and z run from -size/2 to +size/2. Grid vertex
 * (i, j) sits at x = -size/2 + i * size/(res-1), z = -size/2 + j * size/(res-1). Heights are metres.
 */

export const MAX_LAYERS = 8;

export interface FoliageInstances {
  /** x, z, rotation (radians), scale per instance, packed. y comes from the height at draw time. */
  data: Float32Array;
  count: number;
}

export class TerrainData {
  readonly heights: Float32Array;
  /** Two RGBA maps (layers 0-3 and 4-7), each splatRes x splatRes, 0-255 weights. */
  readonly splat: [Uint8Array, Uint8Array];
  /** 1 = hole, per height cell (res-1)^2. */
  readonly holes: Uint8Array;
  /** Painted foliage per foliage layer index. */
  readonly foliage: FoliageInstances[] = [];
  /** Bumped on every change so renderers know to re-upload. */
  version = 0;
  splatVersion = 0;
  holeVersion = 0;
  foliageVersion = 0;

  constructor(
    readonly res: number,
    public size: number,
    readonly splatRes = Math.min(256, res - 1),
  ) {
    if (res < 3 || res > 4097) throw new Error('terrain resolution must be 3..4097');
    this.heights = new Float32Array(res * res);
    this.splat = [new Uint8Array(splatRes * splatRes * 4), new Uint8Array(splatRes * splatRes * 4)];
    // layer 0 fully weighted by default
    for (let i = 0; i < splatRes * splatRes; i++) this.splat[0][i * 4] = 255;
    this.holes = new Uint8Array((res - 1) * (res - 1));
  }

  get cell() {
    return this.size / (this.res - 1);
  }

  hasHoles() {
    for (let i = 0; i < this.holes.length; i++) if (this.holes[i]) return true;
    return false;
  }

  /** Height at grid vertex, clamped to the edge. */
  at(i: number, j: number) {
    const r = this.res;
    i = i < 0 ? 0 : i >= r ? r - 1 : i;
    j = j < 0 ? 0 : j >= r ? r - 1 : j;
    return this.heights[j * r + i];
  }

  /** Grid coordinates (fractional) of a local x/z. */
  toGrid(x: number, z: number): [number, number] {
    const k = (this.res - 1) / this.size;
    return [(x + this.size / 2) * k, (z + this.size / 2) * k];
  }

  toLocal(gi: number, gj: number): [number, number] {
    const c = this.cell;
    return [gi * c - this.size / 2, gj * c - this.size / 2];
  }

  /** Bilinear height at local x/z (metres). Outside the terrain returns the edge height. */
  heightAt(x: number, z: number) {
    const [gx, gz] = this.toGrid(x, z);
    const i = Math.floor(gx), j = Math.floor(gz);
    const fx = gx - i, fz = gz - j;
    const a = this.at(i, j), b = this.at(i + 1, j), c = this.at(i, j + 1), d = this.at(i + 1, j + 1);
    return (a * (1 - fx) + b * fx) * (1 - fz) + (c * (1 - fx) + d * fx) * fz;
  }

  /** Unit surface normal at local x/z. */
  normalAt(x: number, z: number): [number, number, number] {
    const e = this.cell;
    const dx = this.heightAt(x + e, z) - this.heightAt(x - e, z);
    const dz = this.heightAt(x, z + e) - this.heightAt(x, z - e);
    const nx = -dx, ny = 2 * e, nz = -dz;
    const l = Math.hypot(nx, ny, nz);
    return [nx / l, ny / l, nz / l];
  }

  /** Slope in degrees at local x/z. */
  slopeAt(x: number, z: number) {
    return (Math.acos(Math.min(1, this.normalAt(x, z)[1])) * 180) / Math.PI;
  }

  isHole(x: number, z: number) {
    const [gx, gz] = this.toGrid(x, z);
    const i = Math.floor(gx), j = Math.floor(gz), n = this.res - 1;
    if (i < 0 || j < 0 || i >= n || j >= n) return false;
    return this.holes[j * n + i] === 1;
  }

  minMax(): [number, number] {
    let lo = Infinity, hi = -Infinity;
    for (let i = 0; i < this.heights.length; i++) {
      const h = this.heights[i];
      if (h < lo) lo = h;
      if (h > hi) hi = h;
    }
    return [lo, hi];
  }

  /**
   * Casts a ray in terrain-local space and returns the hit distance, or -1. Marches in steps of half a cell,
   * then bisects, so it never tunnels through a ridge thinner than a cell.
   */
  raycast(ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, maxDist = 2000): number {
    const l = Math.hypot(dx, dy, dz) || 1;
    dx /= l; dy /= l; dz /= l;
    const half = this.size / 2;
    // clip the ray to the terrain's box on x/z
    let t0 = 0, t1 = maxDist;
    for (const [o, d] of [[ox, dx], [oz, dz]] as const) {
      if (Math.abs(d) < 1e-9) { if (o < -half || o > half) return -1; continue; }
      let a = (-half - o) / d, b = (half - o) / d;
      if (a > b) [a, b] = [b, a];
      t0 = Math.max(t0, a); t1 = Math.min(t1, b);
    }
    if (t0 > t1) return -1;
    const step = this.cell * 0.5;
    const above = (t: number) => oy + dy * t - this.heightAt(ox + dx * t, oz + dz * t);
    let prev = t0, fp = above(t0);
    if (fp < 0) return t0;
    for (let t = t0 + step; t <= t1 + step; t += step) {
      const tt = Math.min(t, t1);
      const f = above(tt);
      if (f < 0) {
        let a = prev, b = tt;
        for (let k = 0; k < 24; k++) {
          const m = (a + b) / 2;
          if (above(m) < 0) b = m; else a = m;
        }
        const hx = ox + dx * b, hz = oz + dz * b;
        if (this.isHole(hx, hz)) { prev = tt; fp = f; continue; }
        return b;
      }
      prev = tt; fp = f;
      if (tt >= t1) break;
    }
    return -1;
  }

  touch() { this.version++; }

  // ---------------- import / export ----------------

  /** Copies normalised 0..1 heights in, scaled to `heightScale` metres. Resamples if the size differs. */
  setNormalised(src: ArrayLike<number>, srcRes: number, heightScale: number, offset = 0) {
    const r = this.res;
    for (let j = 0; j < r; j++)
      for (let i = 0; i < r; i++) {
        const u = (i / (r - 1)) * (srcRes - 1), v = (j / (r - 1)) * (srcRes - 1);
        const i0 = Math.floor(u), j0 = Math.floor(v), i1 = Math.min(srcRes - 1, i0 + 1), j1 = Math.min(srcRes - 1, j0 + 1);
        const fu = u - i0, fv = v - j0;
        const s = (a: number, b: number) => src[b * srcRes + a];
        const h = (s(i0, j0) * (1 - fu) + s(i1, j0) * fu) * (1 - fv) + (s(i0, j1) * (1 - fu) + s(i1, j1) * fu) * fv;
        this.heights[j * r + i] = offset + h * heightScale;
      }
    this.touch();
  }

  /** Heights as 0..1 against the given range (default: the terrain's own min/max). */
  normalised(range = this.minMax()): Float32Array {
    const [lo, hi] = range, d = hi - lo || 1;
    const out = new Float32Array(this.heights.length);
    for (let i = 0; i < out.length; i++) out[i] = (this.heights[i] - lo) / d;
    return out;
  }
}

// ---------------- brushes ----------------

export type SculptTool = 'raise' | 'lower' | 'smooth' | 'flatten' | 'noise' | 'set';

export interface Brush {
  /** Local x/z centre in metres. */
  x: number;
  z: number;
  radius: number;
  /** Metres per application for raise/lower/noise; blend fraction 0..1 for smooth/flatten. */
  strength: number;
  /** 0 = hard edge, 1 = fully soft. */
  falloff: number;
  /** Target height for flatten/set (metres). */
  target?: number;
  seed?: number;
}

/** Brush weight at distance d (0..1), smooth at the edge. */
export function brushWeight(d: number, radius: number, falloff: number) {
  if (d >= radius) return 0;
  const inner = radius * (1 - Math.max(0, Math.min(1, falloff)));
  if (d <= inner) return 1;
  const t = (d - inner) / Math.max(1e-6, radius - inner);
  return 0.5 + 0.5 * Math.cos(t * Math.PI);
}

/** Smooth 2D value noise in roughly -1..1. Deterministic for a seed. */
export function valueNoise2(x: number, y: number, seed = 0) {
  const h = (i: number, j: number) => {
    let n = (i * 374761393 + j * 668265263 + seed * 2147483647) | 0;
    n = Math.imul(n ^ (n >>> 13), 1274126177);
    return ((n ^ (n >>> 16)) >>> 0) / 4294967295;
  };
  const i = Math.floor(x), j = Math.floor(y), fx = x - i, fy = y - j;
  const u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy);
  const a = h(i, j), b = h(i + 1, j), c = h(i, j + 1), d = h(i + 1, j + 1);
  return ((a * (1 - u) + b * u) * (1 - v) + (c * (1 - u) + d * u) * v) * 2 - 1;
}

export function fbm2(x: number, y: number, octaves = 5, seed = 0) {
  let s = 0, a = 0.5, f = 1, n = 0;
  for (let o = 0; o < octaves; o++) { s += a * valueNoise2(x * f, y * f, seed + o * 17); n += a; a *= 0.5; f *= 2.03; }
  return s / n;
}

/** Applies a sculpt brush. Returns the changed grid rectangle [i0, j0, i1, j1] or null. */
export function sculpt(t: TerrainData, tool: SculptTool, b: Brush): [number, number, number, number] | null {
  const r = t.res, c = t.cell;
  const [gx, gz] = t.toGrid(b.x, b.z);
  const gr = b.radius / c;
  const i0 = Math.max(0, Math.floor(gx - gr)), i1 = Math.min(r - 1, Math.ceil(gx + gr));
  const j0 = Math.max(0, Math.floor(gz - gr)), j1 = Math.min(r - 1, Math.ceil(gz + gr));
  if (i0 > i1 || j0 > j1) return null;
  const H = t.heights;
  const src = tool === 'smooth' ? H.slice() : H;
  const target = b.target ?? t.heightAt(b.x, b.z);
  for (let j = j0; j <= j1; j++)
    for (let i = i0; i <= i1; i++) {
      const [lx, lz] = t.toLocal(i, j);
      const w = brushWeight(Math.hypot(lx - b.x, lz - b.z), b.radius, b.falloff);
      if (!w) continue;
      const k = j * r + i;
      switch (tool) {
        case 'raise': H[k] += b.strength * w; break;
        case 'lower': H[k] -= b.strength * w; break;
        case 'noise': H[k] += b.strength * w * fbm2(lx * 0.12, lz * 0.12, 4, b.seed ?? 7); break;
        case 'flatten':
        case 'set': H[k] += (target - H[k]) * Math.min(1, b.strength) * w; break;
        case 'smooth': {
          let s = 0, n = 0;
          for (let dj = -1; dj <= 1; dj++)
            for (let di = -1; di <= 1; di++) {
              const ii = i + di, jj = j + dj;
              if (ii < 0 || jj < 0 || ii >= r || jj >= r) continue;
              s += src[jj * r + ii]; n++;
            }
          H[k] += (s / n - H[k]) * Math.min(1, b.strength) * w;
          break;
        }
      }
    }
  t.touch();
  return [i0, j0, i1, j1];
}

/** Paints splat weight for `layer` (0..7) and renormalises the other layers so weights add up to 255. */
export function paintSplat(t: TerrainData, layer: number, b: Brush) {
  const n = t.splatRes, px = t.size / n;
  const cx = (b.x + t.size / 2) / px - 0.5, cz = (b.z + t.size / 2) / px - 0.5;
  const gr = b.radius / px;
  const i0 = Math.max(0, Math.floor(cx - gr)), i1 = Math.min(n - 1, Math.ceil(cx + gr));
  const j0 = Math.max(0, Math.floor(cz - gr)), j1 = Math.min(n - 1, Math.ceil(cz + gr));
  const w8 = new Float32Array(MAX_LAYERS);
  for (let j = j0; j <= j1; j++)
    for (let i = i0; i <= i1; i++) {
      const lx = (i + 0.5) * px - t.size / 2, lz = (j + 0.5) * px - t.size / 2;
      const w = brushWeight(Math.hypot(lx - b.x, lz - b.z), b.radius, b.falloff) * Math.min(1, b.strength);
      if (!w) continue;
      const k = (j * n + i) * 4;
      for (let l = 0; l < MAX_LAYERS; l++) w8[l] = t.splat[l >> 2][k + (l & 3)] / 255;
      w8[layer] += (1 - w8[layer]) * w;
      let others = 0;
      for (let l = 0; l < MAX_LAYERS; l++) if (l !== layer) others += w8[l];
      const rest = 1 - w8[layer];
      for (let l = 0; l < MAX_LAYERS; l++) if (l !== layer) w8[l] = others > 0 ? (w8[l] / others) * rest : 0;
      for (let l = 0; l < MAX_LAYERS; l++) t.splat[l >> 2][k + (l & 3)] = Math.round(w8[l] * 255);
    }
  t.splatVersion++;
}

/** Sets splat weights from height and slope rules (a quick start before hand painting). */
export function autoSplat(t: TerrainData, rules: { layer: number; minHeight?: number; maxHeight?: number; minSlope?: number; maxSlope?: number }[]) {
  const n = t.splatRes, px = t.size / n;
  for (let j = 0; j < n; j++)
    for (let i = 0; i < n; i++) {
      const lx = (i + 0.5) * px - t.size / 2, lz = (j + 0.5) * px - t.size / 2;
      const h = t.heightAt(lx, lz), s = t.slopeAt(lx, lz);
      let layer = rules.length ? rules[0].layer : 0;
      for (const r of rules) {
        if (h < (r.minHeight ?? -Infinity) || h > (r.maxHeight ?? Infinity) || s < (r.minSlope ?? -1) || s > (r.maxSlope ?? 91)) continue;
        layer = r.layer;
      }
      const k = (j * n + i) * 4;
      for (let l = 0; l < MAX_LAYERS; l++) t.splat[l >> 2][k + (l & 3)] = l === layer ? 255 : 0;
    }
  t.splatVersion++;
}

/** Paints (on = true) or erases holes. */
export function paintHoles(t: TerrainData, b: Brush, on: boolean) {
  const n = t.res - 1, c = t.cell;
  const [gx, gz] = t.toGrid(b.x, b.z);
  const gr = b.radius / c;
  for (let j = Math.max(0, Math.floor(gz - gr)); j <= Math.min(n - 1, Math.ceil(gz + gr)); j++)
    for (let i = Math.max(0, Math.floor(gx - gr)); i <= Math.min(n - 1, Math.ceil(gx + gr)); i++) {
      const [lx, lz] = t.toLocal(i + 0.5, j + 0.5);
      if (Math.hypot(lx - b.x, lz - b.z) <= b.radius) t.holes[j * n + i] = on ? 1 : 0;
    }
  t.holeVersion++;
}

/** A small seeded random generator (mulberry32). */
export function terrainRng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let x = Math.imul(a ^ (a >>> 15), 1 | a);
    x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  };
}

export interface ScatterRule {
  /** Instances per 100 m². */
  density: number;
  minScale: number;
  maxScale: number;
  /** Skip spots steeper than this (degrees). */
  maxSlope: number;
  minHeight?: number;
  maxHeight?: number;
  /** Keep at least this far from other instances of the same layer painted in the same stroke (metres). */
  spacing?: number;
}

function foliageOf(t: TerrainData, layer: number) {
  while (t.foliage.length <= layer) t.foliage.push({ data: new Float32Array(0), count: 0 });
  return t.foliage[layer];
}

export function addFoliage(t: TerrainData, layer: number, items: ArrayLike<number>) {
  const f = foliageOf(t, layer);
  const n = items.length / 4;
  if (f.data.length < (f.count + n) * 4) {
    const grown = new Float32Array(Math.max((f.count + n) * 4, f.data.length * 2));
    grown.set(f.data.subarray(0, f.count * 4));
    f.data = grown;
  }
  f.data.set(items as any, f.count * 4);
  f.count += n;
  t.foliageVersion++;
}

/** Scatters foliage inside the brush following the rule. Returns how many were added. */
export function paintFoliage(t: TerrainData, layer: number, b: Brush, rule: ScatterRule, rand = terrainRng((b.seed ?? 1) * 9301 + Math.floor(b.x * 13 + b.z * 7))) {
  const area = Math.PI * b.radius * b.radius;
  const want = Math.round((area / 100) * rule.density * Math.min(1, b.strength));
  const out: number[] = [];
  const half = t.size / 2;
  for (let k = 0; k < want; k++) {
    const a = rand() * Math.PI * 2, r = Math.sqrt(rand()) * b.radius;
    const x = b.x + Math.cos(a) * r, z = b.z + Math.sin(a) * r;
    if (x < -half || x > half || z < -half || z > half) continue;
    if (rand() > brushWeight(r, b.radius, b.falloff)) continue;
    if (t.isHole(x, z) || t.slopeAt(x, z) > rule.maxSlope) continue;
    const h = t.heightAt(x, z);
    if (h < (rule.minHeight ?? -Infinity) || h > (rule.maxHeight ?? Infinity)) continue;
    if (rule.spacing) {
      let near = false;
      for (let q = 0; q < out.length && !near; q += 4) near = Math.hypot(out[q] - x, out[q + 1] - z) < rule.spacing;
      if (near) continue;
    }
    out.push(x, z, rand() * Math.PI * 2, rule.minScale + rand() * (rule.maxScale - rule.minScale));
  }
  if (out.length) addFoliage(t, layer, out);
  return out.length / 4;
}

/** Removes foliage of `layer` (or every layer when layer < 0) inside the brush. Returns how many were removed. */
export function eraseFoliage(t: TerrainData, layer: number, b: Brush) {
  let removed = 0;
  t.foliage.forEach((f, l) => {
    if (layer >= 0 && l !== layer) return;
    let w = 0;
    for (let k = 0; k < f.count; k++) {
      const x = f.data[k * 4], z = f.data[k * 4 + 1];
      if (Math.hypot(x - b.x, z - b.z) <= b.radius) { removed++; continue; }
      if (w !== k) f.data.copyWithin(w * 4, k * 4, k * 4 + 4);
      w++;
    }
    f.count = w;
  });
  if (removed) t.foliageVersion++;
  return removed;
}

/** Fills a terrain with rolling hills and a few ridges (a quick start for samples and new terrains). */
export function generateHills(t: TerrainData, height = 30, seed = 3, scale = 1) {
  const r = t.res;
  for (let j = 0; j < r; j++)
    for (let i = 0; i < r; i++) {
      const [x, z] = t.toLocal(i, j);
      const f = 0.004 / scale;
      const base = fbm2(x * f, z * f, 6, seed) * 0.5 + 0.5;
      const ridge = 1 - Math.abs(fbm2(x * f * 1.7 + 40, z * f * 1.7, 4, seed + 5));
      t.heights[j * r + i] = (base * base * 0.8 + ridge * ridge * 0.35) * height;
    }
  t.touch();
}

// ---------------- mesh for physics and navigation ----------------

/**
 * The terrain as triangles in terrain-local space, with holes left out, sampled every `step` grid cells.
 * Navmesh builders and trimesh colliders use this.
 */
export function terrainTriangles(t: TerrainData, step = 1): { positions: Float32Array; indices: Uint32Array } {
  const n = t.res - 1;
  const s = Math.max(1, Math.floor(step));
  const cols = Math.floor(n / s) + 1;
  const positions = new Float32Array(cols * cols * 3);
  for (let j = 0; j < cols; j++)
    for (let i = 0; i < cols; i++) {
      const gi = Math.min(n, i * s), gj = Math.min(n, j * s);
      const [x, z] = t.toLocal(gi, gj);
      const k = (j * cols + i) * 3;
      positions[k] = x; positions[k + 1] = t.at(gi, gj); positions[k + 2] = z;
    }
  const idx: number[] = [];
  for (let j = 0; j < cols - 1; j++)
    for (let i = 0; i < cols - 1; i++) {
      // a quad is a hole if any of the cells under it is one
      let hole = false;
      for (let jj = j * s; jj < Math.min(n, (j + 1) * s) && !hole; jj++)
        for (let ii = i * s; ii < Math.min(n, (i + 1) * s) && !hole; ii++) hole = t.holes[jj * n + ii] === 1;
      if (hole) continue;
      const a = j * cols + i, b = a + 1, c = a + cols, d = c + 1;
      idx.push(a, c, b, b, c, d);
    }
  return { positions, indices: new Uint32Array(idx) };
}

/** Heights in the column-major order Rapier's heightfield wants (rows along z... see physics notes in terrain.md). */
export function rapierHeights(t: TerrainData): Float32Array {
  const r = t.res;
  const out = new Float32Array(r * r);
  // Rapier: matrix (nrows+1) x (ncols+1), column-major; row index runs along x, column index along z
  for (let i = 0; i < r; i++) for (let j = 0; j < r; j++) out[j * r + i] = t.heights[i * r + j];
  return out;
}

/** A coarse lower bound of the surface (min height per block), used as a conservative occluder. */
export function minHeightGrid(t: TerrainData, blocks: number): Float32Array {
  const out = new Float32Array((blocks + 1) * (blocks + 1));
  const r = t.res;
  for (let bj = 0; bj <= blocks; bj++)
    for (let bi = 0; bi <= blocks; bi++) {
      const ci = Math.round((bi / blocks) * (r - 1)), cj = Math.round((bj / blocks) * (r - 1));
      const span = Math.ceil((r - 1) / blocks);
      let lo = Infinity;
      for (let j = Math.max(0, cj - span); j <= Math.min(r - 1, cj + span); j++)
        for (let i = Math.max(0, ci - span); i <= Math.min(r - 1, ci + span); i++) lo = Math.min(lo, t.heights[j * r + i]);
      out[bj * (blocks + 1) + bi] = lo;
    }
  return out;
}
