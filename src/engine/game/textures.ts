/**
 * Procedural ground and wall textures, drawn on a canvas at load time: `proc:grass`, `proc:sand`... Any
 * MeshRenderer `map` (or asset URL) that starts with `proc:` is made here instead of downloaded, so games
 * built from a spec need no image files at all. Optional tint: `proc:grass?tint=#88aa55`.
 */
import * as THREE from 'three';
import { rng } from '../math';
import { pixelTexture } from '../twod/art';

export const PROC_TEXTURES = ['grass', 'sand', 'snow', 'dirt', 'rock', 'tiles', 'asphalt', 'metal', 'planks', 'moon', 'mud', 'brick', 'lava-rock', 'floor'] as const;

function canvas(size: number): [HTMLCanvasElement | OffscreenCanvas, CanvasRenderingContext2D] {
  const cv: any = typeof document !== 'undefined' ? Object.assign(document.createElement('canvas'), { width: size, height: size }) : new OffscreenCanvas(size, size);
  return [cv, cv.getContext('2d')];
}

const rgb = (c: THREE.Color, k = 1, a = 1) => `rgba(${Math.round(Math.min(1, c.r * k) * 255)},${Math.round(Math.min(1, c.g * k) * 255)},${Math.round(Math.min(1, c.b * k) * 255)},${a})`;

function noise(c: CanvasRenderingContext2D, s: number, r: () => number, n: number, alpha: number, size = 2.5) {
  for (let i = 0; i < n; i++) {
    c.fillStyle = r() > 0.5 ? `rgba(255,255,255,${alpha * r()})` : `rgba(0,0,0,${alpha * r()})`;
    const z = 1 + r() * size;
    c.fillRect(r() * s, r() * s, z, z);
  }
}
function blotches(c: CanvasRenderingContext2D, s: number, r: () => number, n: number, col: string, rad: number) {
  for (let i = 0; i < n; i++) {
    const x = r() * s, y = r() * s, rr = rad * (0.4 + r());
    for (const [dx, dy] of [[0, 0], [s, 0], [-s, 0], [0, s], [0, -s]]) {
      const g = c.createRadialGradient(x + dx, y + dy, 0, x + dx, y + dy, rr);
      g.addColorStop(0, col);
      g.addColorStop(1, 'rgba(0,0,0,0)');
      c.fillStyle = g;
      c.fillRect(x + dx - rr, y + dy - rr, rr * 2, rr * 2);
    }
  }
}

const BASE: Record<string, string> = { grass: '#5a7a3a', sand: '#d8c08e', snow: '#e8eef4', dirt: '#7a5a3e', rock: '#7a7672', tiles: '#a49784', asphalt: '#3a3c42', metal: '#6a7280', planks: '#8a5a35', moon: '#9a9aa2', mud: '#4a4a32', brick: '#8a4a3a', 'lava-rock': '#2a2224', floor: '#5a5048' };

/** Draws a procedural texture. `name` is one of PROC_TEXTURES (unknown names give plain noise). */
export function proceduralTexture(url: string): THREE.Texture {
  const [nameRaw, query] = url.replace(/^proc:/, '').split('?');
  const name = nameRaw.toLowerCase();
  const pix = pixelTexture(name);
  if (pix) return pix;
  const tint = new URLSearchParams(query ?? '').get('tint');
  const col = new THREE.Color(tint && /^#[0-9a-f]{6}$/i.test(tint) ? tint : BASE[name] ?? '#888888');
  const S = 512;
  const [cv, c] = canvas(S);
  const r = rng(name.length * 977 + 13);
  c.fillStyle = rgb(col);
  c.fillRect(0, 0, S, S);
  switch (name) {
    case 'grass':
      blotches(c, S, r, 26, rgb(col, 0.75, 0.35), 70);
      blotches(c, S, r, 20, rgb(col, 1.25, 0.25), 60);
      for (let i = 0; i < 9000; i++) {
        c.strokeStyle = rgb(col, 0.7 + r() * 0.7, 0.8);
        const x = r() * S, y = r() * S;
        c.beginPath(); c.moveTo(x, y); c.lineTo(x + (r() - 0.5) * 3, y - 2 - r() * 6); c.stroke();
      }
      break;
    case 'sand': case 'snow': case 'moon':
      blotches(c, S, r, 30, rgb(col, 0.88, 0.4), 80);
      blotches(c, S, r, 20, rgb(col, 1.1, 0.35), 60);
      noise(c, S, r, 14000, name === 'snow' ? 0.06 : 0.14, 1.5);
      if (name === 'sand') for (let y = 0; y < S; y += 18) { c.strokeStyle = rgb(col, 0.9, 0.25); c.beginPath(); for (let x = 0; x <= S; x += 16) c.lineTo(x, y + Math.sin(x * 0.03 + y) * 4); c.stroke(); }
      if (name === 'moon') for (let i = 0; i < 26; i++) { const x = r() * S, y = r() * S, rr = 6 + r() * 26; c.strokeStyle = rgb(col, 0.7, 0.5); c.lineWidth = 2; c.beginPath(); c.arc(x, y, rr, 0, 7); c.stroke(); c.fillStyle = rgb(col, 0.85, 0.5); c.fill(); }
      break;
    case 'dirt': case 'mud': case 'lava-rock':
      blotches(c, S, r, 40, rgb(col, 0.7, 0.4), 50);
      blotches(c, S, r, 30, rgb(col, 1.3, 0.3), 40);
      noise(c, S, r, 16000, 0.2, 3);
      if (name === 'lava-rock') for (let i = 0; i < 30; i++) { c.strokeStyle = `rgba(255,${90 + r() * 60},20,${0.5 + r() * 0.4})`; c.lineWidth = 1 + r() * 2; c.beginPath(); let x = r() * S, y = r() * S; c.moveTo(x, y); for (let k = 0; k < 6; k++) { x += (r() - 0.5) * 50; y += (r() - 0.5) * 50; c.lineTo(x, y); } c.stroke(); }
      break;
    case 'rock':
      blotches(c, S, r, 50, rgb(col, 0.7, 0.45), 60);
      noise(c, S, r, 12000, 0.22, 3);
      for (let i = 0; i < 40; i++) { c.strokeStyle = rgb(col, 0.5, 0.4); c.beginPath(); let x = r() * S, y = r() * S; c.moveTo(x, y); for (let k = 0; k < 4; k++) { x += (r() - 0.5) * 60; y += (r() - 0.5) * 60; c.lineTo(x, y); } c.stroke(); }
      break;
    case 'tiles': case 'floor': case 'brick': {
      const n = name === 'brick' ? 8 : 4, h = S / n, w = name === 'brick' ? S / 4 : S / n;
      c.fillStyle = rgb(col, 0.45);
      c.fillRect(0, 0, S, S);
      for (let y = 0; y < n; y++) for (let x = -1; x <= S / w; x++) {
        const off = y % 2 ? w / 2 : 0;
        c.fillStyle = rgb(col, 0.82 + r() * 0.32);
        c.fillRect(x * w + off + 3, y * h + 3, w - 6, h - 6);
      }
      noise(c, S, r, 9000, 0.16);
      break;
    }
    case 'asphalt':
      noise(c, S, r, 30000, 0.25, 2);
      blotches(c, S, r, 16, 'rgba(0,0,0,.25)', 70);
      break;
    case 'metal': {
      const n = 4, t = S / n;
      for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
        c.fillStyle = rgb(col, 0.85 + r() * 0.25);
        c.fillRect(x * t + 2, y * t + 2, t - 4, t - 4);
        c.fillStyle = 'rgba(0,0,0,.3)';
        for (const [px, py] of [[8, 8], [t - 12, 8], [8, t - 12], [t - 12, t - 12]]) c.fillRect(x * t + px, y * t + py, 4, 4);
      }
      noise(c, S, r, 6000, 0.1);
      break;
    }
    case 'planks': {
      const n = 6, h = S / n;
      for (let i = 0; i < n; i++) {
        c.fillStyle = rgb(col, 0.85 + r() * 0.3);
        c.fillRect(0, i * h, S, h);
        for (let k = 0; k < 24; k++) { c.strokeStyle = `rgba(40,20,5,${0.06 + r() * 0.1})`; const y = i * h + r() * h; c.beginPath(); c.moveTo(0, y); c.bezierCurveTo(S * 0.3, y + (r() - 0.5) * 6, S * 0.7, y + (r() - 0.5) * 6, S, y); c.stroke(); }
        c.fillStyle = 'rgba(20,10,0,.5)';
        c.fillRect(0, i * h, S, 3);
      }
      break;
    }
    default:
      noise(c, S, r, 12000, 0.2);
  }
  const tex = new THREE.CanvasTexture(cv as any);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 8;
  return tex;
}
