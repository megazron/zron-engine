// Level-building helpers and procedural textures for the samples (no downloaded art).
import { Transform, MeshRenderer, RigidBody, Collider, Light, Script, AudioSource, rng, type World, type Entity } from '../../src/engine/index';

type V3 = [number, number, number];

export interface BlockOpts {
  rot?: V3;
  shape?: string;
  color?: string;
  rough?: number;
  metal?: number;
  map?: string;
  uv?: [number, number];
  emissive?: string;
  glow?: number;
  body?: 'fixed' | 'dynamic' | 'kinematic' | 'none';
  mass?: number;
  collider?: boolean;
  shadow?: boolean;
  parent?: Entity;
  tags?: string[];
  friction?: number;
  restitution?: number;
}

export function block(w: World, name: string, pos: V3, scale: V3, o: BlockOpts = {}): Entity {
  const e = w.create(name, o.parent ?? 0);
  w.add(e, Transform, { position: pos, rotation: o.rot ?? [0, 0, 0], scale });
  w.add(e, MeshRenderer, {
    shape: (o.shape ?? 'box') as any,
    color: o.color ?? '#a0a6ae',
    roughness: o.rough ?? 0.7,
    metalness: o.metal ?? 0,
    map: o.map ?? '',
    uvScale: o.uv ?? [1, 1],
    emissive: o.emissive ?? '#000000',
    emissiveIntensity: o.glow ?? 1,
    castShadow: o.shadow ?? true,
  });
  if (o.collider !== false && o.body !== 'none') {
    if (o.body && o.body !== 'fixed') w.add(e, RigidBody, { type: o.body, mass: o.mass ?? 1 });
    w.add(e, Collider, { friction: o.friction ?? 0.7, restitution: o.restitution ?? 0.05 });
  }
  for (const t of o.tags ?? []) w.tag(e, t);
  return e;
}

export function light(w: World, name: string, pos: V3, o: Partial<ReturnType<typeof Light.create>> & { rot?: V3; parent?: Entity } = {}): Entity {
  const e = w.create(name, o.parent ?? 0);
  w.add(e, Transform, { position: pos, rotation: o.rot ?? [0, 0, 0] });
  const { rot, parent, ...l } = o;
  void rot; void parent;
  w.add(e, Light, l);
  return e;
}

export function script(w: World, e: Entity, name: string, props: Record<string, unknown> = {}) {
  w.add(e, Script, { name, props });
  return e;
}

export function sound(w: World, name: string, pos: V3, synth: string, volume = 0.5, bus: 'ambience' | 'sfx' = 'ambience', refDistance = 2) {
  const e = w.create(name);
  w.add(e, Transform, { position: pos });
  w.add(e, AudioSource, { synth: synth as any, volume, bus, refDistance });
  return e;
}

// ---------------- procedural textures ----------------

function canvas(size: number, draw: (c: CanvasRenderingContext2D, s: number) => void): string {
  const cv = document.createElement('canvas');
  cv.width = cv.height = size;
  const c = cv.getContext('2d')!;
  draw(c, size);
  return cv.toDataURL('image/png');
}

const shade = (hex: string, k: number) => {
  const n = parseInt(hex.slice(1), 16);
  const f = (v: number) => Math.max(0, Math.min(255, Math.round(v * k)));
  return `rgb(${f(n >> 16)},${f((n >> 8) & 255)},${f(n & 255)})`;
};

function speckle(c: CanvasRenderingContext2D, s: number, r: () => number, n: number, alpha: number) {
  for (let i = 0; i < n; i++) {
    c.fillStyle = r() > 0.5 ? `rgba(255,255,255,${alpha * r()})` : `rgba(0,0,0,${alpha * r()})`;
    const z = 1 + r() * 2.5;
    c.fillRect(r() * s, r() * s, z, z);
  }
}

/** Square paving stones with grout and per-stone tint. */
export function stoneTiles(base = '#9b9184', seed = 3) {
  return canvas(512, (c, s) => {
    const r = rng(seed);
    c.fillStyle = '#4b453e';
    c.fillRect(0, 0, s, s);
    const n = 4, t = s / n;
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
      const off = y % 2 ? t / 2 : 0;
      for (const dx of [0, s]) {
        c.fillStyle = shade(base, 0.82 + r() * 0.3);
        c.fillRect(x * t + off - dx + 4, y * t + 4, t - 8, t - 8);
      }
    }
    speckle(c, s, r, 9000, 0.18);
    // soft wear
    for (let i = 0; i < 40; i++) {
      const g = c.createRadialGradient(r() * s, r() * s, 0, r() * s, r() * s, 40 + r() * 60);
      g.addColorStop(0, 'rgba(60,50,40,.10)');
      g.addColorStop(1, 'rgba(60,50,40,0)');
      c.fillStyle = g;
      c.fillRect(0, 0, s, s);
    }
  });
}

export function grass(seed = 5) {
  return canvas(256, (c, s) => {
    const r = rng(seed);
    c.fillStyle = '#4d6b33';
    c.fillRect(0, 0, s, s);
    for (let i = 0; i < 5000; i++) {
      c.strokeStyle = `hsl(${85 + r() * 30}, ${35 + r() * 25}%, ${22 + r() * 22}%)`;
      const x = r() * s, y = r() * s;
      c.beginPath(); c.moveTo(x, y); c.lineTo(x + (r() - 0.5) * 3, y - 2 - r() * 5); c.stroke();
    }
  });
}

export function planks(base = '#8a5a35', seed = 9) {
  return canvas(256, (c, s) => {
    const r = rng(seed);
    const n = 4, h = s / n;
    for (let i = 0; i < n; i++) {
      c.fillStyle = shade(base, 0.85 + r() * 0.25);
      c.fillRect(0, i * h, s, h);
      for (let k = 0; k < 30; k++) {
        c.strokeStyle = `rgba(40,20,5,${0.08 + r() * 0.12})`;
        c.beginPath();
        const y = i * h + r() * h;
        c.moveTo(0, y);
        c.bezierCurveTo(s * 0.3, y + (r() - 0.5) * 6, s * 0.7, y + (r() - 0.5) * 6, s, y);
        c.stroke();
      }
      c.fillStyle = 'rgba(20,10,0,.55)';
      c.fillRect(0, i * h, s, 3);
    }
    // a crate frame
    c.strokeStyle = 'rgba(30,15,5,.7)';
    c.lineWidth = 14;
    c.strokeRect(7, 7, s - 14, s - 14);
    c.beginPath(); c.moveTo(14, 14); c.lineTo(s - 14, s - 14); c.stroke();
  });
}

export function panels(base = '#5a6270', seed = 11, accent = '#3dfa9a') {
  return canvas(512, (c, s) => {
    const r = rng(seed);
    c.fillStyle = shade(base, 0.6);
    c.fillRect(0, 0, s, s);
    const n = 4, t = s / n;
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
      c.fillStyle = shade(base, 0.85 + r() * 0.25);
      c.fillRect(x * t + 3, y * t + 3, t - 6, t - 6);
      c.fillStyle = 'rgba(0,0,0,.25)';
      for (const [px, py] of [[10, 10], [t - 14, 10], [10, t - 14], [t - 14, t - 14]]) c.fillRect(x * t + px, y * t + py, 4, 4);
    }
    speckle(c, s, r, 5000, 0.12);
    c.fillStyle = accent;
    c.globalAlpha = 0.5;
    c.fillRect(0, s / 2 - 2, s, 4);
    c.globalAlpha = 1;
  });
}

/** Hazard stripes for edges and jump pads. */
export function stripes(a = '#ffc23d', b = '#1a1d24') {
  return canvas(128, (c, s) => {
    c.fillStyle = b;
    c.fillRect(0, 0, s, s);
    c.fillStyle = a;
    for (let i = -s; i < s * 2; i += 32) {
      c.beginPath(); c.moveTo(i, 0); c.lineTo(i + 16, 0); c.lineTo(i + 16 - s, s); c.lineTo(i - s, s); c.fill();
    }
  });
}
