/**
 * Curves and gradients for effects: plain data (JSON-safe), evaluated on the CPU and baked into small
 * lookup tables so a particle costs a table read per value, not a key search.
 */

/** A key on a curve: time 0..1 (normalised life), value, and whether the segment after it eases. */
export interface CurveKey {
  t: number;
  v: number;
  /** 'linear' (default) or 'smooth' (smoothstep ease into the next key) or 'step' (hold). */
  ease?: 'linear' | 'smooth' | 'step';
}

/** A curve over 0..1. Values outside the first and last keys hold the end values. */
export interface Curve {
  keys: CurveKey[];
}

/** A colour stop: time 0..1 and a hex colour. */
export interface ColorStop {
  t: number;
  c: string;
}

/** A colour gradient with a separate alpha curve (so colour and fade can be edited apart). */
export interface Gradient {
  colors: ColorStop[];
  alpha: CurveKey[];
}

export const constCurve = (v: number): Curve => ({ keys: [{ t: 0, v }, { t: 1, v }] });
export const lineCurve = (a: number, b: number): Curve => ({ keys: [{ t: 0, v: a }, { t: 1, v: b }] });

/** Sorts keys by time in place and clamps times into 0..1. Returns the curve. */
export function normaliseCurve(c: Curve): Curve {
  for (const k of c.keys) k.t = Math.min(1, Math.max(0, k.t));
  c.keys.sort((a, b) => a.t - b.t);
  return c;
}

/** Value of a curve at t. Keys must be sorted (normaliseCurve does that). */
export function evalCurve(c: Curve | undefined, t: number, fallback = 1): number {
  const k = c?.keys;
  if (!k || !k.length) return fallback;
  if (t <= k[0].t) return k[0].v;
  const last = k.length - 1;
  if (t >= k[last].t) return k[last].v;
  // few keys in practice: a linear scan beats a binary search here
  for (let i = 0; i < last; i++) {
    const a = k[i], b = k[i + 1];
    if (t <= b.t) {
      const span = b.t - a.t;
      let u = span <= 0 ? 1 : (t - a.t) / span;
      if (a.ease === 'step') u = 0;
      else if (a.ease === 'smooth') u = u * u * (3 - 2 * u);
      return a.v + (b.v - a.v) * u;
    }
  }
  return k[last].v;
}

/** Parses '#rgb' or '#rrggbb' into linear-ish 0..1 floats (sRGB values, the shader converts). */
export function hexToRgb(hex: string): [number, number, number] {
  let s = hex.replace('#', '');
  if (s.length === 3) s = s.split('').map((ch) => ch + ch).join('');
  const n = parseInt(s.slice(0, 6), 16);
  if (Number.isNaN(n)) return [1, 1, 1];
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

export function rgbToHex(r: number, g: number, b: number): string {
  const c = (x: number) => Math.round(Math.min(1, Math.max(0, x)) * 255).toString(16).padStart(2, '0');
  return '#' + c(r) + c(g) + c(b);
}

/** Colour (RGB 0..1) and alpha of a gradient at t, written into `out` (length 4). */
export function evalGradient(g: Gradient | undefined, t: number, out: number[] = [1, 1, 1, 1]): number[] {
  const cs = g?.colors;
  if (!cs || !cs.length) { out[0] = out[1] = out[2] = 1; }
  else if (t <= cs[0].t || cs.length === 1) { const c = hexToRgb(cs[0].c); out[0] = c[0]; out[1] = c[1]; out[2] = c[2]; }
  else if (t >= cs[cs.length - 1].t) { const c = hexToRgb(cs[cs.length - 1].c); out[0] = c[0]; out[1] = c[1]; out[2] = c[2]; }
  else {
    for (let i = 0; i < cs.length - 1; i++) {
      const a = cs[i], b = cs[i + 1];
      if (t <= b.t) {
        const u = b.t === a.t ? 1 : (t - a.t) / (b.t - a.t);
        const ca = hexToRgb(a.c), cb = hexToRgb(b.c);
        for (let j = 0; j < 3; j++) out[j] = ca[j] + (cb[j] - ca[j]) * u;
        break;
      }
    }
  }
  out[3] = g?.alpha?.length ? evalCurve({ keys: g.alpha }, t, 1) : 1;
  return out;
}

/** Bakes a curve into `n` samples over 0..1. */
export function bakeCurve(c: Curve | undefined, n = 64, fallback = 1): Float32Array {
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) out[i] = evalCurve(c, i / (n - 1), fallback);
  return out;
}

/** Bakes a gradient into `n` RGBA samples (4 floats each). */
export function bakeGradient(g: Gradient | undefined, n = 64): Float32Array {
  const out = new Float32Array(n * 4);
  const tmp = [0, 0, 0, 0];
  for (let i = 0; i < n; i++) {
    evalGradient(g, i / (n - 1), tmp);
    out.set(tmp, i * 4);
  }
  return out;
}

/** Reads a baked table at t (0..1) with linear filtering. */
export function sampleTable(tab: Float32Array, t: number): number {
  const n = tab.length - 1;
  const x = Math.min(n, Math.max(0, t * n));
  const i = Math.floor(x), f = x - i;
  return i >= n ? tab[n] : tab[i] + (tab[i + 1] - tab[i]) * f;
}

// ---------------- noise ----------------

/** Small fast 3D value noise (hash based, smooth). Returns -1..1. */
export function noise3(x: number, y: number, z: number): number {
  const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z);
  const xf = x - xi, yf = y - yi, zf = z - zi;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf), w = zf * zf * (3 - 2 * zf);
  const h = (i: number, j: number, k: number) => {
    let n = (i * 374761393 + j * 668265263 + k * 2147483647) | 0;
    n = Math.imul(n ^ (n >>> 13), 1274126177);
    return ((n ^ (n >>> 16)) & 0xffff) / 32767.5 - 1;
  };
  const l = (a: number, b: number, t: number) => a + (b - a) * t;
  return l(
    l(l(h(xi, yi, zi), h(xi + 1, yi, zi), u), l(h(xi, yi + 1, zi), h(xi + 1, yi + 1, zi), u), v),
    l(l(h(xi, yi, zi + 1), h(xi + 1, yi, zi + 1), u), l(h(xi, yi + 1, zi + 1), h(xi + 1, yi + 1, zi + 1), u), v),
    w,
  );
}

/** A divergence-light swirl field built from three offset noise lookups (cheap stand-in for curl noise). */
export function swirl(x: number, y: number, z: number, out: number[]): number[] {
  out[0] = noise3(y + 31.4, z + 7.1, x * 0.7);
  out[1] = noise3(z + 12.9, x + 3.3, y * 0.7);
  out[2] = noise3(x + 5.7, y + 19.2, z * 0.7);
  return out;
}

/** Deterministic PRNG (mulberry32) so effects replay identically with a seed. */
export function effectRng(seed: number) {
  let a = seed >>> 0 || 1;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
