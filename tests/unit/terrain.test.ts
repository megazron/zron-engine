import { describe, it, expect, beforeAll } from 'vitest';
import RAPIER from '@dimforge/rapier3d-compat';
import {
  TerrainData, sculpt, paintSplat, paintHoles, paintFoliage, eraseFoliage, autoSplat, generateHills, terrainTriangles, rapierHeights, minHeightGrid,
  encodePNG16, decodePNG, encodeRAW16, decodeRAW, importHeightmap, exportHeightmap, packTerrain, unpackTerrain, rle, unrle, toBase64, fromBase64,
  foliageGeometry, layerPixels, FOLIAGE_KINDS, LAYER_PATTERNS, initPhysics, brushWeight,
} from '../../src/engine/index';

const sum8 = (t: TerrainData, k: number) => { let s = 0; for (let l = 0; l < 8; l++) s += t.splat[l >> 2][k * 4 + (l & 3)]; return s; };

describe('terrain data', () => {
  it('maps local coordinates to the grid and interpolates heights', () => {
    const t = new TerrainData(5, 40); // cells of 10 m
    t.heights[2 * 5 + 2] = 8; // centre vertex
    expect(t.cell).toBe(10);
    expect(t.heightAt(0, 0)).toBeCloseTo(8);
    expect(t.heightAt(5, 0)).toBeCloseTo(4);
    expect(t.heightAt(-20, -20)).toBe(0);
    expect(t.heightAt(999, 999)).toBe(0); // clamps to the edge
    const n = t.normalAt(5, 0);
    expect(n[0]).toBeGreaterThan(0); // slope falls away to +x
  });

  it('sculpt brushes raise, lower, flatten and smooth within the radius only', () => {
    const t = new TerrainData(65, 64);
    sculpt(t, 'raise', { x: 0, z: 0, radius: 8, strength: 2, falloff: 0.5 });
    expect(t.heightAt(0, 0)).toBeCloseTo(2);
    expect(t.heightAt(20, 20)).toBe(0);
    expect(t.heightAt(7, 0)).toBeLessThan(2);
    sculpt(t, 'lower', { x: 0, z: 0, radius: 8, strength: 1, falloff: 0.5 });
    expect(t.heightAt(0, 0)).toBeCloseTo(1);
    sculpt(t, 'flatten', { x: 0, z: 0, radius: 30, strength: 1, falloff: 0, target: 5 });
    expect(t.heightAt(3, 3)).toBeCloseTo(5);
    // a spike gets pulled towards its neighbours by smooth
    t.heights[32 * 65 + 32] = 50;
    const before = t.heights[32 * 65 + 32];
    sculpt(t, 'smooth', { x: 0, z: 0, radius: 3, strength: 1, falloff: 0 });
    expect(t.heights[32 * 65 + 32]).toBeLessThan(before * 0.5);
    const v0 = t.version;
    sculpt(t, 'noise', { x: 10, z: 10, radius: 6, strength: 1, falloff: 0.5, seed: 4 });
    expect(t.version).toBe(v0 + 1);
    expect(brushWeight(0, 5, 1)).toBe(1);
    expect(brushWeight(5, 5, 1)).toBe(0);
  });

  it('splat painting keeps the 8 weights adding up to 255', () => {
    const t = new TerrainData(65, 64, 64);
    paintSplat(t, 5, { x: 0, z: 0, radius: 10, strength: 0.7, falloff: 0.3 });
    paintSplat(t, 2, { x: 3, z: 0, radius: 10, strength: 0.5, falloff: 0.3 });
    for (let k = 0; k < 64 * 64; k += 37) expect(Math.abs(sum8(t, k) - 255)).toBeLessThanOrEqual(4);
    const c = 32 * 64 + 32;
    expect(t.splat[1][c * 4 + 1]).toBeGreaterThan(50); // layer 5 = second map, green channel
    autoSplat(t, [{ layer: 0 }, { layer: 1, minSlope: 30 }]);
    expect(t.splat[0][0]).toBe(255);
  });

  it('holes affect height queries, raycasts and the triangle mesh', () => {
    const t = new TerrainData(33, 32);
    const full = terrainTriangles(t).indices.length;
    paintHoles(t, { x: 0, z: 0, radius: 3, strength: 1, falloff: 0 }, true);
    expect(t.isHole(0.2, 0.2)).toBe(true);
    expect(t.hasHoles()).toBe(true);
    expect(terrainTriangles(t).indices.length).toBeLessThan(full);
    // a ray straight down through the hole misses; beside it, it hits
    expect(t.raycast(0.2, 10, 0.2, 0, -1, 0)).toBe(-1);
    expect(t.raycast(10, 10, 10, 0, -1, 0)).toBeCloseTo(10, 1);
    paintHoles(t, { x: 0, z: 0, radius: 3, strength: 1, falloff: 0 }, false);
    expect(t.hasHoles()).toBe(false);
  });

  it('raycasts hit hills from a shallow angle without tunnelling', () => {
    const t = new TerrainData(129, 256);
    generateHills(t, 40, 5);
    const d = t.raycast(-120, 60, -120, 1, -0.25, 1);
    expect(d).toBeGreaterThan(0);
    const x = -120 + d / Math.hypot(1, 0.25, 1), y = 60 - (0.25 * d) / Math.hypot(1, 0.25, 1), z = x;
    expect(Math.abs(y - t.heightAt(x, z))).toBeLessThan(0.05);
  });

  it('foliage paints by density, respects slope and erases', () => {
    const t = new TerrainData(65, 128);
    const n = paintFoliage(t, 0, { x: 0, z: 0, radius: 20, strength: 1, falloff: 0, seed: 3 }, { density: 10, minScale: 1, maxScale: 2, maxSlope: 30 });
    // pi * 20^2 / 100 * 10 = ~126 asked
    expect(n).toBeGreaterThan(90);
    expect(n).toBeLessThanOrEqual(126);
    expect(t.foliage[0].count).toBe(n);
    for (let k = 0; k < n; k++) expect(t.foliage[0].data[k * 4 + 3]).toBeGreaterThanOrEqual(1);
    const removed = eraseFoliage(t, 0, { x: 0, z: 0, radius: 10, strength: 1, falloff: 0 });
    expect(removed).toBeGreaterThan(10);
    expect(t.foliage[0].count).toBe(n - removed);
    // a cliff gets nothing
    const c = new TerrainData(65, 64);
    for (let j = 0; j < 65; j++) for (let i = 0; i < 65; i++) c.heights[j * 65 + i] = i * 3;
    expect(paintFoliage(c, 0, { x: 0, z: 0, radius: 10, strength: 1, falloff: 0 }, { density: 20, minScale: 1, maxScale: 1, maxSlope: 30 })).toBe(0);
  });

  it('min-height grid never sits above the real surface', () => {
    const t = new TerrainData(129, 256);
    generateHills(t, 50, 9);
    const B = 16, g = minHeightGrid(t, B);
    for (let k = 0; k < 400; k++) {
      const x = (Math.random() - 0.5) * 255, z = (Math.random() - 0.5) * 255;
      const fx = ((x + 128) / 256) * B, fz = ((z + 128) / 256) * B;
      const i = Math.min(B - 1, Math.floor(fx)), j = Math.min(B - 1, Math.floor(fz)), u = fx - i, v = fz - j;
      const at = (a: number, b: number) => g[b * (B + 1) + a];
      const lo = (at(i, j) * (1 - u) + at(i + 1, j) * u) * (1 - v) + (at(i, j + 1) * (1 - u) + at(i + 1, j + 1) * u) * v;
      expect(lo).toBeLessThanOrEqual(t.heightAt(x, z) + 1e-4);
    }
  });
});

describe('heightmap files', () => {
  it('16-bit PNG round trip keeps 16-bit precision', async () => {
    const w = 17, vals = Array.from({ length: w * w }, (_, i) => (i * 7919 % 65536) / 65535);
    const png = encodePNG16(vals, w, w);
    expect([...png.slice(0, 8)]).toEqual([137, 80, 78, 71, 13, 10, 26, 10]);
    const back = await decodePNG(png);
    expect(back.width).toBe(w);
    for (let i = 0; i < vals.length; i++) expect(Math.abs(back.values[i] - vals[i])).toBeLessThan(1 / 65535 + 1e-9);
  });

  it('RAW 16-bit and 8-bit are told apart by size', () => {
    const vals = [0, 0.25, 0.5, 1];
    const r = decodeRAW(encodeRAW16(vals));
    expect(r.res).toBe(2);
    expect(r.values[1]).toBeCloseTo(0.25, 4);
    const r8 = decodeRAW(new Uint8Array([0, 255, 128, 64, 1, 2, 3, 4, 5]));
    expect(r8.res).toBe(3);
    expect(() => decodeRAW(new Uint8Array(7))).toThrow();
  });

  it('export then import restores the terrain (resampled when sizes differ)', async () => {
    const a = new TerrainData(65, 128);
    generateHills(a, 30, 2);
    const e = exportHeightmap(a, 'png');
    const b = new TerrainData(65, 128);
    await importHeightmap(b, e.bytes, e.max - e.min);
    for (let i = 0; i < a.heights.length; i += 97) expect(b.heights[i] + e.min).toBeCloseTo(a.heights[i], 2);
    const c = new TerrainData(129, 128);
    await importHeightmap(c, exportHeightmap(a, 'raw').bytes, e.max - e.min);
    expect(c.heightAt(10, 10) + e.min).toBeCloseTo(a.heightAt(10, 10), 0);
  });
});

describe('terrain storage', () => {
  it('base64 and RLE round trip', () => {
    const b = Uint8Array.from({ length: 1000 }, (_, i) => (i < 600 ? 7 : i % 13));
    expect([...fromBase64(toBase64(b))]).toEqual([...b]);
    const r = rle(b);
    expect(r.length).toBeLessThan(b.length);
    expect([...unrle(r, b.length)]).toEqual([...b]);
  });

  it('pack/unpack keeps heights, splat, holes and foliage', () => {
    const t = new TerrainData(65, 100);
    generateHills(t, 25, 1);
    paintSplat(t, 3, { x: 5, z: 5, radius: 10, strength: 1, falloff: 0.2 });
    paintHoles(t, { x: -20, z: 10, radius: 4, strength: 1, falloff: 0 }, true);
    paintFoliage(t, 1, { x: 0, z: 0, radius: 15, strength: 1, falloff: 0 }, { density: 5, minScale: 1, maxScale: 1.5, maxSlope: 89 });
    const s = packTerrain(t);
    const u = unpackTerrain(s, 100);
    const [lo, hi] = t.minMax();
    for (let i = 0; i < t.heights.length; i++) expect(Math.abs(u.heights[i] - t.heights[i])).toBeLessThanOrEqual((hi - lo) / 65535 + 1e-4);
    expect([...u.splat[0]]).toEqual([...t.splat[0]]);
    expect([...u.holes]).toEqual([...t.holes]);
    expect(u.foliage[1].count).toBe(t.foliage[1].count);
    expect(u.foliage[1].data[2]).toBeCloseTo(t.foliage[1].data[2]);
    // a 257 terrain packs to a few hundred kB, not megabytes
    const big = new TerrainData(257, 256);
    generateHills(big, 40, 3);
    expect(packTerrain(big).length).toBeLessThan(400_000);
  });
});

describe('terrain physics', () => {
  beforeAll(async () => { await initPhysics(); });

  it('the Rapier heightfield matches heightAt (orientation check)', () => {
    const t = new TerrainData(33, 64);
    // a ramp along x plus a bump at (+16, -16): asymmetric on both axes
    for (let j = 0; j < 33; j++) for (let i = 0; i < 33; i++) t.heights[j * 33 + i] = i * 0.5 + Math.max(0, 6 - Math.hypot(i - 24, j - 8)) * 2;
    const world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
    const c = world.createCollider(RAPIER.ColliderDesc.heightfield(32, 32, rapierHeights(t), { x: 64, y: 1, z: 64 }));
    expect(c).toBeTruthy();
    world.step(); // scene queries see colliders after a step
    for (const [x, z] of [[-25, -25], [16, -16], [10, 20], [-5, 3], [28, -30]]) {
      const hit = world.castRay(new RAPIER.Ray({ x, y: 100, z }, { x: 0, y: -1, z: 0 }), 200, true);
      expect(hit).toBeTruthy();
      expect(100 - hit!.timeOfImpact).toBeCloseTo(t.heightAt(x, z), 1);
    }
    world.free();
  });
});

describe('terrain art', () => {
  it('every foliage kind builds a mesh standing on y = 0 with colours', () => {
    for (const k of FOLIAGE_KINDS) {
      const g = foliageGeometry(k, '', 2);
      expect(g.attributes.position.count).toBeGreaterThan(8);
      expect(g.attributes.color).toBeTruthy();
      expect(g.boundingBox!.min.y).toBeGreaterThan(-0.6);
      expect(g.boundingBox!.max.y).toBeGreaterThan(0.2);
    }
  });

  it('layer textures tile (left edge continues the right edge)', () => {
    for (const p of LAYER_PATTERNS) {
      const S = 64, px = layerPixels(p, '#556644', '#99aa77', S, 3);
      let diff = 0;
      for (let y = 0; y < S; y++) diff += Math.abs(px[(y * S) * 4] - px[(y * S + S - 1) * 4]);
      // neighbouring pixels across the seam differ about as much as neighbours elsewhere
      let inner = 0;
      for (let y = 0; y < S; y++) inner += Math.abs(px[(y * S + 31) * 4] - px[(y * S + 32) * 4]);
      expect(diff).toBeLessThan(inner * 3 + S * 12);
    }
  });
});
