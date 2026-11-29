import * as THREE from 'three';
import { noise3 } from './curves';

/**
 * Procedural particle sprites, drawn once into canvases (no image files, no licences to track).
 * Looks with several frames are laid out as a grid, row 0 at the top, for texture sheet animation.
 */
export interface SpriteSheet { texture: THREE.Texture; cols: number; rows: number }

const cache = new Map<string, SpriteSheet>();

function fbm(x: number, y: number, z: number) {
  return noise3(x, y, z) * 0.55 + noise3(x * 2.1, y * 2.1, z + 9) * 0.28 + noise3(x * 4.3, y * 4.3, z + 17) * 0.17;
}

type Painter = (u: number, v: number, frame: number) => [number, number, number, number];

function paint(cols: number, rows: number, cell: number, fn: Painter): THREE.Texture {
  const w = cols * cell, h = rows * cell;
  const cv = document.createElement('canvas');
  cv.width = w; cv.height = h;
  const ctx = cv.getContext('2d')!;
  const img = ctx.createImageData(w, h);
  for (let fy = 0; fy < rows; fy++)
    for (let fx = 0; fx < cols; fx++) {
      const frame = fy * cols + fx;
      for (let y = 0; y < cell; y++)
        for (let x = 0; x < cell; x++) {
          // u,v in -1..1 with v up
          const u = ((x + 0.5) / cell) * 2 - 1, v = 1 - ((y + 0.5) / cell) * 2;
          const [r, g, b, a] = fn(u, v, frame);
          const o = ((fy * cell + y) * w + fx * cell + x) * 4;
          img.data[o] = r * 255; img.data[o + 1] = g * 255; img.data[o + 2] = b * 255; img.data[o + 3] = Math.max(0, Math.min(1, a)) * 255;
        }
    }
  ctx.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.NoColorSpace;
  t.generateMipmaps = true;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.needsUpdate = true;
  return t;
}

const sat = (x: number) => Math.max(0, Math.min(1, x));
const smooth = (a: number, b: number, x: number) => { const t = sat((x - a) / (b - a)); return t * t * (3 - 2 * t); };

const LOOKS: Record<string, () => SpriteSheet> = {
  soft: () => ({ cols: 1, rows: 1, texture: paint(1, 1, 64, (u, v) => { const r = Math.hypot(u, v); const a = Math.exp(-r * r * 4.5) * (1 - smooth(0.85, 1, r)); return [1, 1, 1, a]; }) }),
  spark: () => ({ cols: 1, rows: 1, texture: paint(1, 1, 32, (u, v) => { const r = Math.hypot(u * 1.6, v); const a = sat(1 - r) ** 2.2; return [1, 1, 1, a]; }) }),
  drop: () => ({ cols: 1, rows: 1, texture: paint(1, 1, 32, (u, v) => { const a = sat(1 - Math.abs(u) * 2.4) * sat(1 - Math.abs(v)) * (0.6 + 0.4 * (v + 1) / 2); return [1, 1, 1, a]; }) }),
  ring: () => ({ cols: 1, rows: 1, texture: paint(1, 1, 64, (u, v) => { const r = Math.hypot(u, v); const a = Math.exp(-((r - 0.75) ** 2) * 160); return [1, 1, 1, a]; }) }),
  star: () => ({ cols: 1, rows: 1, texture: paint(1, 1, 64, (u, v) => {
    const r = Math.hypot(u, v);
    const rays = Math.exp(-Math.abs(u) * 18) * sat(1 - Math.abs(v)) + Math.exp(-Math.abs(v) * 18) * sat(1 - Math.abs(u));
    const a = sat(Math.exp(-r * r * 14) + rays * 0.8);
    return [1, 1, 1, a];
  }) }),
  smoke: () => ({ cols: 2, rows: 2, texture: paint(2, 2, 96, (u, v, f) => {
    const r = Math.hypot(u, v);
    const n = fbm(u * 2.2 + f * 7.3, v * 2.2 - f * 3.1, f * 1.7) * 0.5 + 0.5;
    const a = sat((1 - smooth(0.35, 1, r + (n - 0.5) * 0.5)) * (0.45 + n * 0.75));
    const shade = 0.72 + 0.28 * sat(v * 0.5 + 0.5) * n;
    return [shade, shade, shade, a];
  }) }),
  flame: () => ({ cols: 4, rows: 4, texture: paint(4, 4, 64, (u, v, f) => {
    // a tongue of flame: wider at the bottom, licking upward, the noise scrolls with the frame
    const t = f / 16;
    const n = fbm(u * 2.5, v * 2.5 - t * 6, t * 3) * 0.5 + 0.5;
    const w = 0.55 + 0.25 * (1 - (v + 1) / 2);
    const d = Math.hypot(u / w, (v + 0.2) * 0.9) + (n - 0.5) * 0.7 - (1 - t) * 0.1;
    const a = sat(1 - smooth(0.25, 0.95, d)) * (0.55 + 0.45 * n);
    const core = sat(1 - d * 1.6);
    return [1, 0.75 + 0.25 * core, 0.45 + 0.55 * core, a];
  }) }),
};

/** The sprite sheet for a built-in look (made once, shared by every emitter). */
export function spriteSheet(look: string): SpriteSheet {
  let s = cache.get(look);
  if (!s) {
    s = (LOOKS[look] ?? LOOKS.soft)();
    cache.set(look, s);
  }
  return s;
}

/** Built-in sprite looks, for the editor. */
export const SPRITE_LOOKS = Object.keys(LOOKS);
