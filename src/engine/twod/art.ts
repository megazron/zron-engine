/**
 * Built-in pixel art, drawn in code at load time (no image files, nothing third-party):
 * - `proc:tiles-<theme>`: a 8x4 tileset of 16 px tiles (themes: meadow, snow, desert, cave, castle, neon).
 * - `proc:sprite-<name>`: sprite sheets of 16 px frames, laid out in one row (see `SPRITE_SHEETS` for the
 *   frame count and the clips of each).
 *
 * Tile ids (the same in every theme): 0 ground top, 1 ground, 2 stone, 3 brick, 4 plank, 5 ice, 6 water,
 * 7 spikes, 8 ground top-left, 9 ground top-right, 10 dark ground, 11 mossy stone, 12 crate, 13 metal,
 * 14 lava, 15 cloud, 16 bush, 17 flowers, 18 pebble, 19 sign, 20 ladder, 21 door, 22 flag pole, 23 torch,
 * 24 sky, 25 stars, 26 hill left, 27 hill, 28 hill right, 29 wall back, 30 window, 31 empty-ish grass.
 */
import * as THREE from 'three';
import { rng } from '../math';

export const TILE = { top: 0, ground: 1, stone: 2, brick: 3, plank: 4, ice: 5, water: 6, spikes: 7, topLeft: 8, topRight: 9, dark: 10, moss: 11, crate: 12, metal: 13, lava: 14, cloud: 15, bush: 16, flowers: 17, pebble: 18, sign: 19, ladder: 20, door: 21, pole: 22, torch: 23, sky: 24, stars: 25, hillL: 26, hill: 27, hillR: 28, wallBack: 29, window: 30, tuft: 31 } as const;
/** Tiles that are decoration or liquid by default (not solid). */
export const NON_SOLID_TILES = [6, 7, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30, 31];
export const TILE_THEMES = ['meadow', 'snow', 'desert', 'cave', 'castle', 'neon'] as const;

/** Every built-in sprite sheet: frames in one row, and the animation clips for SpriteAnimator. */
export const SPRITE_SHEETS: Record<string, { frames: number; clips: Record<string, { from: number; to: number; fps: number; loop?: boolean }> }> = {
  hero: { frames: 8, clips: { idle: { from: 0, to: 1, fps: 2.5 }, run: { from: 2, to: 5, fps: 12 }, jump: { from: 6, to: 6, fps: 1 }, fall: { from: 7, to: 7, fps: 1 } } },
  slime: { frames: 4, clips: { idle: { from: 0, to: 3, fps: 6 } } },
  bat: { frames: 2, clips: { idle: { from: 0, to: 1, fps: 8 } } },
  coin: { frames: 6, clips: { idle: { from: 0, to: 5, fps: 10 } } },
  gem: { frames: 4, clips: { idle: { from: 0, to: 3, fps: 6 } } },
  heart: { frames: 2, clips: { idle: { from: 0, to: 1, fps: 3 } } },
  flag: { frames: 2, clips: { idle: { from: 0, to: 1, fps: 4 } } },
  crate: { frames: 1, clips: {} },
  ball: { frames: 1, clips: {} },
  plank: { frames: 1, clips: {} },
  star: { frames: 4, clips: { idle: { from: 0, to: 3, fps: 8 } } },
  spark: { frames: 4, clips: { idle: { from: 0, to: 3, fps: 16, loop: false } } },
  ship: { frames: 2, clips: { idle: { from: 0, to: 1, fps: 10 } } },
  bug: { frames: 2, clips: { idle: { from: 0, to: 1, fps: 8 } } },
  car: { frames: 1, clips: {} },
  bolt: { frames: 1, clips: {} },
};

const PAL: Record<string, { top: string; topHi: string; ground: string; groundDk: string; stone: string; sky: string; accent: string }> = {
  meadow: { top: '#4cc76a', topHi: '#8be36b', ground: '#7a5a3e', groundDk: '#5a3f2a', stone: '#8a8a92', sky: '#7cc4f0', accent: '#ffc23d' },
  snow: { top: '#eef4fa', topHi: '#ffffff', ground: '#6c7a8e', groundDk: '#4a5668', stone: '#9aa4b4', sky: '#b8d4ec', accent: '#2bb8ff' },
  desert: { top: '#e8c47a', topHi: '#f6dca0', ground: '#b4834e', groundDk: '#8a5e34', stone: '#a08a70', sky: '#f0c890', accent: '#ff6b3d' },
  cave: { top: '#7a6aa8', topHi: '#a08ad0', ground: '#3e3652', groundDk: '#2a243a', stone: '#5a5470', sky: '#1a1626', accent: '#3dfa9a' },
  castle: { top: '#8a8a96', topHi: '#b0b0bc', ground: '#55525e', groundDk: '#3a3842', stone: '#6e6c78', sky: '#2a3040', accent: '#ffc23d' },
  neon: { top: '#3dfa9a', topHi: '#a8ffd4', ground: '#141a24', groundDk: '#0a0e14', stone: '#1e2836', sky: '#07090f', accent: '#ff3dd0' },
};

function cv(w: number, h: number): [any, CanvasRenderingContext2D] {
  const c: any = typeof document !== 'undefined' ? Object.assign(document.createElement('canvas'), { width: w, height: h }) : new OffscreenCanvas(w, h);
  const x = c.getContext('2d') as CanvasRenderingContext2D;
  x.imageSmoothingEnabled = false;
  return [c, x];
}

function texture(c: any): THREE.Texture {
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.magFilter = THREE.NearestFilter;
  t.minFilter = THREE.NearestFilter;
  t.generateMipmaps = false;
  return t;
}

/** `proc:tiles-*` or `proc:sprite-*` -> texture, or null when the name is not pixel art. */
export function pixelTexture(name: string): THREE.Texture | null {
  if (name.startsWith('tiles-')) return texture(drawTiles(name.slice(6)));
  if (name.startsWith('sprite-')) { const c = drawSprite(name.slice(7)); return c ? texture(c) : null; }
  return null;
}

// ---------------------------------------------------------------- tiles

export function drawTiles(theme: string) {
  const P = PAL[theme] ?? PAL.meadow;
  const T = 16;
  const [c, x] = cv(8 * T, 4 * T);
  const r = rng(theme.length * 131 + 7);
  const px = (ox: number, oy: number, X: number, Y: number, w: number, h: number, col: string) => { x.fillStyle = col; x.fillRect(ox + X, oy + Y, w, h); };
  const speckle = (ox: number, oy: number, col: string, n: number, y0 = 0) => { for (let i = 0; i < n; i++) px(ox, oy, Math.floor(r() * 16), y0 + Math.floor(r() * (16 - y0)), 1, 1, col); };
  const at = (id: number): [number, number] => [(id % 8) * T, Math.floor(id / 8) * T];
  const ground = (id: number) => { const [ox, oy] = at(id); px(ox, oy, 0, 0, 16, 16, P.ground); speckle(ox, oy, P.groundDk, 18); speckle(ox, oy, shade(P.ground, 1.15), 8); };
  const top = (id: number, edge: 'l' | 'r' | '') => {
    ground(id);
    const [ox, oy] = at(id);
    px(ox, oy, 0, 0, 16, 5, P.top);
    px(ox, oy, 0, 0, 16, 1, P.topHi);
    for (let i = 0; i < 16; i += 2) px(ox, oy, i, 5, 1, 1 + Math.floor(r() * 2), P.top);
    if (edge === 'l') { px(ox, oy, 0, 0, 1, 16, P.groundDk); px(ox, oy, 0, 0, 2, 6, P.top); }
    if (edge === 'r') { px(ox, oy, 15, 0, 1, 16, P.groundDk); px(ox, oy, 14, 0, 2, 6, P.top); }
  };
  top(TILE.top, '');
  ground(TILE.ground);
  top(TILE.topLeft, 'l');
  top(TILE.topRight, 'r');
  { const [ox, oy] = at(TILE.dark); px(ox, oy, 0, 0, 16, 16, P.groundDk); speckle(ox, oy, shade(P.groundDk, 0.7), 20); }
  const stone = (id: number, moss: boolean) => {
    const [ox, oy] = at(id);
    px(ox, oy, 0, 0, 16, 16, P.stone);
    px(ox, oy, 0, 7, 16, 1, shade(P.stone, 0.7)); px(ox, oy, 0, 15, 16, 1, shade(P.stone, 0.7));
    px(ox, oy, 7, 0, 1, 7, shade(P.stone, 0.7)); px(ox, oy, 3, 8, 1, 7, shade(P.stone, 0.7)); px(ox, oy, 12, 8, 1, 7, shade(P.stone, 0.7));
    px(ox, oy, 0, 0, 16, 1, shade(P.stone, 1.25));
    if (moss) { for (let i = 0; i < 16; i++) if (r() > 0.4) px(ox, oy, i, 0, 1, 1 + Math.floor(r() * 3), P.top); }
  };
  stone(TILE.stone, false);
  stone(TILE.moss, true);
  { const [ox, oy] = at(TILE.brick); const b = '#a8503c'; px(ox, oy, 0, 0, 16, 16, b); for (let y = 0; y < 16; y += 4) { px(ox, oy, 0, y + 3, 16, 1, '#6a2e22'); for (let k = (y / 4) % 2 ? 4 : 0; k < 16; k += 8) px(ox, oy, k, y, 1, 3, '#6a2e22'); } px(ox, oy, 0, 0, 16, 1, '#d07a5e'); }
  { const [ox, oy] = at(TILE.plank); px(ox, oy, 0, 0, 16, 6, '#a8743e'); px(ox, oy, 0, 0, 16, 1, '#d8a060'); px(ox, oy, 0, 5, 16, 1, '#6a4422'); px(ox, oy, 3, 2, 1, 1, '#6a4422'); px(ox, oy, 12, 2, 1, 1, '#6a4422'); }
  { const [ox, oy] = at(TILE.ice); px(ox, oy, 0, 0, 16, 16, '#a8e0f8'); px(ox, oy, 0, 0, 16, 2, '#e8f8ff'); px(ox, oy, 3, 4, 6, 1, '#e8f8ff'); px(ox, oy, 9, 9, 4, 1, '#e8f8ff'); }
  { const [ox, oy] = at(TILE.water); px(ox, oy, 0, 0, 16, 16, 'rgba(43,140,230,0.75)'); for (let i = 0; i < 16; i += 4) px(ox, oy, i, 1, 2, 1, '#bfe8ff'); }
  { const [ox, oy] = at(TILE.spikes); for (let i = 0; i < 4; i++) { for (let k = 0; k < 8; k++) px(ox, oy, i * 4 + 2 - Math.floor(k / 4), 8 + k, 1 + Math.floor(k / 2), 1, k < 2 ? '#ffffff' : '#b8c0cc'); } px(ox, oy, 0, 15, 16, 1, '#6a7280'); }
  { const [ox, oy] = at(TILE.crate); px(ox, oy, 0, 0, 16, 16, '#b07a3e'); px(ox, oy, 0, 0, 16, 2, '#6a4422'); px(ox, oy, 0, 14, 16, 2, '#6a4422'); px(ox, oy, 0, 0, 2, 16, '#6a4422'); px(ox, oy, 14, 0, 2, 16, '#6a4422'); for (let k = 2; k < 14; k++) px(ox, oy, k, k, 2, 1, '#6a4422'); }
  { const [ox, oy] = at(TILE.metal); px(ox, oy, 0, 0, 16, 16, '#6a7280'); px(ox, oy, 0, 0, 16, 1, '#a4acb8'); px(ox, oy, 0, 15, 16, 1, '#3a4048'); for (const [a, b] of [[2, 2], [13, 2], [2, 13], [13, 13]]) px(ox, oy, a, b, 1, 1, '#d0d6de'); }
  { const [ox, oy] = at(TILE.lava); px(ox, oy, 0, 0, 16, 16, '#ff5a1e'); speckle(ox, oy, '#ffc23d', 30); px(ox, oy, 0, 0, 16, 2, '#ffe08a'); }
  { const [ox, oy] = at(TILE.cloud); x.fillStyle = 'rgba(255,255,255,0.9)'; x.beginPath(); x.arc(ox + 5, oy + 10, 4, 0, 7); x.arc(ox + 9, oy + 8, 5, 0, 7); x.arc(ox + 12, oy + 11, 3, 0, 7); x.fill(); }
  { const [ox, oy] = at(TILE.bush); for (let i = 0; i < 40; i++) { const a = r() * Math.PI, d = r() * 7; px(ox, oy, Math.round(8 + Math.cos(a) * d), Math.round(15 - Math.sin(a) * d * 0.9), 1, 1, r() > 0.3 ? P.top : P.topHi); } }
  { const [ox, oy] = at(TILE.flowers); for (const fx of [3, 8, 12]) { px(ox, oy, fx, 11, 1, 5, '#3a8a4a'); px(ox, oy, fx - 1, 9, 3, 3, fx === 8 ? '#ffc23d' : '#f57ab6'); px(ox, oy, fx, 10, 1, 1, '#ffffff'); } }
  { const [ox, oy] = at(TILE.pebble); px(ox, oy, 5, 12, 6, 4, P.stone); px(ox, oy, 6, 12, 3, 1, shade(P.stone, 1.3)); }
  { const [ox, oy] = at(TILE.sign); px(ox, oy, 7, 8, 2, 8, '#6a4422'); px(ox, oy, 2, 3, 12, 6, '#b07a3e'); px(ox, oy, 4, 5, 8, 1, '#6a4422'); }
  { const [ox, oy] = at(TILE.ladder); px(ox, oy, 3, 0, 1, 16, '#8a5a35'); px(ox, oy, 12, 0, 1, 16, '#8a5a35'); for (let y = 2; y < 16; y += 4) px(ox, oy, 3, y, 10, 1, '#b07a3e'); }
  { const [ox, oy] = at(TILE.door); px(ox, oy, 2, 1, 12, 15, '#6a4422'); px(ox, oy, 3, 2, 10, 14, '#a8743e'); px(ox, oy, 10, 9, 2, 2, P.accent); }
  { const [ox, oy] = at(TILE.pole); px(ox, oy, 7, 0, 2, 16, '#d0d6de'); }
  { const [ox, oy] = at(TILE.torch); px(ox, oy, 7, 7, 2, 9, '#6a4422'); px(ox, oy, 6, 3, 4, 4, '#ff8a2c'); px(ox, oy, 7, 2, 2, 3, '#ffe08a'); }
  { const [ox, oy] = at(TILE.sky); const g = x.createLinearGradient(0, oy, 0, oy + 16); g.addColorStop(0, shade(P.sky, 0.85)); g.addColorStop(1, P.sky); x.fillStyle = g; x.fillRect(ox, oy, 16, 16); }
  { const [ox, oy] = at(TILE.stars); px(ox, oy, 0, 0, 16, 16, '#0b1020'); for (let i = 0; i < 6; i++) px(ox, oy, Math.floor(r() * 16), Math.floor(r() * 16), 1, 1, i % 2 ? '#ffffff' : '#8ad8ff'); }
  const hill = (id: number, kind: 'l' | 'm' | 'r') => {
    const [ox, oy] = at(id);
    for (let X = 0; X < 16; X++) {
      const t = kind === 'l' ? X / 16 : kind === 'r' ? 1 - X / 16 : 1;
      const hgt = Math.round(4 + t * 11);
      px(ox, oy, X, 16 - hgt, 1, hgt, shade(P.top, 0.55));
    }
  };
  hill(TILE.hillL, 'l'); hill(TILE.hill, 'm'); hill(TILE.hillR, 'r');
  { const [ox, oy] = at(TILE.wallBack); px(ox, oy, 0, 0, 16, 16, shade(P.stone, 0.5)); px(ox, oy, 0, 7, 16, 1, shade(P.stone, 0.4)); px(ox, oy, 7, 0, 1, 7, shade(P.stone, 0.4)); }
  { const [ox, oy] = at(TILE.window); px(ox, oy, 0, 0, 16, 16, shade(P.stone, 0.5)); px(ox, oy, 4, 3, 8, 10, '#1a2030'); px(ox, oy, 5, 4, 6, 8, shade(P.accent, 0.9)); px(ox, oy, 7, 4, 1, 8, '#1a2030'); }
  { const [ox, oy] = at(TILE.tuft); for (const fx of [4, 6, 10, 11]) px(ox, oy, fx, 12 + (fx % 3), 1, 4 - (fx % 3), P.top); }
  return c;
}

// ---------------------------------------------------------------- sprites

function shade(hex: string, k: number) {
  const c = new THREE.Color(hex);
  return '#' + new THREE.Color(Math.min(1, c.r * k), Math.min(1, c.g * k), Math.min(1, c.b * k)).getHexString();
}

export function drawSprite(name: string) {
  const def = SPRITE_SHEETS[name];
  if (!def) return null;
  const T = 16;
  const [c, x] = cv(def.frames * T, T);
  const px = (f: number, X: number, Y: number, w: number, h: number, col: string) => { x.fillStyle = col; x.fillRect(f * T + X, Y, w, h); };
  const circle = (f: number, cx: number, cy: number, rad: number, col: string) => { for (let Y = -rad; Y <= rad; Y++) for (let X = -rad; X <= rad; X++) if (X * X + Y * Y <= rad * rad + rad * 0.6) px(f, cx + X, cy + Y, 1, 1, col); };
  for (let f = 0; f < def.frames; f++) {
    switch (name) {
      case 'hero': {
        // a small robot in the brand colours: dark body, volt visor; frames idle x2, run x4, jump, fall
        const run = f >= 2 && f <= 5, k = f - 2;
        const bob = f === 1 ? 1 : run && k % 2 === 1 ? -1 : 0;
        const y0 = 2 + bob + (f === 6 ? -1 : 0);
        px(f, 4, y0, 8, 7, '#2a3442');            // head
        px(f, 4, y0, 8, 1, '#4a5a70');
        px(f, 5, y0 + 2, 6, 3, '#3dfa9a');        // visor
        px(f, 6, y0 + 3, 1, 1, '#07090f'); px(f, 9, y0 + 3, 1, 1, '#07090f');
        px(f, 7, y0 - 2, 1, 2, '#6a7280'); px(f, 7, y0 - 3, 1, 1, '#ff6b3d'); // antenna
        px(f, 5, y0 + 7, 6, 4, '#1e2836');        // body
        px(f, 6, y0 + 8, 4, 1, '#2bb8ff');
        const legs: [number, number][] = f === 6 ? [[5, 1], [9, 1]] : f === 7 ? [[4, 3], [10, 3]] : run ? ([[[5, 4], [9, 2]], [[6, 3], [8, 3]], [[5, 2], [9, 4]], [[6, 3], [8, 3]]] as [number, number][][])[k] : [[5, 3], [9, 3]];
        for (const [lx, lh] of legs) px(f, lx, y0 + 11, 2, lh, '#4a5a70');
        const arm = run ? (k % 2 ? -1 : 1) : 0;
        px(f, 3, y0 + 7 + arm, 2, 3, '#4a5a70'); px(f, 11, y0 + 7 - arm, 2, 3, '#4a5a70');
        if (f === 6) { px(f, 3, y0 + 5, 2, 3, '#4a5a70'); px(f, 11, y0 + 5, 2, 3, '#4a5a70'); }
        break;
      }
      case 'slime': {
        const sq = [0, 1, 2, 1][f];
        const w = 12 + sq, hgt = 9 - sq;
        const X0 = 8 - Math.floor(w / 2);
        px(f, X0 + 1, 16 - hgt, w - 2, hgt, '#9a5cf0');
        px(f, X0, 16 - hgt + 2, w, hgt - 2, '#9a5cf0');
        px(f, X0 + 2, 16 - hgt + 1, 3, 1, '#d0b0ff');
        px(f, X0 + 3, 16 - hgt + 3, 2, 2, '#ffffff'); px(f, X0 + w - 5, 16 - hgt + 3, 2, 2, '#ffffff');
        px(f, X0 + 4, 16 - hgt + 4, 1, 1, '#07090f'); px(f, X0 + w - 4, 16 - hgt + 4, 1, 1, '#07090f');
        break;
      }
      case 'bat': {
        px(f, 6, 6, 4, 4, '#3a2e4a'); px(f, 7, 7, 1, 1, '#ff3d5a'); px(f, 8, 7, 1, 1, '#ff3d5a');
        const up = f === 0;
        for (let i = 0; i < 5; i++) { px(f, 5 - i, up ? 5 - Math.floor(i / 2) : 7 + Math.floor(i / 2), 1, 2, '#5a4a6e'); px(f, 10 + i, up ? 5 - Math.floor(i / 2) : 7 + Math.floor(i / 2), 1, 2, '#5a4a6e'); }
        break;
      }
      case 'coin': {
        const w = [6, 5, 3, 1, 3, 5][f];
        for (let Y = 2; Y < 14; Y++) { const d = Math.round(Math.sqrt(Math.max(0, 36 - (Y - 8) * (Y - 8))) * (w / 6)); px(f, 8 - d, Y, Math.max(1, d * 2), 1, '#ffc23d'); }
        if (w > 2) { px(f, 8 - Math.round(w / 3), 5, 1, 6, '#fff0a8'); px(f, 8, 4, 1, 8, '#c8901e'); }
        break;
      }
      case 'gem': {
        const hi = ['#bfffe4', '#ffffff', '#bfffe4', '#7affc4'][f];
        for (let Y = 0; Y < 6; Y++) px(f, 8 - Y - 1, 4 + Y, (Y + 1) * 2, 1, '#3dfa9a');
        for (let Y = 0; Y < 5; Y++) px(f, 8 - (4 - Y) - 1, 10 + Y, (4 - Y + 1) * 2, 1, '#1fb873');
        px(f, 6, 5, 2, 2, hi);
        break;
      }
      case 'heart': {
        const s = f === 0 ? 0 : 1;
        circle(f, 5 + s * 0, 6, 3 + s, '#ff3d5a'); circle(f, 10, 6, 3 + s, '#ff3d5a');
        for (let Y = 0; Y < 6; Y++) px(f, 2 + Y - s, 7 + Y, 12 - Y * 2 + s * 2, 1, '#ff3d5a');
        px(f, 4, 4, 2, 1, '#ffc0c8');
        break;
      }
      case 'flag': {
        px(f, 3, 0, 1, 16, '#d0d6de');
        for (let X = 0; X < 10; X++) px(f, 4 + X, 1 + Math.round(Math.sin(X * 0.7 + f * 2) * 1), 1, 6, X % 4 < 2 ? '#3dfa9a' : '#2bd884');
        break;
      }
      case 'crate': px(f, 0, 0, 16, 16, '#b07a3e'); px(f, 0, 0, 16, 2, '#6a4422'); px(f, 0, 14, 16, 2, '#6a4422'); px(f, 0, 0, 2, 16, '#6a4422'); px(f, 14, 0, 2, 16, '#6a4422'); for (let k = 2; k < 14; k++) px(f, k, k, 2, 1, '#6a4422'); break;
      case 'ball': circle(f, 8, 8, 7, '#2bb8ff'); circle(f, 6, 6, 2, '#bfeaff'); break;
      case 'plank': px(f, 0, 5, 16, 6, '#a8743e'); px(f, 0, 5, 16, 1, '#d8a060'); px(f, 0, 10, 16, 1, '#6a4422'); break;
      case 'star': {
        const k = [1, 1.15, 1.3, 1.15][f];
        x.fillStyle = '#ffe14d';
        x.beginPath();
        for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + (i * Math.PI) / 5, rr = (i % 2 ? 3 : 7) * k; x.lineTo(f * T + 8 + Math.cos(a) * rr, 8 + Math.sin(a) * rr); }
        x.fill();
        break;
      }
      case 'spark': circle(f, 8, 8, 2 + f * 2, ['#ffffff', '#fff0a8', '#ffc23d', 'rgba(255,107,61,0.5)'][f]); if (f > 1) circle(f, 8, 8, f, 'rgba(0,0,0,0)'); break;
      case 'ship': {
        // top-down: pointing up
        for (let Y = 2; Y < 14; Y++) { const w = Math.round((Y - 2) / 2); px(f, 8 - w, Y, w * 2, 1, '#d0d6de'); }
        px(f, 7, 5, 2, 3, '#2bb8ff');
        px(f, 4, 12, 2, 2, '#6a7280'); px(f, 10, 12, 2, 2, '#6a7280');
        px(f, 6, 14, 4, f ? 2 : 1, '#ff6b3d');
        break;
      }
      case 'bug': {
        circle(f, 8, 8, 5, '#ff6b3d'); px(f, 8, 3, 1, 11, '#7a2a14'); px(f, 6, 4, 1, 1, '#ffffff'); px(f, 9, 4, 1, 1, '#ffffff');
        for (const Y of [5, 8, 11]) { px(f, 2 + (f ? 1 : 0), Y, 2, 1, '#3a1a10'); px(f, 12 - (f ? 1 : 0), Y, 2, 1, '#3a1a10'); }
        break;
      }
      case 'car': {
        // top-down, pointing up
        px(f, 4, 1, 8, 14, '#ff3d5a'); px(f, 5, 0, 6, 1, '#ff3d5a'); px(f, 5, 3, 6, 3, '#1a2030'); px(f, 5, 11, 6, 2, '#1a2030');
        for (const [a, b] of [[3, 2], [12, 2], [3, 11], [12, 11]]) px(f, a, b, 1, 3, '#07090f');
        px(f, 5, 1, 1, 1, '#fff0a8'); px(f, 10, 1, 1, 1, '#fff0a8');
        break;
      }
      case 'bolt': x.fillStyle = '#2bb8ff'; x.beginPath(); for (const [a, b] of [[9, 0], [3, 9], [8, 9], [6, 16], [13, 6], [8, 6], [10, 0]]) x.lineTo(f * T + a, b); x.fill(); break;
    }
  }
  return c;
}
