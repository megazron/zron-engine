/**
 * Built-in looks: characters, creatures, vehicles, pickups, props, goals and hazards, all made from
 * three.js primitives at run time (no downloaded or generated art). Static parts of a look are merged into
 * one vertex-coloured mesh, so a tree or a house is one draw call; glowing parts share one emissive material
 * per colour. Creatures keep their limbs as separate pivots and are animated procedurally from how fast the
 * entity moves (legs swing, wings flap, wheels turn, slimes squash).
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

export interface LookOptions {
  color?: string;
  glow?: boolean;
  seed?: number;
}

export interface LookInstance {
  root: THREE.Group;
  /** Called every frame. `speed` is ground speed in m/s, `air` true while off the ground. */
  animate(dt: number, speed: number, air: boolean): void;
  /** Radius of the look at size 1, for pick-up and touch distances. */
  radius: number;
  /** Height of the look at size 1. */
  height: number;
}

// ---------------- shared materials ----------------
let baseMat: THREE.MeshStandardMaterial | null = null;
const glowMats = new Map<string, THREE.MeshStandardMaterial>();
/** One material for every non-glowing part of every look (vertex colours, flat shading). */
export function lookMaterial() {
  if (!baseMat) baseMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.82, metalness: 0.02, flatShading: true });
  return baseMat;
}
export function glowMaterial(c: string) {
  let m = glowMats.get(c);
  if (!m) {
    const col = new THREE.Color(c);
    m = new THREE.MeshStandardMaterial({ color: col.clone().multiplyScalar(0.35), emissive: col, emissiveIntensity: 2.2, roughness: 0.4, flatShading: true });
    glowMats.set(c, m);
  }
  return m;
}
/** Every material looks can use, for shader prewarm. */
export function lookMaterials(): THREE.Material[] {
  return [lookMaterial(), glowMaterial('#3dfa9a'), ...glowMats.values()];
}

// ---------------- geometry builder ----------------
type V3 = [number, number, number];
const geoCache = new Map<string, THREE.BufferGeometry>();
const prim = {
  box: () => new THREE.BoxGeometry(1, 1, 1),
  sphere: () => new THREE.IcosahedronGeometry(0.5, 1),
  ball: () => new THREE.SphereGeometry(0.5, 12, 8),
  cyl: () => new THREE.CylinderGeometry(0.5, 0.5, 1, 10),
  cyl6: () => new THREE.CylinderGeometry(0.5, 0.5, 1, 6),
  cone: () => new THREE.ConeGeometry(0.5, 1, 10),
  cone4: () => new THREE.ConeGeometry(0.5, 1, 4),
  cone6: () => new THREE.ConeGeometry(0.5, 1, 6),
  rock: () => new THREE.DodecahedronGeometry(0.5, 0),
  ico: () => new THREE.IcosahedronGeometry(0.5, 0),
  oct: () => new THREE.OctahedronGeometry(0.5, 0),
  torus: () => new THREE.TorusGeometry(0.5, 0.12, 8, 24),
  ring: () => new THREE.TorusGeometry(0.5, 0.06, 6, 32),
  disc: () => new THREE.CylinderGeometry(0.5, 0.5, 0.04, 20),
  star: () => {
    const s = new THREE.Shape();
    for (let i = 0; i < 10; i++) {
      const r = i % 2 ? 0.22 : 0.5, a = (i / 10) * Math.PI * 2 + Math.PI / 2;
      i ? s.lineTo(Math.cos(a) * r, Math.sin(a) * r) : s.moveTo(Math.cos(a) * r, Math.sin(a) * r);
    }
    const g = new THREE.ExtrudeGeometry(s, { depth: 0.16, bevelEnabled: false });
    g.translate(0, 0, -0.08);
    return g;
  },
};
type Prim = keyof typeof prim;
function base(p: Prim) {
  let g = geoCache.get(p);
  if (!g) {
    g = prim[p]().toNonIndexed();
    g.deleteAttribute('uv');
    geoCache.set(p, g);
  }
  return g;
}

const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(), _c = new THREE.Color();
const D = Math.PI / 180;

/** Collects coloured parts and merges them into meshes. */
class Parts {
  solid: THREE.BufferGeometry[] = [];
  glow = new Map<string, THREE.BufferGeometry[]>();
  add(p: Prim, color: string, pos: V3, scale: V3 | number = 1, rot: V3 = [0, 0, 0], glow = false) {
    const g = base(p).clone();
    const s = typeof scale === 'number' ? [scale, scale, scale] : scale;
    _m.compose(new THREE.Vector3(...pos), _q.setFromEuler(_e.set(rot[0] * D, rot[1] * D, rot[2] * D)), new THREE.Vector3(...(s as V3)));
    g.applyMatrix4(_m);
    if (glow) {
      let l = this.glow.get(color);
      if (!l) this.glow.set(color, (l = []));
      l.push(g);
    } else {
      _c.set(color).convertSRGBToLinear();
      const n = g.attributes.position.count;
      const col = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) { col[i * 3] = _c.r; col[i * 3 + 1] = _c.g; col[i * 3 + 2] = _c.b; }
      g.setAttribute('color', new THREE.BufferAttribute(col, 3));
      this.solid.push(g);
    }
    return this;
  }
  /** Meshes for everything added so far, as children of a new group. */
  build(): THREE.Group {
    const grp = new THREE.Group();
    if (this.solid.length) {
      const m = new THREE.Mesh(mergeGeometries(this.solid), lookMaterial());
      m.castShadow = m.receiveShadow = true;
      grp.add(m);
    }
    for (const [c, l] of this.glow) {
      const m = new THREE.Mesh(mergeGeometries(l), glowMaterial(c));
      m.castShadow = false;
      grp.add(m);
    }
    this.solid = [];
    this.glow = new Map();
    return grp;
  }
}

const shade = (hex: string, k: number) => '#' + new THREE.Color(hex).multiplyScalar(k).getHexString();
const mix = (a: string, b: string, t: number) => '#' + new THREE.Color(a).lerp(new THREE.Color(b), t).getHexString();
const still = (root: THREE.Group, radius: number, height: number, spin?: THREE.Object3D, rate = 0): LookInstance => ({
  root,
  radius,
  height,
  animate(dt) { if (spin) spin.rotation.y += rate * dt; },
});

// ---------------- creatures ----------------
interface Quad { body: string; belly: string; len: number; h: number; w: number; leg: number; head: number; snout: number; ears: 'pointy' | 'round' | 'long' | 'none' | 'antlers'; tail: 'bushy' | 'thin' | 'stub' | 'none' | 'spiky'; tip?: string; tusks?: boolean; wings?: boolean; hop?: boolean }
const QUADS: Record<string, Quad> = {
  fox: { body: '#e8742a', belly: '#f6eee4', len: 0.75, h: 0.36, w: 0.32, leg: 0.3, head: 0.3, snout: 0.16, ears: 'pointy', tail: 'bushy', tip: '#f6f1ea' },
  wolf: { body: '#6f7681', belly: '#c9cdd3', len: 1.0, h: 0.46, w: 0.4, leg: 0.42, head: 0.36, snout: 0.2, ears: 'pointy', tail: 'bushy', tip: '#3c4048' },
  cat: { body: '#c88a4e', belly: '#f1dfc6', len: 0.6, h: 0.3, w: 0.26, leg: 0.26, head: 0.28, snout: 0.06, ears: 'pointy', tail: 'thin' },
  dog: { body: '#b07a46', belly: '#ead7bd', len: 0.8, h: 0.4, w: 0.36, leg: 0.34, head: 0.34, snout: 0.15, ears: 'round', tail: 'thin' },
  rabbit: { body: '#d9d2c6', belly: '#f7f3ec', len: 0.5, h: 0.36, w: 0.32, leg: 0.16, head: 0.28, snout: 0.04, ears: 'long', tail: 'stub', hop: true },
  deer: { body: '#a8703e', belly: '#ecdcc4', len: 1.0, h: 0.46, w: 0.36, leg: 0.7, head: 0.32, snout: 0.14, ears: 'antlers', tail: 'stub' },
  bear: { body: '#5a3d2a', belly: '#7a5a42', len: 1.3, h: 0.8, w: 0.8, leg: 0.42, head: 0.5, snout: 0.16, ears: 'round', tail: 'stub' },
  boar: { body: '#5d4738', belly: '#7b6352', len: 0.95, h: 0.6, w: 0.52, leg: 0.28, head: 0.42, snout: 0.18, ears: 'pointy', tail: 'thin', tusks: true },
  mouse: { body: '#9a9096', belly: '#e9dfe3', len: 0.34, h: 0.2, w: 0.2, leg: 0.08, head: 0.18, snout: 0.06, ears: 'round', tail: 'thin' },
  dragon: { body: '#3f9c5a', belly: '#d9c46a', len: 1.6, h: 0.7, w: 0.7, leg: 0.5, head: 0.5, snout: 0.3, ears: 'pointy', tail: 'spiky', wings: true },
};

interface Bip { skin: string; top: string; bottom: string; hat?: 'helmet' | 'wizard' | 'explorer' | 'antenna' | 'comb' | 'none'; eyes?: string; robe?: boolean; big?: number; thin?: boolean; ears?: boolean; beak?: boolean; waddle?: boolean }
const BIPEDS: Record<string, Bip> = {
  robot: { skin: '#c9d1dc', top: '#5b6678', bottom: '#3a4250', hat: 'antenna', eyes: '#3dfa9a' },
  knight: { skin: '#a8b0bc', top: '#8c96a6', bottom: '#5b6270', hat: 'helmet', eyes: '#1a1d24' },
  wizard: { skin: '#e9c7a6', top: '#5b3fa8', bottom: '#4a338a', hat: 'wizard', robe: true },
  explorer: { skin: '#e0b088', top: '#3f8a5c', bottom: '#5a4a3a', hat: 'explorer' },
  goblin: { skin: '#6cae4a', top: '#6b4a32', bottom: '#4a3628', ears: true, big: 0.8, eyes: '#ffd23d' },
  skeleton: { skin: '#e8e2d2', top: '#e8e2d2', bottom: '#d9d2c0', thin: true, eyes: '#ff6b3d' },
  zombie: { skin: '#8ab07a', top: '#5a6a8a', bottom: '#4a4038', eyes: '#d8ff3d' },
  alien: { skin: '#9ad17a', top: '#9ad17a', bottom: '#6aa04a', big: 1.35, eyes: '#101418', thin: true },
  penguin: { skin: '#1e2228', top: '#1e2228', bottom: '#f2f2f0', beak: true, waddle: true, big: 1.1 },
  chicken: { skin: '#f4f2ec', top: '#f4f2ec', bottom: '#f4f2ec', beak: true, hat: 'comb', waddle: true, big: 0.75 },
};

function quadruped(q: Quad, color?: string): LookInstance {
  const body = color ?? q.body;
  const root = new THREE.Group();
  const P = new Parts();
  const legH = q.leg, y = legH + q.h / 2;
  // torso
  const torso = new THREE.Group();
  torso.position.y = y;
  P.add('sphere', body, [0, 0, 0], [q.w, q.h, q.len]);
  P.add('sphere', q.belly, [0, -q.h * 0.18, 0.02], [q.w * 0.8, q.h * 0.7, q.len * 0.8]);
  if (q.wings) {
    P.add('cone4', shade(body, 0.8), [q.w * 0.9, q.h * 0.4, 0], [0.1, q.len * 0.9, q.len * 0.7], [0, 0, -70]);
    P.add('cone4', shade(body, 0.8), [-q.w * 0.9, q.h * 0.4, 0], [0.1, q.len * 0.9, q.len * 0.7], [0, 0, 70]);
  }
  torso.add(P.build());
  root.add(torso);
  // head
  const head = new THREE.Group();
  head.position.set(0, y + q.h * 0.45, q.len * 0.5);
  const hs = q.head;
  P.add('sphere', body, [0, 0, 0], [hs, hs * 0.9, hs]);
  if (q.snout) P.add('sphere', q.belly, [0, -hs * 0.12, hs * 0.45], [hs * 0.5, hs * 0.4, q.snout * 2]);
  P.add('sphere', '#1a1410', [0, -hs * 0.05, hs * 0.45 + q.snout], hs * 0.14);
  for (const s of [-1, 1]) {
    P.add('ball', '#111111', [s * hs * 0.26, hs * 0.12, hs * 0.42], hs * 0.13);
    if (q.ears === 'pointy') P.add('cone4', shade(body, 0.85), [s * hs * 0.28, hs * 0.55, 0], [hs * 0.3, hs * 0.45, hs * 0.18]);
    if (q.ears === 'round') P.add('sphere', shade(body, 0.85), [s * hs * 0.38, hs * 0.42, -hs * 0.05], [hs * 0.3, hs * 0.3, hs * 0.12]);
    if (q.ears === 'long') P.add('sphere', shade(body, 0.95), [s * hs * 0.18, hs * 0.9, -hs * 0.1], [hs * 0.2, hs * 1.1, hs * 0.12], [0, 0, s * -8]);
    if (q.ears === 'antlers') { P.add('cyl6', '#e3d2b0', [s * hs * 0.25, hs * 0.75, -hs * 0.1], [0.04, hs * 0.9, 0.04], [0, 0, s * -25]); P.add('cyl6', '#e3d2b0', [s * hs * 0.5, hs * 1.0, -hs * 0.1], [0.03, hs * 0.5, 0.03], [0, 0, s * -60]); }
    if (q.tusks) P.add('cone', '#f2ead8', [s * hs * 0.2, -hs * 0.2, hs * 0.6], [0.05, 0.16, 0.05], [-30, 0, 0]);
  }
  head.add(P.build());
  root.add(head);
  // tail
  const tail = new THREE.Group();
  tail.position.set(0, y + q.h * 0.1, -q.len * 0.48);
  if (q.tail === 'bushy') { P.add('sphere', body, [0, 0.06, -q.len * 0.3], [q.w * 0.55, q.w * 0.55, q.len * 0.7], [25, 0, 0]); if (q.tip) P.add('sphere', q.tip, [0, 0.18, -q.len * 0.6], q.w * 0.42); }
  if (q.tail === 'thin') P.add('cyl6', body, [0, 0.1, -q.len * 0.25], [0.05, q.len * 0.6, 0.05], [60, 0, 0]);
  if (q.tail === 'stub') P.add('sphere', q.belly, [0, 0.04, -0.04], q.w * 0.35);
  if (q.tail === 'spiky') { P.add('cone', body, [0, -0.05, -q.len * 0.5], [q.w * 0.4, q.len * 1.1, q.w * 0.4], [-80, 0, 0]); }
  if (q.tail !== 'none') tail.add(P.build());
  root.add(tail);
  // legs pivot at the hip
  const legs: THREE.Group[] = [];
  for (const [x, z] of [[1, 1], [-1, 1], [1, -1], [-1, -1]]) {
    const L = new THREE.Group();
    L.position.set(x * q.w * 0.3, legH + 0.02, z * q.len * 0.3);
    P.add('cyl6', shade(body, 0.85), [0, -legH / 2, 0], [q.w * 0.22, legH, q.w * 0.22]);
    P.add('sphere', shade(body, 0.6), [0, -legH + 0.02, 0.02], [q.w * 0.26, 0.06, q.w * 0.32]);
    L.add(P.build());
    legs.push(L);
    root.add(L);
  }
  let ph = 0, tw = 0;
  return {
    root,
    radius: Math.max(q.len, q.w) * 0.6,
    height: y + q.h,
    animate(dt, speed, air) {
      ph += dt * (2 + speed * 3.2) * (speed > 0.15 ? 1 : 0.2);
      tw += dt;
      const amp = Math.min(0.9, speed * 0.25);
      if (q.hop) {
        const k = Math.abs(Math.sin(ph * 0.8));
        root.position.y = speed > 0.2 ? k * 0.25 : 0;
        legs.forEach((l, i) => (l.rotation.x = (i < 2 ? -1 : 1) * k * 0.8 * (speed > 0.2 ? 1 : 0)));
      } else legs.forEach((l, i) => (l.rotation.x = Math.sin(ph + (i === 0 || i === 3 ? 0 : Math.PI)) * amp * (air ? 0.3 : 1)));
      torso.position.y = y + Math.abs(Math.sin(ph)) * amp * 0.06;
      head.rotation.x = Math.sin(ph * 2) * amp * 0.08 + Math.sin(tw * 0.7) * 0.05;
      head.rotation.y = speed < 0.2 ? Math.sin(tw * 0.5) * 0.35 : 0;
      tail.rotation.y = Math.sin(tw * (3 + speed * 2)) * 0.35;
      tail.rotation.x = air ? -0.4 : 0;
    },
  };
}

function biped(b: Bip, color?: string): LookInstance {
  const top = color ?? b.top;
  const k = b.big ?? 1;
  const root = new THREE.Group();
  const P = new Parts();
  const legH = 0.55 * (b.waddle ? 0.45 : 1), hip = legH + 0.05;
  const torso = new THREE.Group();
  torso.position.y = hip;
  const tw = b.thin ? 0.3 : 0.42;
  if (b.robe) P.add('cone', top, [0, 0.1, 0], [0.7, 1.2, 0.6]);
  else if (b.waddle) P.add('sphere', b.bottom, [0, 0.3, 0], [0.6 * k, 0.8 * k, 0.5 * k]);
  else P.add('box', top, [0, 0.35, 0], [tw, 0.55, 0.26]);
  if (b.waddle && b.top !== b.bottom) P.add('sphere', b.top, [0, 0.35, -0.06], [0.62 * k, 0.86 * k, 0.48 * k]);
  torso.add(P.build());
  root.add(torso);
  const head = new THREE.Group();
  const hy = b.waddle ? 0.62 * k : 0.78;
  head.position.y = hy;
  const hs = 0.36 * k;
  if (b.hat === 'antenna') P.add('box', b.skin, [0, 0, 0], [hs, hs * 0.9, hs * 0.9]);
  else P.add('sphere', b.skin, [0, 0, 0], [hs, hs * (b.big && b.big > 1.2 ? 1.15 : 1), hs]);
  const eye = b.eyes ?? '#151515';
  const eyeGlow = !!b.eyes && /3dfa9a|ff6b3d|d8ff3d|ffd23d/.test(eye);
  for (const s of [-1, 1]) {
    P.add('ball', eye, [s * hs * 0.22, hs * 0.05, hs * 0.45], b.big && b.big > 1.2 ? [hs * 0.22, hs * 0.3, hs * 0.1] : hs * 0.13, [0, 0, 0], eyeGlow);
    if (b.ears) P.add('cone4', b.skin, [s * hs * 0.6, hs * 0.1, 0], [hs * 0.25, hs * 0.6, hs * 0.12], [0, 0, s * -70]);
  }
  if (b.beak) P.add('cone4', '#f0a030', [0, -hs * 0.05, hs * 0.55], [hs * 0.25, hs * 0.4, hs * 0.2], [90, 0, 0]);
  if (b.hat === 'helmet') { P.add('sphere', '#9aa3b0', [0, hs * 0.1, 0], [hs * 1.08, hs * 1.05, hs * 1.08]); P.add('box', '#1a1d24', [0, hs * 0.05, hs * 0.5], [hs * 0.7, hs * 0.12, 0.03]); P.add('box', '#c43a3a', [0, hs * 0.6, -0.02], [0.04, hs * 0.4, hs * 0.8]); }
  if (b.hat === 'wizard') P.add('cone', top, [0, hs * 0.85, 0], [hs * 1.1, hs * 1.6, hs * 1.1], [-8, 0, 0]);
  if (b.hat === 'explorer') { P.add('cyl', '#c8a46a', [0, hs * 0.5, 0], [hs * 1.6, 0.04, hs * 1.6]); P.add('cyl', '#c8a46a', [0, hs * 0.65, 0], [hs * 0.9, hs * 0.35, hs * 0.9]); }
  if (b.hat === 'antenna') { P.add('cyl6', '#8a96a8', [0, hs * 0.7, 0], [0.03, hs * 0.5, 0.03]); P.add('ball', '#3dfa9a', [0, hs * 0.98, 0], 0.07, [0, 0, 0], true); }
  if (b.hat === 'comb') P.add('sphere', '#e03a3a', [0, hs * 0.55, 0.02], [0.06, hs * 0.4, hs * 0.5]);
  head.add(P.build());
  torso.add(head);
  const arms: THREE.Group[] = [];
  for (const s of [-1, 1]) {
    const A = new THREE.Group();
    A.position.set(s * (b.waddle ? 0.3 * k : tw / 2 + 0.07), b.waddle ? 0.4 * k : 0.58, 0);
    if (b.waddle) P.add('sphere', b.top, [0, -0.15, 0], [0.08, 0.32 * k, 0.18]);
    else { P.add('cyl6', b.robe ? top : b.thin ? b.skin : top, [0, -0.22, 0], [0.11, 0.45, 0.11]); P.add('sphere', b.skin, [0, -0.47, 0], 0.11); }
    A.add(P.build());
    torso.add(A);
    arms.push(A);
  }
  const legs: THREE.Group[] = [];
  for (const s of [-1, 1]) {
    const L = new THREE.Group();
    L.position.set(s * 0.11 * (b.waddle ? 1.3 : 1), hip, 0);
    if (!b.robe) P.add('cyl6', b.waddle ? '#f0a030' : b.bottom, [0, -legH / 2, 0], [b.thin ? 0.09 : 0.14, legH, b.thin ? 0.09 : 0.14]);
    P.add('box', b.waddle ? '#f0a030' : shade(b.bottom, 0.6), [0, -legH + 0.03, 0.05], [0.14, 0.07, 0.24]);
    L.add(P.build());
    root.add(L);
    legs.push(L);
  }
  let ph = 0, t = 0;
  return {
    root,
    radius: 0.35 * k,
    height: hip + hy + hs,
    animate(dt, speed, air) {
      ph += dt * (2.5 + speed * 2.6) * (speed > 0.15 ? 1 : 0);
      t += dt;
      const amp = Math.min(0.9, speed * 0.3);
      legs.forEach((l, i) => (l.rotation.x = air ? (i ? 0.5 : -0.3) : Math.sin(ph + i * Math.PI) * amp));
      arms.forEach((a, i) => { a.rotation.x = air ? -2.4 : -Math.sin(ph + i * Math.PI) * amp * 0.8; a.rotation.z = (i ? -1 : 1) * (b.waddle ? 0.3 + Math.abs(Math.sin(ph)) * 0.3 : 0.05); });
      torso.position.y = hip + Math.abs(Math.cos(ph)) * amp * 0.05 + (speed < 0.15 ? Math.sin(t * 2) * 0.008 : 0);
      torso.rotation.z = b.waddle ? Math.sin(ph) * amp * 0.25 : 0;
      head.rotation.y = speed < 0.15 ? Math.sin(t * 0.6) * 0.3 : 0;
    },
  };
}

function flyer(kind: string, color?: string): LookInstance {
  const root = new THREE.Group();
  const P = new Parts();
  const c = color ?? ({ bat: '#3a3040', bird: '#4a7ac8', bee: '#f2c12e', drone: '#5b6678' } as Record<string, string>)[kind] ?? '#888';
  const hover = new THREE.Group();
  hover.position.y = kind === 'drone' ? 1.3 : 1.5;
  if (kind === 'drone') {
    P.add('box', c, [0, 0, 0], [0.6, 0.22, 0.6]).add('ball', '#ff6b3d', [0, 0, 0.3], 0.12, [0, 0, 0], true).add('box', shade(c, 0.7), [0, -0.16, 0], [0.3, 0.1, 0.3]);
    for (const [x, z] of [[1, 1], [-1, 1], [1, -1], [-1, -1]]) P.add('cyl6', '#2a2e36', [x * 0.38, 0.06, z * 0.38], [0.06, 0.12, 0.06]);
  } else {
    P.add('sphere', c, [0, 0, 0], kind === 'bee' ? [0.36, 0.32, 0.5] : [0.32, 0.3, 0.45]);
    P.add('sphere', c, [0, 0.12, 0.25], 0.26);
    for (const s of [-1, 1]) P.add('ball', '#111', [s * 0.07, 0.17, 0.36], 0.05);
    if (kind === 'bee') for (const z of [-0.1, 0.05]) P.add('cyl', '#1a1a1a', [0, 0, z], [0.37, 0.06, 0.37], [90, 0, 0]);
    if (kind === 'bird') P.add('cone4', '#f0a030', [0, 0.1, 0.42], [0.1, 0.16, 0.08], [90, 0, 0]);
    if (kind === 'bat') for (const s of [-1, 1]) P.add('cone4', c, [s * 0.1, 0.32, 0.2], [0.08, 0.16, 0.06]);
  }
  hover.add(P.build());
  root.add(hover);
  const wings: THREE.Group[] = [];
  for (const s of [-1, 1]) {
    const W = new THREE.Group();
    W.position.set(s * (kind === 'drone' ? 0.38 : 0.15), kind === 'drone' ? 0.14 : 0.05, kind === 'drone' ? 0.38 : 0);
    if (kind === 'drone') P.add('disc', '#9aa3b0', [0, 0, 0], [0.4, 1, 0.4]);
    else P.add('box', kind === 'bee' ? '#dfe9f2' : shade(c, 0.8), [s * 0.3, 0, 0], [0.6, 0.03, kind === 'bat' ? 0.45 : 0.3]);
    W.add(P.build());
    hover.add(W);
    wings.push(W);
  }
  if (kind === 'drone') {
    for (const [x, z] of [[-1, -1], [1, -1]]) {
      const W = new THREE.Group();
      W.position.set(x * 0.38, 0.14, z * 0.38);
      P.add('disc', '#9aa3b0', [0, 0, 0], [0.4, 1, 0.4]);
      W.add(P.build());
      hover.add(W);
      wings.push(W);
    }
  }
  let t = Math.random() * 6;
  return {
    root,
    radius: 0.45,
    height: hover.position.y + 0.4,
    animate(dt, speed) {
      t += dt;
      hover.position.y = (kind === 'drone' ? 1.3 : 1.5) + Math.sin(t * 2.2) * 0.12;
      hover.rotation.x = Math.min(0.35, speed * 0.06);
      if (kind === 'drone') wings.forEach((w) => (w.rotation.y += dt * 40));
      else wings.forEach((w, i) => (w.rotation.z = (i ? -1 : 1) * Math.sin(t * (kind === 'bee' ? 40 : 12)) * 0.7));
    },
  };
}

function blob(kind: 'slime' | 'ghost' | 'spider', color?: string): LookInstance {
  const root = new THREE.Group();
  const P = new Parts();
  const body = new THREE.Group();
  root.add(body);
  const legs: THREE.Group[] = [];
  if (kind === 'slime') {
    const c = color ?? '#5ad66a';
    P.add('ball', c, [0, 0.4, 0], [0.9, 0.8, 0.9]).add('ball', '#ffffff', [-0.15, 0.55, 0.36], 0.14).add('ball', '#ffffff', [0.15, 0.55, 0.36], 0.14).add('ball', '#111', [-0.15, 0.55, 0.42], 0.07).add('ball', '#111', [0.15, 0.55, 0.42], 0.07);
    body.add(P.build());
  } else if (kind === 'ghost') {
    const c = color ?? '#dfe8f5';
    P.add('ball', c, [0, 1.3, 0], [0.7, 0.75, 0.7]).add('cone', c, [0, 0.8, 0], [0.7, 0.9, 0.7], [180, 0, 0]);
    P.add('ball', '#1a2a4a', [-0.14, 1.38, 0.3], [0.12, 0.18, 0.06], [0, 0, 0], true).add('ball', '#1a2a4a', [0.14, 1.38, 0.3], [0.12, 0.18, 0.06], [0, 0, 0], true);
    body.add(P.build());
    (body.children[0].children[0] as THREE.Mesh).material = glowMaterial(c);
  } else {
    const c = color ?? '#2e2a34';
    P.add('sphere', c, [0, 0.45, -0.2], [0.6, 0.45, 0.7]).add('sphere', shade(c, 1.2), [0, 0.4, 0.25], 0.34);
    for (const s of [-1, 1]) P.add('ball', '#ff3d3d', [s * 0.08, 0.48, 0.4], 0.05, [0, 0, 0], true);
    body.add(P.build());
    for (let i = 0; i < 8; i++) {
      const L = new THREE.Group();
      const s = i < 4 ? 1 : -1, z = ((i % 4) - 1.5) * 0.16;
      L.position.set(s * 0.18, 0.42, z + 0.05);
      P.add('cyl6', shade(c, 0.8), [s * 0.28, 0.06, 0], [0.05, 0.6, 0.05], [0, 0, s * 70]).add('cyl6', shade(c, 0.8), [s * 0.55, -0.18, 0], [0.04, 0.5, 0.04], [0, 0, s * -30]);
      L.add(P.build());
      root.add(L);
      legs.push(L);
    }
  }
  let t = Math.random() * 6, ph = 0;
  return {
    root,
    radius: kind === 'spider' ? 0.6 : 0.5,
    height: kind === 'ghost' ? 1.7 : 0.8,
    animate(dt, speed) {
      t += dt;
      ph += dt * (2 + speed * 4);
      if (kind === 'slime') { const k = Math.sin(t * (3 + speed * 2)); body.scale.set(1 + k * 0.08, 1 - k * 0.12, 1 + k * 0.08); body.position.y = speed > 0.2 ? Math.abs(k) * 0.15 : 0; }
      else if (kind === 'ghost') { body.position.y = Math.sin(t * 1.6) * 0.15; body.rotation.z = Math.sin(t * 1.1) * 0.08; }
      else legs.forEach((l, i) => (l.rotation.x = Math.sin(ph + i * 1.3) * Math.min(0.5, speed * 0.2)));
    },
  };
}

function vehicle(kind: string, color?: string): LookInstance {
  const c = color ?? ({ car: '#d93a3a', kart: '#2bb8ff', truck: '#e8a33d', hovercraft: '#3dfa9a', spaceship: '#c9d1dc' } as Record<string, string>)[kind] ?? '#ccc';
  const root = new THREE.Group();
  const P = new Parts();
  const body = new THREE.Group();
  root.add(body);
  const wheels: THREE.Group[] = [];
  if (kind === 'hovercraft' || kind === 'spaceship') {
    if (kind === 'hovercraft') P.add('box', c, [0, 0.45, 0], [1.2, 0.3, 1.9]).add('sphere', '#1a2a3a', [0, 0.7, 0.2], [0.6, 0.35, 0.7]).add('cyl', '#2a2e36', [0, 0.25, 0], [1.4, 0.2, 2.0]).add('box', '#ffc23d', [0, 0.5, -0.95], [0.9, 0.2, 0.05], [0, 0, 0], true);
    else { P.add('cone', c, [0, 0.8, 0.4], [0.7, 2.0, 0.7], [90, 0, 0]).add('cyl', c, [0, 0.8, -0.7], [0.7, 0.6, 0.7], [90, 0, 0]).add('sphere', '#2bb8ff', [0, 1.05, 0.3], [0.35, 0.25, 0.6]); for (const s of [-1, 1]) P.add('box', shade(c, 0.75), [s * 0.7, 0.75, -0.6], [0.9, 0.06, 0.6], [0, 0, s * 10]); P.add('cyl', '#ff6b3d', [0, 0.8, -1.05], [0.45, 0.1, 0.45], [90, 0, 0], true); }
    body.add(P.build());
  } else {
    const L = kind === 'truck' ? 2.6 : kind === 'kart' ? 1.5 : 2.2, W = kind === 'kart' ? 1.0 : 1.2, H = kind === 'truck' ? 0.7 : kind === 'kart' ? 0.25 : 0.45;
    const y0 = kind === 'kart' ? 0.3 : 0.55;
    P.add('box', c, [0, y0, 0], [W, H, L]);
    if (kind === 'car') P.add('box', shade(c, 0.85), [0, y0 + 0.4, -0.15], [W * 0.85, 0.4, L * 0.5]).add('box', '#1a2a3a', [0, y0 + 0.42, 0.12], [W * 0.8, 0.32, 0.05], [-20, 0, 0]);
    if (kind === 'truck') P.add('box', shade(c, 0.85), [0, y0 + 0.65, L * 0.25], [W * 0.95, 0.65, L * 0.35]).add('box', '#1a2a3a', [0, y0 + 0.75, L * 0.43], [W * 0.85, 0.35, 0.05]);
    if (kind === 'kart') P.add('box', '#2a2e36', [0, y0 + 0.3, -0.2], [0.45, 0.45, 0.12]).add('cyl', '#2a2e36', [0, y0 + 0.35, 0.3], [0.32, 0.04, 0.32], [60, 0, 0]).add('box', '#ffc23d', [0, y0 + 0.05, L / 2], [W * 0.9, 0.12, 0.08]);
    for (const s of [-1, 1]) P.add('box', '#fff4c8', [s * W * 0.32, y0 + 0.05, L / 2 + 0.01], [0.2, 0.1, 0.02], [0, 0, 0], true);
    body.add(P.build());
    const r = kind === 'kart' ? 0.22 : kind === 'truck' ? 0.42 : 0.34;
    for (const [x, z] of [[1, 1], [-1, 1], [1, -1], [-1, -1]]) {
      const G = new THREE.Group();
      G.position.set(x * (W / 2 + 0.05), r, z * L * 0.34);
      P.add('cyl', '#1e2126', [0, 0, 0], [r * 2, 0.22, r * 2], [0, 0, 90]).add('cyl6', '#9aa3b0', [0, 0, 0], [r, 0.24, r], [0, 0, 90]);
      G.add(P.build());
      root.add(G);
      wheels.push(G);
    }
  }
  let t = 0;
  return {
    root,
    radius: 1.1,
    height: 1.2,
    animate(dt, speed) {
      t += dt;
      wheels.forEach((w) => (w.children[0].rotation.x += (speed * dt) / 0.3));
      if (kind === 'hovercraft' || kind === 'spaceship') body.position.y = 0.25 + Math.sin(t * 2.4) * 0.06;
    },
  };
}

// ---------------- pickups, props, goals, hazards ----------------
const PICK_COL: Record<string, string> = { berry: '#d0306a', gem: '#2bb8ff', coin: '#f2c14e', star: '#ffd23d', orb: '#9be8ff', key: '#f2c14e', crystal: '#b98cff', mushroom: '#e04848', flower: '#f57ab6', battery: '#3dfa9a', apple: '#e04848', egg: '#f4ead2', shell: '#f4c4a8', cell: '#3dfa9a', heart: '#ff4d6d', bolt: '#ffc23d', hourglass: '#c8a46a' };

function pickup(kind: string, color: string | undefined, glow: boolean): LookInstance {
  const c = color ?? PICK_COL[kind] ?? '#fff';
  const P = new Parts();
  const g = glow;
  const y = 0.7;
  switch (kind) {
    case 'berry': P.add('ball', c, [0.08, y, 0], 0.2, [0, 0, 0], g).add('ball', c, [-0.1, y - 0.03, 0.05], 0.18, [0, 0, 0], g).add('ball', c, [0, y + 0.12, -0.05], 0.17, [0, 0, 0], g).add('cone4', '#3f8a3a', [0, y + 0.25, 0], [0.18, 0.1, 0.08]); break;
    case 'gem': P.add('oct', c, [0, y, 0], [0.32, 0.45, 0.32], [0, 0, 0], g); break;
    case 'coin': P.add('cyl', c, [0, y, 0], [0.42, 0.07, 0.42], [90, 0, 0], g).add('cyl', shade(c, 0.8), [0, y, 0], [0.3, 0.08, 0.3], [90, 0, 0]); break;
    case 'star': P.add('star', c, [0, y, 0], 0.6, [0, 0, 0], g); break;
    case 'orb': case 'cell': P.add(kind === 'cell' ? 'cyl6' : 'ball', c, [0, y, 0], kind === 'cell' ? [0.22, 0.42, 0.22] : 0.34, [0, 0, 0], true); if (kind === 'cell') P.add('cyl6', '#5b6678', [0, y + 0.25, 0], [0.25, 0.08, 0.25]).add('cyl6', '#5b6678', [0, y - 0.25, 0], [0.25, 0.08, 0.25]); break;
    case 'key': P.add('torus', c, [0, y + 0.18, 0], 0.26, [0, 0, 0], g).add('box', c, [0, y - 0.12, 0], [0.06, 0.4, 0.06], [0, 0, 0], g).add('box', c, [0.07, y - 0.26, 0], [0.12, 0.06, 0.06], [0, 0, 0], g); break;
    case 'crystal': P.add('oct', c, [0, y, 0], [0.22, 0.6, 0.22], [0, 0, 0], g).add('oct', c, [0.14, y - 0.12, 0.04], [0.12, 0.3, 0.12], [0, 0, 20], g); break;
    case 'mushroom': P.add('cyl6', '#f0e6d2', [0, y - 0.12, 0], [0.12, 0.25, 0.12]).add('sphere', c, [0, y + 0.05, 0], [0.38, 0.2, 0.38], [0, 0, 0], g).add('ball', '#ffffff', [0.08, y + 0.13, 0.08], 0.06); break;
    case 'flower': P.add('cyl6', '#3f8a3a', [0, y - 0.2, 0], [0.04, 0.4, 0.04]); for (let i = 0; i < 5; i++) P.add('ball', c, [Math.cos(i * 1.257) * 0.12, y + 0.02, Math.sin(i * 1.257) * 0.12], [0.14, 0.06, 0.14], [0, 0, 0], g); P.add('ball', '#ffd23d', [0, y + 0.04, 0], 0.09); break;
    case 'battery': P.add('cyl', c, [0, y, 0], [0.24, 0.45, 0.24], [0, 0, 0], g).add('cyl', '#c9d1dc', [0, y + 0.26, 0], [0.1, 0.08, 0.1]); break;
    case 'apple': P.add('ball', c, [0, y, 0], [0.34, 0.32, 0.34], [0, 0, 0], g).add('cyl6', '#5a3d2a', [0, y + 0.2, 0], [0.03, 0.12, 0.03]).add('sphere', '#4cc76a', [0.07, y + 0.22, 0], [0.1, 0.03, 0.06]); break;
    case 'egg': P.add('ball', c, [0, y, 0], [0.26, 0.34, 0.26], [0, 0, 0], g); break;
    case 'shell': P.add('cone6', c, [0, y, 0], [0.3, 0.32, 0.3], [0, 0, 0], g).add('sphere', shade(c, 0.85), [0, y - 0.12, 0], [0.32, 0.08, 0.32]); break;
    case 'heart': P.add('ball', c, [-0.1, y + 0.06, 0], 0.24, [0, 0, 0], true).add('ball', c, [0.1, y + 0.06, 0], 0.24, [0, 0, 0], true).add('cone4', c, [0, y - 0.14, 0], [0.42, 0.32, 0.2], [180, 0, 0], true); break;
    case 'bolt': P.add('box', c, [0.05, y + 0.12, 0], [0.12, 0.3, 0.08], [0, 0, -25], true).add('box', c, [-0.05, y - 0.12, 0], [0.12, 0.3, 0.08], [0, 0, -25], true); break;
    case 'hourglass': P.add('cone6', '#ffd9a0', [0, y + 0.12, 0], [0.26, 0.24, 0.26], [180, 0, 0], true).add('cone6', '#ffd9a0', [0, y - 0.12, 0], [0.26, 0.24, 0.26], [0, 0, 0], true).add('cyl6', c, [0, y + 0.26, 0], [0.32, 0.04, 0.32]).add('cyl6', c, [0, y - 0.26, 0], [0.32, 0.04, 0.32]); break;
    default: P.add('ball', c, [0, y, 0], 0.3, [0, 0, 0], true);
  }
  const root = new THREE.Group();
  const spin = P.build();
  root.add(spin);
  let t = Math.random() * 6;
  return {
    root,
    radius: 0.4,
    height: 1,
    animate(dt) { t += dt; spin.rotation.y += dt * 1.6; spin.position.y = Math.sin(t * 2.4) * 0.08; },
  };
}

function prop(kind: string, color: string | undefined, seed: number): LookInstance {
  const P = new Parts();
  const r = (i: number) => { const x = Math.sin(seed * 12.9898 + i * 78.233) * 43758.5453; return x - Math.floor(x); };
  const leaf = color ?? '#3f8a3a';
  let radius = 0.5, height = 1, spin: THREE.Object3D | undefined, rate = 0;
  switch (kind) {
    case 'tree': { const h = 1.6 + r(1) * 0.8; P.add('cyl6', '#6b4a32', [0, h / 2, 0], [0.3, h, 0.3]); const lc = color ?? mix('#3f8a3a', '#7aa83a', r(2)); P.add('sphere', lc, [0, h + 0.6, 0], 2.0).add('sphere', shade(lc, 0.9), [0.6, h + 0.2, 0.3], 1.3).add('sphere', shade(lc, 1.08), [-0.5, h + 0.35, -0.3], 1.4); radius = 0.3; height = h + 1.6; break; }
    case 'pine': { const h = 0.9 + r(1) * 0.6, lc = color ?? mix('#2f6a3a', '#3f7a4a', r(2)); P.add('cyl6', '#5a3d2a', [0, h / 2, 0], [0.28, h, 0.28]); for (let i = 0; i < 3; i++) P.add('cone6', shade(lc, 1 + i * 0.07), [0, h + 0.7 + i * 0.95, 0], [2.4 - i * 0.6, 1.9, 2.4 - i * 0.6], [0, r(3 + i) * 60, 0]); radius = 0.28; height = h + 3.6; break; }
    case 'dead-tree': { P.add('cyl6', '#5e5248', [0, 1.4, 0], [0.3, 2.8, 0.3]); for (let i = 0; i < 4; i++) P.add('cyl6', '#5e5248', [Math.cos(i * 1.7) * 0.4, 1.8 + i * 0.3, Math.sin(i * 1.7) * 0.4], [0.1, 1.2, 0.1], [Math.sin(i * 1.7) * 50, 0, -Math.cos(i * 1.7) * 50]); radius = 0.3; height = 3.2; break; }
    case 'palm': { for (let i = 0; i < 6; i++) P.add('cyl6', '#9a7a52', [i * 0.07, 0.3 + i * 0.6, 0], [0.3 - i * 0.02, 0.62, 0.3 - i * 0.02], [0, 0, -i * 2]); for (let i = 0; i < 7; i++) { const a = i * 51; P.add('box', leaf === '#3f8a3a' ? '#4a9a3a' : leaf, [0.45 + Math.cos(a * D) * 0.9, 3.75, Math.sin(a * D) * 0.9], [1.9, 0.06, 0.4], [0, -a, -20]); } radius = 0.3; height = 4; break; }
    case 'bush': { const lc = color ?? mix('#3f7a3a', '#5a9a42', r(1)); P.add('sphere', lc, [0, 0.45, 0], 1.0).add('sphere', shade(lc, 0.9), [0.45, 0.35, 0.1], 0.75).add('sphere', shade(lc, 1.1), [-0.4, 0.32, -0.15], 0.7); radius = 0.7; height = 0.9; break; }
    case 'rock': P.add('rock', color ?? '#8a8a86', [0, 0.3, 0], [1.2, 0.7, 1.0], [r(1) * 60, r(2) * 180, 0]); radius = 0.55; height = 0.6; break;
    case 'boulder': P.add('ico', color ?? '#7a7672', [0, 0.8, 0], [2.0, 1.6, 1.8], [r(1) * 40, r(2) * 180, 0]).add('rock', shade(color ?? '#7a7672', 0.85), [0.9, 0.3, 0.4], 0.8); radius = 1.0; height = 1.6; break;
    case 'crate': { const c = color ?? '#a9773f'; P.add('box', c, [0, 0.5, 0], 1); for (const y of [0.04, 0.96]) for (const s of [-1, 1]) { P.add('box', shade(c, 0.7), [0, y, s * 0.47], [1.02, 0.1, 0.1]); P.add('box', shade(c, 0.7), [s * 0.47, y, 0], [0.1, 0.1, 1.02]); } radius = 0.55; height = 1; break; }
    case 'barrel': { const c = color ?? '#8a5a35'; P.add('cyl', c, [0, 0.55, 0], [0.8, 1.1, 0.8]); for (const y of [0.15, 0.55, 0.95]) P.add('cyl', '#4a4a50', [0, y, 0], [0.84, 0.06, 0.84]); radius = 0.42; height = 1.1; break; }
    case 'pillar': { const c = color ?? '#b8ab95'; P.add('box', shade(c, 0.9), [0, 0.15, 0], [1.1, 0.3, 1.1]).add('cyl6', c, [0, 1.8, 0], [0.8, 3.0, 0.8]).add('box', shade(c, 0.9), [0, 3.4, 0], [1.1, 0.3, 1.1]); radius = 0.55; height = 3.6; break; }
    case 'ruin': { const c = color ?? '#a49784'; P.add('box', c, [0, 0.9, 0], [3, 1.8, 0.6]).add('box', shade(c, 0.9), [-1, 2.1, 0], [1, 0.8, 0.6]).add('box', shade(c, 0.85), [1.4, 0.2, 0.6], [0.6, 0.4, 0.5], [0, 30, 10]); radius = 1.5; height = 2.4; break; }
    case 'lamp': P.add('cyl6', '#3a3e46', [0, 1.4, 0], [0.12, 2.8, 0.12]).add('box', '#3a3e46', [0, 2.85, 0], [0.4, 0.1, 0.4]).add('ball', color ?? '#ffd9a0', [0, 2.7, 0], 0.3, [0, 0, 0], true); radius = 0.15; height = 3; break;
    case 'house': { const c = color ?? mix('#d9c7a6', '#c88a6a', r(1)); P.add('box', c, [0, 1.3, 0], [4, 2.6, 3.4]).add('cone4', mix('#8a4a3a', '#5a6a8a', r(2)), [0, 3.4, 0], [3.9, 1.8, 3.6], [0, 45, 0]).add('box', '#5a3d2a', [0, 0.8, 1.71], [0.9, 1.6, 0.05]); for (const s of [-1, 1]) P.add('box', '#ffd9a0', [s * 1.2, 1.6, 1.71], [0.6, 0.6, 0.05], [0, 0, 0], true); radius = 2.0; height = 4.3; break; }
    case 'tent': P.add('cone4', color ?? '#c8a46a', [0, 1, 0], [2.6, 2, 2.6], [0, 45, 0]).add('box', '#2a2420', [0, 0.5, 0.92], [0.6, 1.0, 0.05], [0, 0, 0]); radius = 1.2; height = 2; break;
    case 'cactus': { const c = color ?? '#4a8a4a'; P.add('cyl6', c, [0, 1.2, 0], [0.5, 2.4, 0.5]).add('cyl6', c, [0.45, 1.3, 0], [0.3, 0.3, 0.3], [0, 0, 90]).add('cyl6', c, [0.6, 1.7, 0], [0.3, 0.8, 0.3]).add('cyl6', c, [-0.45, 1.0, 0], [0.3, 0.3, 0.3], [0, 0, 90]).add('cyl6', c, [-0.6, 1.3, 0], [0.3, 0.6, 0.3]); radius = 0.3; height = 2.4; break; }
    case 'giant-mushroom': { const c = color ?? mix('#c43a6a', '#8a5cf0', r(1)); P.add('cyl6', '#efe3cc', [0, 1, 0], [0.5, 2, 0.5]).add('sphere', c, [0, 2.1, 0], [2.6, 1.0, 2.6]); for (let i = 0; i < 5; i++) P.add('ball', '#bff7ff', [Math.cos(i * 1.3) * 0.8, 2.45, Math.sin(i * 1.3) * 0.8], 0.22, [0, 0, 0], true); radius = 0.3; height = 2.6; break; }
    case 'crystal-cluster': { const c = color ?? mix('#8a5cf0', '#2bb8ff', r(1)); for (let i = 0; i < 5; i++) P.add('oct', c, [Math.cos(i * 1.4) * 0.35 * (i ? 1 : 0), 0.6 + (i ? 0 : 0.4), Math.sin(i * 1.4) * 0.35 * (i ? 1 : 0)], [0.4, i ? 1.2 : 2, 0.4], [Math.sin(i) * 20, i * 40, Math.cos(i) * 20], true); radius = 0.5; height = 1.8; break; }
    case 'fence': { const c = color ?? '#9a7a52'; for (const x of [-1.4, 0, 1.4]) P.add('box', c, [x, 0.55, 0], [0.14, 1.1, 0.14]); for (const y of [0.4, 0.85]) P.add('box', shade(c, 1.1), [0, y, 0], [3, 0.1, 0.06]); radius = 1.5; height = 1.1; break; }
    case 'statue': { const c = color ?? '#a8b0bc'; P.add('box', shade(c, 0.85), [0, 0.5, 0], [1.4, 1, 1.4]).add('cyl6', c, [0, 1.6, 0], [0.6, 1.2, 0.5]).add('sphere', c, [0, 2.45, 0], 0.55).add('cyl6', c, [0.42, 1.9, 0.1], [0.16, 0.9, 0.16], [0, 0, -30]); radius = 0.7; height = 2.8; break; }
    case 'campfire': { for (let i = 0; i < 4; i++) P.add('cyl6', '#5a3d2a', [0, 0.12, 0], [0.16, 1.2, 0.16], [90, i * 45, 0]); P.add('cone6', '#ff8a2c', [0, 0.5, 0], [0.6, 0.9, 0.6], [0, 0, 0], true).add('cone6', '#ffd23d', [0, 0.45, 0], [0.32, 0.6, 0.32], [0, 30, 0], true); radius = 0.6; height = 1; break; }
    case 'tower': { const c = color ?? '#a49784'; P.add('cyl', c, [0, 3, 0], [2.4, 6, 2.4]).add('cone', '#5a4a6a', [0, 7, 0], [3, 2, 3]).add('box', '#ffd9a0', [0, 4.5, 1.21], [0.4, 0.7, 0.05], [0, 0, 0], true); radius = 1.2; height = 8; break; }
    case 'sign': P.add('cyl6', '#6b4a32', [0, 0.7, 0], [0.12, 1.4, 0.12]).add('box', color ?? '#c8a46a', [0, 1.35, 0], [1.2, 0.6, 0.08]); radius = 0.3; height = 1.6; break;
    case 'log': P.add('cyl', color ?? '#6b4a32', [0, 0.3, 0], [0.6, 2.6, 0.6], [0, 0, 90]).add('cyl', '#c8a46a', [1.31, 0.3, 0], [0.5, 0.02, 0.5], [0, 0, 90]); radius = 1.3; height = 0.6; break;
    case 'cone': P.add('cone', color ?? '#ff7a2c', [0, 0.38, 0], [0.5, 0.75, 0.5]).add('cyl', '#f2f2f0', [0, 0.38, 0], [0.31, 0.12, 0.31]).add('box', '#2a2e36', [0, 0.02, 0], [0.6, 0.04, 0.6]); radius = 0.3; height = 0.75; break;
    case 'ice': P.add('ico', color ?? '#bfe9ff', [0, 0.7, 0], [1.6, 1.4, 1.4], [r(1) * 40, r(2) * 90, 0]); radius = 0.8; height = 1.4; break;
    case 'coral': { const c = color ?? mix('#f57ab6', '#ff8a5a', r(1)); for (let i = 0; i < 5; i++) P.add('cyl6', c, [Math.cos(i * 1.3) * 0.25, 0.5, Math.sin(i * 1.3) * 0.25], [0.15, 1 + r(i) * 0.6, 0.15], [Math.sin(i * 1.3) * 25, 0, -Math.cos(i * 1.3) * 25]); radius = 0.4; height = 1.2; break; }
    case 'antenna': P.add('cyl6', '#8a96a8', [0, 2, 0], [0.16, 4, 0.16]).add('sphere', '#c9d1dc', [0, 3.6, 0.3], [1.4, 1.4, 0.3], [-30, 0, 0]).add('ball', '#ff6b3d', [0, 4.1, 0], 0.15, [0, 0, 0], true).add('box', '#5b6678', [0, 0.2, 0], [1.2, 0.4, 1.2]); radius = 0.6; height = 4.2; break;
    case 'machine': { const c = color ?? '#5b6678'; P.add('box', c, [0, 0.9, 0], [1.6, 1.8, 1]).add('box', '#1a1d24', [0, 1.2, 0.51], [1.2, 0.6, 0.02]).add('box', '#3dfa9a', [0, 1.2, 0.52], [1.0, 0.4, 0.02], [0, 0, 0], true); for (let i = 0; i < 3; i++) P.add('ball', ['#ff6b3d', '#ffc23d', '#2bb8ff'][i], [-0.4 + i * 0.4, 0.6, 0.52], 0.08, [0, 0, 0], true); radius = 0.9; height = 1.8; break; }
    // goals
    case 'portal': { const c = color ?? '#8a5cf0'; P.add('cyl6', '#5b6678', [0, 0.1, 0], [3.2, 0.2, 3.2]); const ring = new Parts(); ring.add('torus', c, [0, 0, 0], 2.8, [0, 0, 0], true).add('disc', '#1a1030', [0, 0, 0], [2.6, 1, 2.6], [90, 0, 0]); const g = ring.build(); g.position.y = 1.7; spin = g; rate = 0.6; const root = P.build(); root.add(g); return still(root, 1.5, 3.2, spin, rate); }
    case 'flag': P.add('cyl6', '#c9d1dc', [0, 2, 0], [0.1, 4, 0.1]).add('box', color ?? '#ff6b3d', [0.6, 3.5, 0], [1.2, 0.8, 0.04], [0, 0, 0], true).add('ball', '#ffd23d', [0, 4.05, 0], 0.18); radius = 0.6; height = 4; break;
    case 'door': { const c = color ?? '#6b4a32'; P.add('box', '#8a8a86', [0, 1.6, 0], [2.6, 3.2, 0.5]).add('box', c, [0, 1.25, 0.2], [1.5, 2.5, 0.2]).add('ball', '#ffd23d', [0.5, 1.2, 0.33], 0.08, [0, 0, 0], true).add('box', '#ffd9a0', [0, 2.7, 0.26], [1.0, 0.2, 0.02], [0, 0, 0], true); radius = 1.3; height = 3.2; break; }
    case 'beacon': P.add('cyl6', '#8a96a8', [0, 1, 0], [0.8, 2, 0.8]).add('cyl6', '#5b6678', [0, 0.1, 0], [1.6, 0.2, 1.6]).add('ball', color ?? '#3dfa9a', [0, 2.5, 0], 0.9, [0, 0, 0], true); radius = 0.8; height = 3; break;
    case 'den': { const c = color ?? '#6b5a42'; P.add('sphere', c, [0, 0, 0], [4, 2.6, 3.6]).add('sphere', '#1a140e', [0, 0.45, 1.5], [1.4, 1.2, 0.8]).add('sphere', '#4a7a3a', [0.6, 1.1, -0.4], [1.6, 0.6, 1.4]); radius = 1.8; height = 1.4; break; }
    case 'ship': { const c = color ?? '#c9d1dc'; P.add('cyl', c, [0, 2.2, 0], [1.6, 3.4, 1.6]).add('cone', '#ff6b3d', [0, 4.6, 0], [1.6, 1.6, 1.6]); for (let i = 0; i < 3; i++) P.add('box', '#ff6b3d', [Math.cos(i * 2.09) * 0.9, 0.9, Math.sin(i * 2.09) * 0.9], [0.1, 1.6, 0.9], [0, -i * 120, 0]); P.add('ball', '#2bb8ff', [0, 3, 0.8], 0.35, [0, 0, 0], true); radius = 1.0; height = 5.4; break; }
    case 'chest': { const c = color ?? '#8a5a35'; P.add('box', c, [0, 0.4, 0], [1.4, 0.8, 0.9]).add('cyl', shade(c, 1.1), [0, 0.8, 0], [0.9, 1.4, 0.9], [0, 0, 90]).add('box', '#f2c14e', [0, 0.6, 0.46], [0.2, 0.3, 0.04], [0, 0, 0], true); for (let i = 0; i < 6; i++) P.add('cyl', '#f2c14e', [-0.4 + i * 0.16, 1.28, 0], [0.18, 0.04, 0.18], [0, 0, 10], true); radius = 0.8; height = 1.3; break; }
    case 'finish': { for (const s of [-1, 1]) P.add('cyl6', '#e9ecef', [s * 4.2, 1.8, 0], [0.24, 3.6, 0.24]); for (let i = 0; i < 12; i++) P.add('box', i % 2 ? '#111' : '#f2f2f0', [-3.85 + i * 0.7, 3.4, 0], [0.7, 0.6, 0.06]); for (let i = 0; i < 12; i++) P.add('box', i % 2 ? '#f2f2f0' : '#111', [-3.85 + i * 0.7, 0.01, 0], [0.7, 0.02, 0.7]); radius = 4; height = 3.7; break; }
    // hazards
    case 'spikes': for (let i = 0; i < 9; i++) P.add('cone4', '#b8c0cc', [(i % 3 - 1) * 0.45, 0.3, (Math.floor(i / 3) - 1) * 0.45], [0.3, 0.6, 0.3]); P.add('box', '#3a3e46', [0, 0.03, 0], [1.4, 0.06, 1.4]); radius = 0.75; height = 0.6; break;
    case 'lava': case 'acid': P.add('cyl', kind === 'lava' ? '#ff5a1a' : '#7aff3d', [0, 0.03, 0], [3, 0.05, 3], [0, 0, 0], true).add('cyl', '#3a2a24', [0, 0.01, 0], [3.4, 0.03, 3.4]); radius = 1.5; height = 0.1; break;
    case 'fire': P.add('cone6', '#ff8a2c', [0, 0.6, 0], [1, 1.2, 1], [0, 0, 0], true).add('cone6', '#ffd23d', [0.2, 0.45, 0.1], [0.5, 0.8, 0.5], [0, 0, 0], true).add('cyl6', '#2a2420', [0, 0.05, 0], [1.2, 0.1, 1.2]); radius = 0.6; height = 1.2; break;
    case 'mine': { P.add('ball', '#3a3e46', [0, 0.35, 0], 0.6); for (let i = 0; i < 6; i++) P.add('cone4', '#5b6678', [Math.cos(i) * 0.3, 0.35 + Math.sin(i * 2) * 0.2, Math.sin(i) * 0.3], [0.1, 0.25, 0.1], [Math.sin(i) * 90, 0, -Math.cos(i) * 90]); P.add('ball', '#ff3d3d', [0, 0.67, 0], 0.14, [0, 0, 0], true); radius = 0.45; height = 0.7; break; }
    case 'saw': { const S = new Parts(); S.add('cyl', '#c9d1dc', [0, 0, 0], [1.4, 0.06, 1.4], [90, 0, 0]); for (let i = 0; i < 12; i++) S.add('cone4', '#e9ecef', [Math.cos(i * 0.52) * 0.75, Math.sin(i * 0.52) * 0.75, 0], [0.14, 0.2, 0.06], [0, 0, i * 30 - 90]); const g = S.build(); g.position.y = 0.6; P.add('box', '#ffc23d', [0, 0.05, 0], [1.6, 0.1, 0.3]); const root = P.build(); root.add(g); return { root, radius: 0.7, height: 1.3, animate(dt) { g.rotation.z -= dt * 12; } }; }
    case 'laser': for (const s of [-1, 1]) P.add('box', '#3a3e46', [s * 1.5, 0.6, 0], [0.25, 1.2, 0.25]); P.add('box', color ?? '#ff3d3d', [0, 0.7, 0], [3, 0.06, 0.06], [0, 0, 0], true).add('box', color ?? '#ff3d3d', [0, 0.35, 0], [3, 0.06, 0.06], [0, 0, 0], true); radius = 1.5; height = 1.2; break;
    case 'thorns': for (let i = 0; i < 8; i++) P.add('cone4', '#3a2a24', [Math.cos(i) * 0.5, 0.35, Math.sin(i * 1.7) * 0.5], [0.15, 0.7, 0.15], [Math.sin(i) * 30, 0, Math.cos(i) * 30]); P.add('sphere', '#3a5a2a', [0, 0.2, 0], [1.6, 0.4, 1.6]); radius = 0.8; height = 0.7; break;
    // checkpoints
    case 'banner': P.add('cyl6', '#8a96a8', [0, 1.3, 0], [0.1, 2.6, 0.1]).add('box', color ?? '#2bb8ff', [0, 2.0, 0.05], [0.7, 1.0, 0.04], [0, 0, 0], true); radius = 0.6; height = 2.6; break;
    case 'lantern': P.add('cyl6', '#3a3e46', [0, 0.6, 0], [0.12, 1.2, 0.12]).add('box', color ?? '#ffd23d', [0, 1.35, 0], [0.35, 0.45, 0.35], [0, 0, 0], true); radius = 0.6; height = 1.6; break;
    case 'ring': P.add('torus', color ?? '#ffc23d', [0, 2.6, 0], [5, 5, 3], [0, 0, 0], true); for (const s of [-1, 1]) P.add('cyl6', '#5b6678', [s * 2.4, 0.4, 0], [0.2, 0.8, 0.2]); radius = 2.5; height = 5; break;
    // ground-level scenery used by the builder (not in the spec)
    case 'hill': P.add('sphere', color ?? '#4d6b33', [0, 0, 0], [1, 0.5, 1]); radius = 0.5; height = 0.25; break;
    case 'mountain': P.add('cone6', color ?? '#6a6a72', [0, 0.5, 0], [1, 1, 1], [0, r(1) * 60, 0]).add('cone6', '#eef2f6', [0, 0.85, 0], [0.32, 0.3, 0.32], [0, r(1) * 60, 0]); radius = 0.5; height = 1; break;
    case 'grass-tuft': { const c = color ?? '#5a8a3a'; for (let i = 0; i < 5; i++) P.add('cone4', shade(c, 0.85 + r(i) * 0.3), [Math.cos(i * 1.3) * 0.15, 0.15, Math.sin(i * 1.3) * 0.15], [0.08, 0.35 + r(i + 3) * 0.2, 0.08], [Math.sin(i) * 20, 0, Math.cos(i) * 20]); radius = 0.2; height = 0.4; break; }
    default: P.add('box', color ?? '#a0a6ae', [0, 0.5, 0], 1);
  }
  return still(P.build(), radius, height, spin, rate);
}

const CREATURES = new Set(Object.keys(QUADS).concat(Object.keys(BIPEDS), ['ghost', 'slime', 'spider', 'bat', 'bird', 'bee', 'drone']));
const VEHICLES = new Set(['car', 'kart', 'truck', 'hovercraft', 'spaceship']);
const PICKUPS = new Set(Object.keys(PICK_COL));

/** True for looks that move by themselves (creatures and vehicles). */
export function isAnimatedLook(kind: string) {
  return CREATURES.has(kind) || VEHICLES.has(kind);
}

/** Builds a look. Unknown names fall back to a grey box, so a bad name never breaks a scene. */
export function createLook(kind: string, opts: LookOptions = {}): LookInstance {
  const color = opts.color || undefined;
  if (QUADS[kind]) return quadruped(QUADS[kind], color);
  if (BIPEDS[kind]) return biped(BIPEDS[kind], color);
  if (kind === 'bat' || kind === 'bird' || kind === 'bee' || kind === 'drone') return flyer(kind, color);
  if (kind === 'ghost' || kind === 'slime' || kind === 'spider') return blob(kind, color);
  if (VEHICLES.has(kind)) return vehicle(kind, color);
  if (PICKUPS.has(kind)) return pickup(kind, color, opts.glow ?? true);
  return prop(kind, color, opts.seed ?? 1);
}

/** Collision shape per look at size 1 (props only; creatures use distance checks). */
export function lookCollider(kind: string): { shape: 'box' | 'cylinder' | 'sphere'; size?: V3; radius?: number; height?: number; offset?: V3 } | null {
  switch (kind) {
    case 'tree': case 'pine': case 'palm': case 'dead-tree': return { shape: 'cylinder', radius: 0.3, height: 3, offset: [0, 1.5, 0] };
    case 'giant-mushroom': return { shape: 'cylinder', radius: 0.3, height: 2.2, offset: [0, 1.1, 0] };
    case 'cactus': case 'lamp': case 'sign': case 'antenna': case 'flag': return { shape: 'cylinder', radius: 0.25, height: 2.4, offset: [0, 1.2, 0] };
    case 'rock': return { shape: 'sphere', radius: 0.5, offset: [0, 0.2, 0] };
    case 'boulder': case 'ice': return { shape: 'sphere', radius: 0.95, offset: [0, 0.7, 0] };
    case 'crate': return { shape: 'box', size: [1, 1, 1], offset: [0, 0.5, 0] };
    case 'barrel': return { shape: 'cylinder', radius: 0.42, height: 1.1, offset: [0, 0.55, 0] };
    case 'pillar': return { shape: 'cylinder', radius: 0.5, height: 3.6, offset: [0, 1.8, 0] };
    case 'ruin': return { shape: 'box', size: [3, 2.4, 0.6], offset: [0, 1.2, 0] };
    case 'house': return { shape: 'box', size: [4, 4, 3.4], offset: [0, 2, 0] };
    case 'tent': return { shape: 'cylinder', radius: 1.0, height: 2, offset: [0, 1, 0] };
    case 'fence': return { shape: 'box', size: [3, 1.1, 0.2], offset: [0, 0.55, 0] };
    case 'statue': return { shape: 'box', size: [1.4, 2.8, 1.4], offset: [0, 1.4, 0] };
    case 'tower': return { shape: 'cylinder', radius: 1.2, height: 8, offset: [0, 4, 0] };
    case 'log': return { shape: 'box', size: [2.6, 0.6, 0.6], offset: [0, 0.3, 0] };
    case 'machine': return { shape: 'box', size: [1.6, 1.8, 1], offset: [0, 0.9, 0] };
    case 'crystal-cluster': return { shape: 'cylinder', radius: 0.45, height: 1.8, offset: [0, 0.9, 0] };
    case 'coral': return { shape: 'cylinder', radius: 0.35, height: 1.2, offset: [0, 0.6, 0] };
    case 'door': return { shape: 'box', size: [2.6, 3.2, 0.5], offset: [0, 1.6, 0] };
    case 'ship': return { shape: 'cylinder', radius: 0.9, height: 5, offset: [0, 2.5, 0] };
    case 'chest': return { shape: 'box', size: [1.4, 1.2, 0.9], offset: [0, 0.6, 0] };
    case 'beacon': return { shape: 'cylinder', radius: 0.5, height: 2.4, offset: [0, 1.2, 0] };
    default: return null;
  }
}
