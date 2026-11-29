/**
 * Procedural, licence-clean terrain art: tileable ground textures for the splat layers and vertex-coloured
 * meshes for foliage (trees, bushes, rocks, grass, flowers). No downloads, nothing third party.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { terrainRng } from './heightfield';

export const LAYER_PATTERNS = ['grass', 'rock', 'dirt', 'sand', 'snow', 'gravel', 'moss', 'mud', 'flat'] as const;
export type LayerPattern = (typeof LAYER_PATTERNS)[number];

/** Tileable value noise: lattice wraps every `period` cells. */
function pnoise(x: number, y: number, period: number, seed: number) {
  const h = (i: number, j: number) => {
    i = ((i % period) + period) % period; j = ((j % period) + period) % period;
    let n = (i * 374761393 + j * 668265263 + seed * 982451653) | 0;
    n = Math.imul(n ^ (n >>> 13), 1274126177);
    return ((n ^ (n >>> 16)) >>> 0) / 4294967295;
  };
  const i = Math.floor(x), j = Math.floor(y), fx = x - i, fy = y - j;
  const u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy);
  return (h(i, j) * (1 - u) + h(i + 1, j) * u) * (1 - v) + (h(i, j + 1) * (1 - u) + h(i + 1, j + 1) * u) * v;
}
function pfbm(x: number, y: number, period: number, oct: number, seed: number) {
  let s = 0, a = 0.5, f = 1, n = 0;
  for (let o = 0; o < oct; o++) { s += a * pnoise(x * f, y * f, period * f, seed + o * 31); n += a; a *= 0.5; f *= 2; }
  return s / n;
}
/** Tileable cellular noise (distance to nearest feature point, 0..~1). */
function pcell(x: number, y: number, period: number, seed: number) {
  const i = Math.floor(x), j = Math.floor(y);
  let best = 9;
  for (let dj = -1; dj <= 1; dj++)
    for (let di = -1; di <= 1; di++) {
      const ci = i + di, cj = j + dj;
      const wi = ((ci % period) + period) % period, wj = ((cj % period) + period) % period;
      const r = terrainRng(wi * 7919 + wj * 104729 + seed)();
      const r2 = terrainRng(wi * 15485863 + wj * 32452843 + seed + 1)();
      best = Math.min(best, Math.hypot(ci + r - x, cj + r2 - y));
    }
  return best;
}

/**
 * RGBA pixels (size x size, tileable) for a ground layer. Alpha carries a height-ish value that the shader
 * uses for height-blended transitions between layers.
 */
export function layerPixels(pattern: string, color: string, color2: string, size = 256, seed = 1): Uint8Array {
  const a = new THREE.Color(color), b = new THREE.Color(color2 || color);
  const out = new Uint8Array(size * size * 4);
  const c = new THREE.Color();
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const u = (x / size) * 8, v = (y / size) * 8;
      let t = 0, hgt = 0.5, shade = 1;
      switch (pattern) {
        case 'grass': {
          const n = pfbm(u, v, 8, 4, seed);
          const blades = pnoise(u * 16, v * 3, 128, seed + 4);
          t = n * 0.7 + blades * 0.3; hgt = blades; shade = 0.8 + blades * 0.35;
          break;
        }
        case 'rock': {
          const n = pfbm(u, v, 8, 5, seed);
          const cr = pcell(u * 1.5, v * 1.5, 12, seed);
          t = n; hgt = n * 0.6 + Math.min(1, cr) * 0.4; shade = 0.7 + n * 0.5 - (cr < 0.12 ? 0.35 : 0);
          break;
        }
        case 'dirt': {
          const n = pfbm(u, v, 8, 5, seed);
          const pebble = pcell(u * 4, v * 4, 32, seed + 2);
          t = n; hgt = 1 - Math.min(1, pebble * 1.5); shade = 0.85 + n * 0.3 + (pebble < 0.18 ? 0.12 : 0);
          break;
        }
        case 'sand': {
          const ripple = Math.sin((v + pfbm(u, v, 8, 3, seed) * 2.5) * Math.PI * 2 * 2) * 0.5 + 0.5;
          const grain = pnoise(u * 32, v * 32, 256, seed + 1);
          t = ripple * 0.6 + grain * 0.4; hgt = ripple * 0.5; shade = 0.9 + grain * 0.15;
          break;
        }
        case 'snow': {
          const n = pfbm(u, v, 8, 4, seed);
          t = n; hgt = n; shade = 0.94 + n * 0.08;
          break;
        }
        case 'gravel': {
          const cell = pcell(u * 3, v * 3, 24, seed);
          const n = pfbm(u, v, 8, 3, seed + 9);
          t = n; hgt = 1 - Math.min(1, cell * 1.4); shade = 0.6 + hgt * 0.55;
          break;
        }
        case 'moss': {
          const n = pfbm(u * 1.5, v * 1.5, 12, 5, seed);
          t = n; hgt = n; shade = 0.75 + n * 0.45;
          break;
        }
        case 'mud': {
          const n = pfbm(u, v, 8, 4, seed);
          const wet = pnoise(u * 0.5, v * 0.5, 4, seed + 3);
          t = n; hgt = n * 0.4; shade = 0.7 + n * 0.25 - (wet > 0.6 ? 0.15 : 0);
          break;
        }
        default: t = 0.5; hgt = 0.5; shade = 1;
      }
      c.copy(a).lerp(b, Math.max(0, Math.min(1, t))).multiplyScalar(shade);
      const k = (y * size + x) * 4;
      // colours are authored in sRGB; the texture is marked sRGB so the GPU linearises them
      out[k] = Math.min(255, c.r * 255); out[k + 1] = Math.min(255, c.g * 255); out[k + 2] = Math.min(255, c.b * 255);
      out[k + 3] = Math.round(Math.max(0, Math.min(1, hgt)) * 255);
    }
  return out;
}

// ---------------- foliage meshes ----------------

export const FOLIAGE_KINDS = ['pine', 'broadleaf', 'bush', 'rock', 'grass', 'flower', 'deadtree'] as const;
export type FoliageKind = (typeof FOLIAGE_KINDS)[number];

function colorize(g: THREE.BufferGeometry, col: THREE.Color, jitter = 0.08, rand = Math.random, bottomDark = 0) {
  const n = g.attributes.position.count;
  const c = new Float32Array(n * 3);
  g.computeBoundingBox();
  const bb = g.boundingBox!;
  for (let i = 0; i < n; i++) {
    const y = g.attributes.position.getY(i);
    const k = 1 - bottomDark * (1 - (y - bb.min.y) / Math.max(1e-3, bb.max.y - bb.min.y));
    const j = 1 + (rand() - 0.5) * jitter;
    c[i * 3] = col.r * k * j; c[i * 3 + 1] = col.g * k * j; c[i * 3 + 2] = col.b * k * j;
  }
  g.setAttribute('color', new THREE.BufferAttribute(c, 3));
  return g;
}

function clean(g: THREE.BufferGeometry) {
  const out = g.index ? g.toNonIndexed() : g;
  for (const k of Object.keys(out.attributes)) if (!['position', 'normal', 'color'].includes(k)) out.deleteAttribute(k);
  return out;
}

function lumpy(g: THREE.BufferGeometry, amount: number, rand: () => number) {
  const p = g.attributes.position;
  const offs = new Map<string, number>();
  for (let i = 0; i < p.count; i++) {
    const key = `${p.getX(i).toFixed(3)},${p.getY(i).toFixed(3)},${p.getZ(i).toFixed(3)}`;
    let o = offs.get(key);
    if (o === undefined) offs.set(key, (o = 1 + (rand() - 0.5) * amount));
    p.setXYZ(i, p.getX(i) * o, p.getY(i) * o, p.getZ(i) * o);
  }
  g.computeVertexNormals();
  return g;
}

/**
 * A foliage mesh with vertex colours, base at y = 0. `color` tints leaves (or the rock); sizes are metres at scale 1.
 */
export function foliageGeometry(kind: string, color = '', seed = 1): THREE.BufferGeometry {
  const rand = terrainRng(seed * 7 + 3);
  const parts: THREE.BufferGeometry[] = [];
  const bark = new THREE.Color('#5a4030');
  const leaf = new THREE.Color(color || (kind === 'pine' ? '#2f5a34' : kind === 'bush' ? '#4f7a3a' : kind === 'rock' ? '#8a8578' : kind === 'grass' ? '#6f9a45' : '#4f8a3e'));
  switch (kind) {
    case 'pine': {
      parts.push(colorize(new THREE.CylinderGeometry(0.12, 0.22, 2.4, 7).translate(0, 1.2, 0), bark, 0.1, rand));
      for (let i = 0; i < 4; i++) {
        const r = 1.6 - i * 0.33, h = 2.2 - i * 0.3, y = 1.4 + i * 1.15;
        parts.push(colorize(lumpy(new THREE.ConeGeometry(r, h, 9, 2).translate(0, y + h / 2, 0), 0.15, rand), leaf.clone().multiplyScalar(0.85 + i * 0.08), 0.12, rand, 0.35));
      }
      break;
    }
    case 'broadleaf': {
      parts.push(colorize(new THREE.CylinderGeometry(0.16, 0.3, 3, 7).translate(0, 1.5, 0), bark, 0.1, rand));
      parts.push(colorize(new THREE.CylinderGeometry(0.06, 0.12, 1.6, 5).rotateZ(0.7).translate(0.55, 3.1, 0), bark, 0.1, rand));
      for (let i = 0; i < 6; i++) {
        const a = rand() * Math.PI * 2, r = i === 0 ? 0 : 0.8 + rand() * 0.6;
        const s = i === 0 ? 1.7 : 1 + rand() * 0.5;
        parts.push(colorize(lumpy(new THREE.IcosahedronGeometry(s, 1).translate(Math.cos(a) * r, 3.8 + rand() * 1.2 + (i === 0 ? 0.6 : 0), Math.sin(a) * r), 0.3, rand), leaf.clone().multiplyScalar(0.85 + rand() * 0.25), 0.15, rand, 0.4));
      }
      break;
    }
    case 'deadtree': {
      parts.push(colorize(new THREE.CylinderGeometry(0.1, 0.25, 4, 6).translate(0, 2, 0), bark, 0.15, rand));
      for (let i = 0; i < 4; i++) {
        const g = new THREE.CylinderGeometry(0.03, 0.08, 1.6, 4).translate(0, 0.8, 0).rotateZ(0.6 + rand() * 0.5).rotateY(rand() * Math.PI * 2).translate(0, 1.8 + i * 0.6, 0);
        parts.push(colorize(g, bark, 0.15, rand));
      }
      break;
    }
    case 'bush': {
      for (let i = 0; i < 4; i++) {
        const a = rand() * Math.PI * 2, r = i === 0 ? 0 : 0.35 + rand() * 0.3;
        parts.push(colorize(lumpy(new THREE.IcosahedronGeometry(0.55 + rand() * 0.25, 1).translate(Math.cos(a) * r, 0.45 + rand() * 0.2, Math.sin(a) * r), 0.35, rand), leaf.clone().multiplyScalar(0.85 + rand() * 0.3), 0.15, rand, 0.45));
      }
      break;
    }
    case 'rock': {
      const g = lumpy(new THREE.IcosahedronGeometry(0.8, 2), 0.45, rand);
      g.scale(1, 0.6 + rand() * 0.3, 0.8 + rand() * 0.4).translate(0, 0.25, 0);
      parts.push(colorize(g, leaf, 0.25, rand, 0.25));
      break;
    }
    case 'grass':
    case 'flower': {
      // a clump of thin bent blades (two triangles each), both faces drawn by the material
      const pos: number[] = [];
      const blades = kind === 'grass' ? 9 : 6;
      for (let i = 0; i < blades; i++) {
        const a = rand() * Math.PI * 2, r = rand() * 0.18, h = 0.35 + rand() * 0.4, w = 0.035 + rand() * 0.02;
        const x = Math.cos(a) * r, z = Math.sin(a) * r, lean = (rand() - 0.5) * 0.3, dir = rand() * Math.PI;
        const cx = Math.cos(dir) * w, cz = Math.sin(dir) * w;
        const tx = x + Math.cos(a) * lean, tz = z + Math.sin(a) * lean;
        pos.push(x - cx, 0, z - cz, x + cx, 0, z + cz, (x + tx) / 2 + cx * 0.6, h * 0.55, (z + tz) / 2 + cz * 0.6);
        pos.push(x - cx, 0, z - cz, (x + tx) / 2 + cx * 0.6, h * 0.55, (z + tz) / 2 + cz * 0.6, tx, h, tz);
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.computeVertexNormals();
      // grass normals point up so it lights like the ground under it
      const nrm = g.attributes.normal;
      for (let i = 0; i < nrm.count; i++) nrm.setXYZ(i, nrm.getX(i) * 0.3, 1, nrm.getZ(i) * 0.3);
      parts.push(colorize(g, leaf, 0.2, rand, 0.55));
      if (kind === 'flower') {
        const petals = [new THREE.Color('#f2d04a'), new THREE.Color('#e86aa0'), new THREE.Color('#f4f1ea'), new THREE.Color('#9b7bea')];
        for (let i = 0; i < 3; i++) {
          const a = rand() * Math.PI * 2, r = rand() * 0.15;
          parts.push(colorize(new THREE.IcosahedronGeometry(0.06, 0).translate(Math.cos(a) * r, 0.45 + rand() * 0.2, Math.sin(a) * r), petals[Math.floor(rand() * petals.length)], 0.1, rand));
        }
      }
      break;
    }
    default:
      parts.push(colorize(new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0), leaf));
  }
  const merged = mergeGeometries(parts.map(clean), false)!;
  merged.computeBoundingBox();
  merged.computeBoundingSphere();
  return merged;
}

/** Defaults per kind: LOD ratios, screen sizes, wind, shadows, impostor. */
export function foliageDefaults(kind: string) {
  switch (kind) {
    case 'grass':
    case 'flower':
      return { ratios: [] as number[], screens: [0], wind: 1, shadow: false, impostor: false, cullDistance: 70, cullScreen: 0.012 };
    case 'rock':
      return { ratios: [0.35, 0.1], screens: [0, 0.06, 0.02], wind: 0, shadow: true, impostor: false, cullDistance: 500, cullScreen: 0.004 };
    case 'bush':
      return { ratios: [0.35, 0.12], screens: [0, 0.06, 0.02], wind: 0.35, shadow: true, impostor: false, cullDistance: 260, cullScreen: 0.006 };
    default:
      return { ratios: [0.35, 0.12], screens: [0, 0.12, 0.05], wind: 0.12, shadow: true, impostor: true, cullDistance: 1600, cullScreen: 0.0035 };
  }
}
