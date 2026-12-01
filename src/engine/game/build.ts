/**
 * Builds a Zron scene from a game spec: the level layout (open ground, walled arena, rooms, race track or
 * side-scrolling platforms), light and sky from biome, time of day and palette, the player with its
 * controller, every entity group placed by its placement rule, and one Game entity carrying the rules.
 * The output is ordinary scene JSON (built-in components and built-in scripts only), so it opens in the
 * editor like any other project and can be edited by hand afterwards.
 */
import * as THREE from 'three';
import type { EntityData, SceneData } from '../ecs/scene';
import { rng } from '../math';
import { validateSpec, objectiveText, type GameSpec, type EntitySpec } from './spec';
import { lookCollider } from './looks';

type V3 = [number, number, number];
type Comp = EntityData['components'];

interface Biome { tex: string; tint: string; zenith: string; horizon: string; ground: string; fog: string; outside: 'hills' | 'mountains' | 'dunes' | 'city' | 'none'; hill: string; wall: string; wallTex: string }
const BIOMES: Record<GameSpec['world']['biome'], Biome> = {
  forest: { tex: 'grass', tint: '#4f7034', zenith: '#3f6fb5', horizon: '#cfe0d8', ground: '#3a4a2a', fog: '#a9bfb0', outside: 'hills', hill: '#3f6a34', wall: '#6b5a42', wallTex: 'rock' },
  meadow: { tex: 'grass', tint: '#6a8a3e', zenith: '#3a74c8', horizon: '#d8e8f0', ground: '#4a5a32', fog: '#c8d8e0', outside: 'hills', hill: '#5a8a3a', wall: '#8a7a5a', wallTex: 'rock' },
  desert: { tex: 'sand', tint: '#d8b884', zenith: '#4a86c8', horizon: '#f2dcb4', ground: '#a88a5a', fog: '#e8d2a8', outside: 'dunes', hill: '#d2b07a', wall: '#b8946a', wallTex: 'brick' },
  snow: { tex: 'snow', tint: '#e8eef4', zenith: '#5a86c0', horizon: '#e8f0f8', ground: '#c8d4e0', fog: '#dfe8f2', outside: 'mountains', hill: '#e9eff5', wall: '#b8c4d0', wallTex: 'rock' },
  beach: { tex: 'sand', tint: '#e8d4a4', zenith: '#2f86d8', horizon: '#d8f0f8', ground: '#c8b07a', fog: '#cfe8f2', outside: 'hills', hill: '#5a9a4a', wall: '#a89a7a', wallTex: 'rock' },
  swamp: { tex: 'mud', tint: '#4a5a32', zenith: '#5a6a6a', horizon: '#a8b494', ground: '#3a4228', fog: '#8a9a7a', outside: 'hills', hill: '#3a4a2a', wall: '#4a4232', wallTex: 'mud' },
  volcano: { tex: 'lava-rock', tint: '#3a2e2c', zenith: '#3a2a3a', horizon: '#d8784a', ground: '#2a2020', fog: '#6a3a2a', outside: 'mountains', hill: '#2e2626', wall: '#3a2e2c', wallTex: 'lava-rock' },
  city: { tex: 'asphalt', tint: '#4a4c54', zenith: '#3a5a8a', horizon: '#d8d0c8', ground: '#3a3c42', fog: '#a8a8b4', outside: 'city', hill: '#5a5c64', wall: '#7a7c84', wallTex: 'brick' },
  space: { tex: 'moon', tint: '#8a8a94', zenith: '#05060c', horizon: '#2a2a4a', ground: '#3a3a44', fog: '#12142a', outside: 'mountains', hill: '#6a6a74', wall: '#5a5c6a', wallTex: 'metal' },
  cave: { tex: 'rock', tint: '#5a5450', zenith: '#101014', horizon: '#2a2630', ground: '#1a1818', fog: '#1e1c24', outside: 'none', hill: '#3a3634', wall: '#4a4440', wallTex: 'rock' },
  dungeon: { tex: 'floor', tint: '#6a6058', zenith: '#101018', horizon: '#2a2630', ground: '#1a1818', fog: '#1a1820', outside: 'none', hill: '#3a3634', wall: '#6a6058', wallTex: 'brick' },
  lab: { tex: 'metal', tint: '#7a8290', zenith: '#2a3a5a', horizon: '#a8b8c8', ground: '#2a2e36', fog: '#4a5468', outside: 'none', hill: '#5a6270', wall: '#8a92a0', wallTex: 'metal' },
};

interface TimeP { sun: [number, number]; sunColor: string; sunI: number; hemi: number; exposure: number; skyMul: number; skyTint: string }
const TIMES: Record<GameSpec['world']['time'], TimeP> = {
  dawn: { sun: [80, 10], sunColor: '#ffc8a0', sunI: 2.4, hemi: 0.55, exposure: 1.0, skyMul: 0.85, skyTint: '#f8b8a0' },
  day: { sun: [215, 48], sunColor: '#fff1dc', sunI: 3.4, hemi: 0.6, exposure: 1.0, skyMul: 1, skyTint: '#ffffff' },
  dusk: { sun: [250, 9], sunColor: '#ffa868', sunI: 2.6, hemi: 0.5, exposure: 1.0, skyMul: 0.8, skyTint: '#ff9a6a' },
  // moonlight bright enough to see the ground, the trees and the hunters (the 0.75 / 1.25 night was near black on video)
  night: { sun: [160, 38], sunColor: '#a8bcff', sunI: 2.0, hemi: 1.15, exposure: 1.5, skyMul: 0.24, skyTint: '#5a6aa8' },
};

const PALETTES: Record<GameSpec['world']['palette'], { contrast: number; saturation: number; temperature: number; tint: number; vignette: number; lift: number; accent: string; bloom: number }> = {
  natural: { contrast: 1.05, saturation: 1.06, temperature: 0.05, tint: 0, vignette: 0.24, lift: 0.005, accent: '#3dfa9a', bloom: 0.4 },
  warm: { contrast: 1.06, saturation: 1.1, temperature: 0.35, tint: 0.02, vignette: 0.28, lift: 0.01, accent: '#ffc23d', bloom: 0.45 },
  cool: { contrast: 1.04, saturation: 0.96, temperature: -0.3, tint: 0, vignette: 0.24, lift: 0.01, accent: '#2bb8ff', bloom: 0.4 },
  neon: { contrast: 1.1, saturation: 1.25, temperature: -0.1, tint: 0.05, vignette: 0.32, lift: 0, accent: '#ff4dd2', bloom: 0.7 },
  pastel: { contrast: 0.94, saturation: 0.9, temperature: 0.1, tint: 0.03, vignette: 0.12, lift: 0.04, accent: '#f57ab6', bloom: 0.35 },
  dark: { contrast: 1.12, saturation: 0.82, temperature: -0.15, tint: -0.02, vignette: 0.42, lift: 0, accent: '#ff6b3d', bloom: 0.55 },
  vivid: { contrast: 1.08, saturation: 1.28, temperature: 0.08, tint: 0, vignette: 0.2, lift: 0.005, accent: '#3dfa9a', bloom: 0.45 },
};

const shadeHex = (hex: string, k: number) => {
  const n = parseInt(hex.slice(1), 16);
  const f = (v: number) => Math.max(0, Math.min(255, Math.round(v * k))).toString(16).padStart(2, '0');
  return '#' + f(n >> 16) + f((n >> 8) & 255) + f(n & 255);
};
const mixHex = (a: string, b: string, t: number) => {
  const A = parseInt(a.slice(1), 16), B = parseInt(b.slice(1), 16);
  const ch = (s: number) => Math.round(((A >> s) & 255) * (1 - t) + ((B >> s) & 255) * t).toString(16).padStart(2, '0');
  return '#' + ch(16) + ch(8) + ch(0);
};

const SIZE = { small: 52, medium: 76, large: 104 };
const CONTROLLER_SCRIPT = { 'third-person': 'ThirdPerson', 'first-person': 'FirstPerson', 'top-down': 'TopDown', 'side-scroller': 'SideScroller', vehicle: 'Vehicle' } as const;
const CONTROLS_HINT = {
  'third-person': 'WASD move   Mouse look   Shift run   Space jump',
  'first-person': 'WASD move   Mouse look   Shift run   Space jump',
  'top-down': 'WASD move   Shift run   Space jump',
  'side-scroller': 'A / D move   Shift run   Space jump',
  vehicle: 'W throttle   S brake   A / D steer   Shift boost',
} as const;
const SPEEDS = { slow: { walk: 3.2, run: 5.0 }, normal: { walk: 4.2, run: 6.6 }, fast: { walk: 5.4, run: 8.4 } };
const FLYERS = new Set(['bat', 'bird', 'bee', 'drone', 'ghost', 'dragon']);

export interface BuildResult {
  scene: SceneData;
  /** The spec actually built (after validation). */
  spec: GameSpec;
  repairs: string[];
}

/** Builds scene JSON from a spec (which is validated and repaired first). Deterministic for a given spec. */
export function buildGame(input: unknown): BuildResult {
  const { spec, repairs } = validateSpec(input);
  const r = rng(spec.seed || 1);
  const B = BIOMES[spec.world.biome], T = TIMES[spec.world.time], PAL = PALETTES[spec.world.palette];
  let id = 1;
  const ents: EntityData[] = [];
  const add = (name: string, components: Comp, extra: Partial<EntityData> = {}) => {
    const e: EntityData = { id: id++, name, components, ...extra };
    ents.push(e);
    return e.id;
  };
  const tf = (position: V3, rotY = 0, scale: V3 | number = 1) => ({ position, rotation: [0, rotY, 0], scale: typeof scale === 'number' ? [scale, scale, scale] : scale });
  const kind = spec.world.kind;
  const H = SIZE[spec.world.size] / 2;
  const night = spec.world.time === 'night';
  const indoor = spec.world.biome === 'dungeon' || spec.world.biome === 'cave' || spec.world.biome === 'lab';

  // ---------------- light ----------------
  const sunI = T.sunI * (indoor ? 0.75 : 1);
  add('Sun', { Transform: { position: [0, 0, 0], rotation: sunRotation(T.sun), scale: [1, 1, 1] }, Light: { type: 'directional', color: T.sunColor, intensity: sunI, castShadow: true, shadowSize: Math.min(70, H * 1.6) } }, { tags: ['sun'] });
  add('Sky fill', { Transform: tf([0, 10, 0]), Light: { type: 'hemisphere', color: mixHex(B.horizon, T.skyTint, 0.4), groundColor: B.ground, intensity: T.hemi } }, { tags: ['sky'] });

  // ---------------- layout ----------------
  const occupied: { x: number; z: number; r: number }[] = [];
  const free = (x: number, z: number, rad: number) => occupied.every((o) => Math.hypot(o.x - x, o.z - z) > o.r + rad);
  const claim = (x: number, z: number, rad: number) => occupied.push({ x, z, r: rad });
  let spawn: V3 = [0, 0, H * 0.62];
  let spawnYaw = 180;
  let farPoint: V3 = [0, 0, -H * 0.72];
  let path: V3[] = [];
  let platforms: { x: number; y: number; z: number; w: number }[] = [];
  let inPlay = (x: number, z: number) => Math.abs(x) < H - 2.5 && Math.abs(z) < H - 2.5;
  const groundTex = (t: string, tint: string) => `proc:${t}?tint=${encodeURIComponent(tint)}`;
  const solid = (name: string, pos: V3, size: V3, color: string, map = '', uv: [number, number] = [1, 1], rotY = 0, shadow = true) =>
    add(name, { Transform: { position: pos, rotation: [0, rotY, 0], scale: size }, MeshRenderer: { shape: 'box', color, roughness: 0.9, map, uvScale: uv, castShadow: shadow }, Collider: { shape: 'auto' } });
  const wallBlock = (name: string, x: number, z: number, w: number, d: number, h: number) => solid(name, [x, h / 2, z], [w, h, d], '#ffffff', groundTex(B.wallTex, B.wall), [Math.max(1, Math.round(Math.max(w, d) / 4)), Math.max(1, Math.round(h / 4))]);
  const invisibleWall = (name: string, x: number, z: number, w: number, d: number) => add(name, { Transform: tf([x, 3, z]), Collider: { shape: 'box', size: [w, 6, d] } }, { tags: ['bounds'] });

  if (kind === 'platforms') {
    const n = spec.world.size === 'small' ? 10 : spec.world.size === 'medium' ? 15 : 22;
    const side = spec.player.controller === 'side-scroller';
    let x = 0, y = 2, z = 0;
    platforms.push({ x: 0, y, z: 0, w: 12 });
    x = 6;
    // every jump must be makeable from the platform edge at an easy pace (between walk and run): the gap
    // and the rise are limited by the jump arc (jump speed, gravity 22) with 0.3 m to spare
    const pace = (SPEEDS[spec.player.speed].walk + SPEEDS[spec.player.speed].run) / 2, jv = side ? 9.2 : 7.6, grav = 22;
    const arc = (gap: number) => { const t = (gap + 0.3) / pace; return jv * t - (grav / 2) * t * t; };
    let maxGap = 2;
    while (maxGap < 3.8 && arc(maxGap + 0.05) > 0.3) maxGap += 0.05;
    for (let i = 1; i < n; i++) {
      const gap = Math.min(maxGap, 2 + r() * 1.8), w = 4 + r() * 6;
      y = Math.max(0.5, Math.min(9, y + Math.min((r() - 0.45) * 3.2, arc(gap) - 0.3)));
      if (!side) z = Math.max(-10, Math.min(10, z + (r() - 0.5) * 6));
      platforms.push({ x: x + gap + w / 2, y, z, w });
      x += gap + w;
    }
    platforms.push({ x: x + 3 + 6, y: Math.max(1, y - 0.5), z, w: 12 });
    platforms.forEach((p, i) => solid(i === 0 ? 'Start platform' : i === platforms.length - 1 ? 'Goal platform' : `Platform ${i}`, [p.x, p.y - 1, side ? -1 : p.z], [p.w, 2, side ? 6 : 6], '#ffffff', groundTex(B.tex, B.tint), [Math.max(1, Math.round(p.w / 3)), 2]));
    spawn = [1, platforms[0].y, 0];
    spawnYaw = 90;
    const last = platforms[platforms.length - 1];
    farPoint = [last.x + 2, last.y, side ? 0 : last.z];
    path = platforms.slice(1).map((p) => [p.x, p.y, side ? 0 : p.z] as V3);
    inPlay = () => true;
    // a backdrop: hills and mountains behind the play line
    for (let i = 0; i < Math.ceil(x / 14) + 3; i++) {
      const hx = -20 + i * 14 + r() * 6;
      add('Backdrop', { Transform: tf([hx, -6, -30 - r() * 20], r() * 360, [18 + r() * 14, 16 + r() * 18, 18 + r() * 14]), Look: { kind: B.outside === 'dunes' ? 'hill' : 'mountain', color: shadeHex(B.hill, 0.8 + r() * 0.3), seed: i } });
    }
    add('Far ground', { Transform: tf([x / 2, -8, -30], 0, [x + 160, 1, 80]), MeshRenderer: { shape: 'plane', color: '#ffffff', map: groundTex(B.tex, shadeHex(B.tint, 0.8)), uvScale: [40, 16], castShadow: false } });
  } else if (kind === 'track') {
    const A = H * 0.78, Bz = H * 0.5, W = 10;
    add('Ground', { Transform: tf([0, 0, 0], 0, [H * 2 + 40, 1, H * 2 + 40]), MeshRenderer: { shape: 'plane', color: '#ffffff', map: groundTex(B.tex === 'asphalt' ? 'grass' : B.tex, B.tint), uvScale: [Math.round(H / 3), Math.round(H / 3)] }, Collider: { shape: 'box', size: [H * 2 + 40, 0.2, H * 2 + 40], offset: [0, -0.1, 0] } });
    const N = 44;
    const at = (t: number): V3 => [Math.cos(t * Math.PI * 2) * A, 0, Math.sin(t * Math.PI * 2) * Bz];
    for (let i = 0; i < N; i++) {
      const p = at(i / N), q = at((i + 1) / N);
      const len = Math.hypot(q[0] - p[0], q[2] - p[2]) + 0.6;
      const yaw = (Math.atan2(q[0] - p[0], q[2] - p[2]) * 180) / Math.PI;
      add(`Road ${i + 1}`, { Transform: { position: [(p[0] + q[0]) / 2, 0.02, (p[2] + q[2]) / 2], rotation: [0, yaw, 0], scale: [W, 0.04, len] }, MeshRenderer: { shape: 'box', color: '#ffffff', map: 'proc:asphalt', uvScale: [2, Math.max(1, Math.round(len / 5))], castShadow: false } }, { tags: ['road'] });
      for (let k = 0; k < 2; k++) {
        const s = k ? 1 : -1, off = (W / 2 + 0.3) * s;
        const ex = (p[0] + q[0]) / 2 + Math.cos((yaw * Math.PI) / 180) * off, ez = (p[2] + q[2]) / 2 - Math.sin((yaw * Math.PI) / 180) * off;
        add(`Kerb ${i + 1}${k ? 'b' : 'a'}`, { Transform: { position: [ex, 0.05, ez], rotation: [0, yaw, 0], scale: [0.6, 0.1, len] }, MeshRenderer: { shape: 'box', color: i % 2 ? '#e9ecef' : '#d93a3a', roughness: 0.6, castShadow: false } });
      }
    }
    for (let i = 0; i < 64; i++) path.push(at(i / 64));
    spawn = at(0.02);
    const tan = at(0.03);
    spawnYaw = (Math.atan2(tan[0] - spawn[0], tan[2] - spawn[2]) * 180) / Math.PI;
    farPoint = at(0.5);
    for (const p of path) claim(p[0], p[2], W / 2 - 0.5);
    for (const [x, z, w, d] of [[0, H + 2, H * 2 + 8, 2], [0, -H - 2, H * 2 + 8, 2], [H + 2, 0, 2, H * 2 + 8], [-H - 2, 0, 2, H * 2 + 8]] as [number, number, number, number][]) invisibleWall('Bounds', x, z, w, d);
  } else if (kind === 'rooms') {
    const n = spec.world.size === 'small' ? 3 : spec.world.size === 'medium' ? 4 : 5;
    const R = 12, half = (n * R) / 2, wh = 4;
    add('Floor', { Transform: tf([0, 0, 0], 0, [n * R, 1, n * R]), MeshRenderer: { shape: 'plane', color: '#ffffff', map: groundTex(B.tex, B.tint), uvScale: [n * 3, n * 3] }, Collider: { shape: 'box', size: [n * R, 0.2, n * R], offset: [0, -0.1, 0] } });
    // outer walls
    for (const s of [-1, 1]) { wallBlock('Outer wall', 0, s * (half + 0.4), n * R + 1.6, 0.8, wh); wallBlock('Outer wall', s * (half + 0.4), 0, 0.8, n * R + 1.6, wh); }
    // inner walls with a doorway in each, so every room connects to its neighbours
    const door = 3.2;
    for (let i = 1; i < n; i++) for (let j = 0; j < n; j++) {
      const wx = -half + i * R, z0 = -half + j * R, seg = (R - door) / 2;
      wallBlock('Wall', wx, z0 + seg / 2, 0.6, seg, wh);
      wallBlock('Wall', wx, z0 + R - seg / 2, 0.6, seg, wh);
      const wz = -half + i * R, x0 = -half + j * R;
      wallBlock('Wall', x0 + seg / 2, wz, seg, 0.6, wh);
      wallBlock('Wall', x0 + R - seg / 2, wz, seg, 0.6, wh);
      claim(wx, z0 + seg / 2, seg / 2); claim(wx, z0 + R - seg / 2, seg / 2); claim(x0 + seg / 2, wz, seg / 2); claim(x0 + R - seg / 2, wz, seg / 2);
    }
    const roomC = (i: number, j: number): V3 => [-half + (i + 0.5) * R, 0, -half + (j + 0.5) * R];
    spawn = roomC(0, n - 1);
    spawnYaw = 180;
    farPoint = roomC(n - 1, 0);
    inPlay = (x, z) => {
      const lx = ((x + half) % R + R) % R, lz = ((z + half) % R + R) % R;
      return Math.abs(x) < half - 1.4 && Math.abs(z) < half - 1.4 && lx > 1.4 && lx < R - 1.4 && lz > 1.4 && lz < R - 1.4;
    };
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) path.push(roomC(j % 2 ? n - 1 - i : i, n - 1 - j));
  } else {
    const arena = kind === 'arena';
    const AR = arena ? H * 0.55 : H;
    add('Ground', { Transform: tf([0, 0, 0], 0, [H * 2 + 140, 1, H * 2 + 140]), MeshRenderer: { shape: 'plane', color: '#ffffff', map: groundTex(B.tex, B.tint), uvScale: [Math.round((H * 2 + 140) / 5), Math.round((H * 2 + 140) / 5)] }, Collider: { shape: 'box', size: [H * 2 + 140, 0.2, H * 2 + 140], offset: [0, -0.1, 0] } });
    if (arena) {
      const segs = 28;
      for (let i = 0; i < segs; i++) {
        const a = (i / segs) * Math.PI * 2, len = (2 * Math.PI * AR) / segs + 0.4;
        wallBlock('Arena wall', Math.cos(a) * (AR + 0.5), Math.sin(a) * (AR + 0.5), 1, len, 2.6);
        ents[ents.length - 1].components.Transform.rotation = [0, (-a * 180) / Math.PI, 0];
      }
      spawn = [0, 0, AR * 0.55];
      farPoint = [0, 0, -AR * 0.6];
      inPlay = (x, z) => Math.hypot(x, z) < AR - 2;
    } else {
      for (const [x, z, w, d] of [[0, H, H * 2, 1], [0, -H, H * 2, 1], [H, 0, 1, H * 2], [-H, 0, 1, H * 2]] as [number, number, number, number][]) invisibleWall('Bounds', x, z, w, d);
    }
    // a winding path from the spawn to the far point
    for (let i = 0; i <= 24; i++) {
      const t = i / 24;
      path.push([Math.sin(t * Math.PI * 2.2 + spec.seed) * H * 0.35, 0, spawn[2] + (farPoint[2] - spawn[2]) * t]);
    }
  }
  claim(spawn[0], spawn[2], kind === 'track' ? 3 : 3.5);

  // scenery outside the play area: hills, dunes, mountains or a skyline (no colliders, never in the way)
  if (kind !== 'platforms' && kind !== 'rooms' && B.outside !== 'none') {
    const ring = H + (kind === 'arena' ? -H * 0.3 : 6);
    const count = 26;
    for (let i = 0; i < count; i++) {
      const a = (i / count) * Math.PI * 2 + r() * 0.2, d = ring + 6 + r() * 30;
      const x = Math.cos(a) * d, z = Math.sin(a) * d;
      if (B.outside === 'city') add('Skyline', { Transform: tf([x, 0, z], r() * 360, [1.5 + r(), 1.5 + r() * 2.5, 1.5 + r()]), Look: { kind: 'house', seed: i } });
      else if (B.outside === 'mountains') add('Mountain', { Transform: tf([x * 1.3, -2, z * 1.3], r() * 360, [26 + r() * 20, 18 + r() * 26, 26 + r() * 20]), Look: { kind: 'mountain', color: shadeHex(B.hill, 0.75 + r() * 0.3), seed: i } });
      else add('Hill', { Transform: tf([x, -1.5, z], r() * 360, [18 + r() * 16, 6 + r() * 10, 18 + r() * 16]), Look: { kind: 'hill', color: shadeHex(B.hill, 0.8 + r() * 0.3), seed: i } });
    }
  }
  if (kind === 'open' && (spec.world.biome === 'forest' || spec.world.biome === 'meadow' || spec.world.biome === 'swamp')) {
    for (let i = 0; i < 60; i++) {
      const x = (r() * 2 - 1) * (H - 2), z = (r() * 2 - 1) * (H - 2);
      add('Grass', { Transform: tf([x, 0, z], r() * 360, 1 + r() * 0.8), Look: { kind: 'grass-tuft', color: shadeHex(B.hill, 1 + r() * 0.3), seed: i } });
    }
  }

  // ---------------- entities ----------------
  const placeGroup = (g: EntitySpec): V3[] => {
    const out: V3[] = [];
    const size = g.size ?? 1;
    const rad = Math.max(0.8, (lookCollider(g.look)?.radius ?? (lookCollider(g.look)?.size ? Math.max(lookCollider(g.look)!.size![0], lookCollider(g.look)!.size![2]) / 2 : 0.6)) * size + (g.kind === 'prop' ? 0.9 : 0.6));
    let relax = 1;
    const tryAt = (x: number, z: number, y = 0) => {
      if (!inPlay(x, z) || !free(x, z, rad * relax)) return false;
      claim(x, z, rad);
      out.push([x, y, z]);
      return true;
    };
    if (kind === 'platforms') {
      // on top of the platforms, never on the start platform, the goal on the last one
      const side = spec.player.controller === 'side-scroller';
      const plats = platforms.slice(1, -1);
      for (let i = 0; i < g.count; i++) {
        if (g.kind === 'goal') { const last = platforms[platforms.length - 1]; out.push([last.x + 2, last.y, side ? 0 : last.z]); break; }
        let p = plats[Math.floor(((i + 0.5) / g.count) * plats.length + (g.placement === 'scattered' ? r() * 2 - 1 : 0)) % plats.length] ?? plats[0];
        // walkers need room: a platform at least 6.5 m wide (the next one along), so a player landing from a jump has
        // space beside the patrol (their range keeps 2.6 m clear at each end)
        // hazards sit mid-platform and need about 3.5 m after them to land a hop, so they go on platforms 8 m or wider
        const need = g.kind === 'enemy' && !FLYERS.has(g.look ?? '') ? 6.5 : g.kind === 'hazard' ? 8 : 0;
        if (need) { const k = plats.indexOf(p); p = [...plats.slice(k), ...plats.slice(0, k)].find((q) => q.w >= need) ?? p; }
        const lx = g.kind === 'hazard' || g.kind === 'enemy' ? 0 : (r() - 0.5) * (p.w - 1.4);
        const zBack = g.kind === 'prop' && side ? -3 + r() * 0.6 : side ? 0 : p.z + (g.kind === 'prop' ? -2 : 0);
        out.push([p.x + lx, p.y + (g.kind === 'pickup' && r() > 0.6 ? 1.6 : 0), zBack]);
      }
      return out;
    }
    const along = (pts: V3[], jitter: number, startT = 0) => {
      for (let i = 0; i < g.count; i++) {
        const t = startT + ((i + 0.5) / g.count) * (1 - startT);
        const k = Math.min(pts.length - 1, Math.floor(t * pts.length));
        let p = pts[k];
        if (kind === 'track') {
          // gates and pickups on the road; cones along its edges
          const q = pts[(k + 1) % pts.length];
          const yaw = Math.atan2(q[0] - p[0], q[2] - p[2]);
          const off = g.kind === 'prop' ? (i % 2 ? 1 : -1) * 6 : g.kind === 'pickup' || g.kind === 'powerup' ? (r() - 0.5) * 5 : 0;
          p = [p[0] + Math.cos(yaw) * off, 0, p[2] - Math.sin(yaw) * off];
          out.push(p);
          continue;
        }
        for (let a = 0; a < 20; a++) if (tryAt(p[0] + (r() - 0.5) * jitter * (1 + a * 0.3), p[2] + (r() - 0.5) * jitter * (1 + a * 0.3))) break;
      }
    };
    // around another group ("a dragon guards the gold"): each one close to one of that group's spots
    const anchor = g.near ? placed.get(g.near) : undefined;
    if (anchor?.length && kind !== 'track') {
      for (let i = 0; i < g.count; i++) {
        const c = anchor[i % anchor.length];
        for (let k = 0; k < 40; k++) {
          const a = r() * Math.PI * 2, d = 2.2 + rad + k * 0.35;
          if (tryAt(c[0] + Math.cos(a) * d, c[2] + Math.sin(a) * d)) break;
        }
      }
      return out;
    }
    switch (kind === 'track' && g.placement !== 'scattered' && g.placement !== 'edges' ? 'path' : g.placement) {
      case 'path':
        if (kind === 'track' && g.kind === 'goal') out.push(path[path.length - 2]);
        else along(path, kind === 'track' ? 1 : 4, kind === 'track' ? 0.06 : 0.1);
        return out;
      case 'ring': {
        const R0 = kind === 'arena' ? H * 0.3 : H * 0.5;
        for (let i = 0; i < g.count; i++) { const a = (i / g.count) * Math.PI * 2; for (let k = 0; k < 12; k++) if (tryAt(Math.cos(a) * (R0 + k * 0.6), Math.sin(a) * (R0 + k * 0.6))) break; }
        return out;
      }
      case 'line':
        for (let i = 0; i < g.count; i++) { const x = -H * 0.7 + ((i + 0.5) / g.count) * H * 1.4; for (let k = 0; k < 12; k++) if (tryAt(x, (r() - 0.5) * 4 * (1 + k))) break; }
        return out;
      case 'center':
        for (let i = 0; i < g.count; i++) for (let k = 0; k < 40; k++) if (tryAt((r() - 0.5) * (6 + k), (r() - 0.5) * (6 + k))) break;
        return out;
      case 'far':
        for (let i = 0; i < g.count; i++) for (let k = 0; k < 40; k++) if (tryAt(farPoint[0] + (r() - 0.5) * (4 + k * 1.5), farPoint[2] + (r() - 0.5) * (4 + k * 1.5))) break;
        return out;
      case 'edges': {
        const lim = kind === 'arena' ? H * 0.5 : kind === 'rooms' ? H : H - 4;
        for (let i = 0; i < g.count; i++) for (let k = 0; k < 120; k++) {
          relax = k < 60 ? 1 : 0.45;
          const a = r() * Math.PI * 2, d = lim * (0.78 + r() * 0.16);
          const x = kind === 'arena' ? Math.cos(a) * d : Math.max(-lim, Math.min(lim, Math.cos(a) * d * 1.4)), z = kind === 'arena' ? Math.sin(a) * d : Math.max(-lim, Math.min(lim, Math.sin(a) * d * 1.4));
          if (Math.hypot(x - spawn[0], z - spawn[2]) > Math.min(10, lim * 0.5) && tryAt(x, z)) break;
        }
        return out;
      }
      case 'cluster': {
        const centers = Array.from({ length: Math.max(1, Math.round(g.count / 5)) }, () => [(r() - 0.5) * H * 1.2, (r() - 0.5) * H * 1.2]);
        for (let i = 0; i < g.count; i++) { const c = centers[i % centers.length]; for (let k = 0; k < 30; k++) if (tryAt(c[0] + (r() - 0.5) * (5 + k), c[1] + (r() - 0.5) * (5 + k))) break; }
        return out;
      }
      default: {
        const lim = kind === 'arena' ? H * 0.5 : H - 3;
        const keepAway = Math.min(14, lim * 0.6);
        for (let i = 0; i < g.count; i++) for (let k = 0; k < 160; k++) {
          relax = k < 80 ? 1 : 0.45;
          const x = (r() * 2 - 1) * lim, z = (r() * 2 - 1) * lim;
          // enemies start a fair way from the player
          if (g.kind === 'enemy' && Math.hypot(x - spawn[0], z - spawn[2]) < keepAway) continue;
          if (tryAt(x, z)) break;
        }
        return out;
      }
    }
  };

  // big things first so small things fill the gaps
  const order: EntitySpec['kind'][] = ['goal', 'checkpoint', 'prop', 'hazard', 'npc', 'enemy', 'pickup', 'powerup'];
  const sorted = [...spec.entities].sort((a, b) => order.indexOf(a.kind) - order.indexOf(b.kind));
  // a group placed near another goes right after it
  const groups = sorted.filter((g) => !g.near || !sorted.some((t) => t.name === g.near));
  for (const g of sorted) if (!groups.includes(g)) groups.splice(groups.findIndex((t) => t.name === g.near) + 1, 0, g);
  const placed = new Map<string, V3[]>();
  const goalName = spec.entities.find((e) => e.kind === 'goal')?.name ?? 'the goal';
  for (const g of groups) {
    const pts = placeGroup(g);
    placed.set(g.name, pts);
    const size = g.size ?? 1;
    const groupId = add(g.name, { Transform: tf([0, 0, 0]) }, { tags: ['group'] });
    pts.forEach((p, i) => {
      const comps: Comp = { Transform: tf(p, g.kind === 'checkpoint' || g.kind === 'goal' ? faceAlong(p, path) : r() * 360, size), Look: { kind: g.look, color: g.color ?? '', glow: g.glow ?? true, seed: i + 1 } };
      const tags = [g.kind, 'group:' + g.name];
      const lk = comps.Look as any;
      const scripted = spec.scripts.filter((s) => s.target === g.name);
      for (const s of scripted) {
        if (s.use === 'spin') lk.spin = Number(s.params?.speed ?? 90);
        if (s.use === 'bob') lk.bob = Number(s.params?.height ?? 0.3);
        if (s.use === 'pulse') lk.pulse = Number(s.params?.speed ?? 1);
      }
      const mover = scripted.find((s) => s.use === 'mover');
      const move = mover ? { distance: Number(mover.params?.distance ?? 4), axis: String(mover.params?.axis ?? 'x'), period: Number(mover.params?.period ?? 3) } : null;
      switch (g.kind) {
        case 'prop': {
          const c = lookCollider(g.look);
          if (c && !(kind === 'platforms' && spec.player.controller === 'side-scroller')) comps.Collider = { shape: c.shape, size: (c.size ?? [1, 1, 1]).map((v) => v * size), radius: (c.radius ?? 0.5) * size, height: (c.height ?? 1) * size, offset: (c.offset ?? [0, 0, 0]).map((v) => v * size) };
          if (move) { comps.RigidBody = { type: 'kinematic' }; comps.Script = { name: 'Mover', props: { offset: [move.axis === 'x' ? move.distance : 0, move.axis === 'y' ? move.distance : 0, move.axis === 'z' ? move.distance : 0], period: move.period } }; tags.push('platform'); }
          break;
        }
        case 'pickup': case 'powerup':
          comps.Script = { name: 'Collectible', props: { value: g.value ?? 1, effect: g.kind === 'powerup' ? g.effect ?? 'health' : '', behaviour: g.behaviour === 'flee' || g.behaviour === 'wander' ? g.behaviour : 'idle', speed: g.speed ?? 'normal', radius: 0.9 + 0.3 * (size - 1), move } };
          if (g.behaviour === 'flee' || g.behaviour === 'wander') (comps.Script.props as any).radius = 1.2 * size;
          break;
        case 'enemy':
          comps.Script = { name: 'Enemy', props: { behaviour: g.behaviour ?? 'chase', speed: g.speed ?? 'normal', value: g.value ?? 10, radius: 0.55 * size, range: kind === 'platforms' ? Math.max(0.3, (platforms.find((pl) => Math.abs(pl.x - p[0]) < pl.w / 2)?.w ?? 4) / 2 - 2.6) : 6, axis: 'x', flying: FLYERS.has(g.look) } };
          // survive games: the hunters come for you (with the usual 13 m sight they wandered at the edges and the clip showed nothing happen for two minutes)
          if (spec.rules.goal === 'survive' && (g.behaviour ?? 'chase') === 'chase') Object.assign(comps.Script.props as object, { sight: 45, leash: 200 });
          break;
        case 'npc':
          comps.Script = { name: 'Npc', props: { name: g.name, lines: g.lines ?? ['Hello!'] } };
          break;
        case 'hazard':
          comps.Script = { name: 'Hazard', props: { radius: (g.look === 'lava' || g.look === 'acid' ? 1.5 : g.look === 'laser' ? 1.5 : 0.75) * size, height: g.look === 'lava' || g.look === 'acid' ? 0.5 : 1.1, move } };
          break;
        case 'goal':
          comps.Script = { name: 'Goal', props: { radius: (g.look === 'finish' ? 4.2 : 1.6) * size, locked: spec.rules.thenReach } };
          if (g.look === 'portal' || g.look === 'beacon') lk.pulse = lk.pulse || 0.7;
          if (g.look !== 'finish' && g.look !== 'den') { const c = lookCollider(g.look); if (c && g.look !== 'portal') comps.Collider = { shape: c.shape, size: (c.size ?? [1, 1, 1]).map((v) => v * size * 0.6), radius: (c.radius ?? 0.5) * size * 0.6, height: (c.height ?? 1) * size, offset: (c.offset ?? [0, 0, 0]).map((v) => v * size) }; }
          break;
        case 'checkpoint':
          comps.Script = { name: 'Checkpoint', props: { index: i, radius: (g.look === 'ring' ? 3.2 : 2) * size } };
          break;
      }
      add(pts.length > 1 ? `${g.name} ${i + 1}` : g.name, comps, { parent: groupId, tags });
    });
  }

  // ---------------- player ----------------
  const ctl = spec.player.controller;
  const sp = SPEEDS[spec.player.speed];
  const props: Record<string, unknown> =
    ctl === 'vehicle' ? { maxSpeed: spec.player.speed === 'fast' ? 22 : spec.player.speed === 'slow' ? 13 : 18 }
    : ctl === 'third-person' ? { walkSpeed: sp.walk, runSpeed: sp.run, jump: spec.player.jump ? 7.6 : 0, glow: PAL.accent }
    : { walkSpeed: sp.walk, runSpeed: sp.run, jump: spec.player.jump ? (ctl === 'side-scroller' ? 9.2 : 7.6) : 0 };
  const playerComps: Comp = { Transform: tf(spawn, spawnYaw), Script: { name: CONTROLLER_SCRIPT[ctl], props } };
  if (!(ctl === 'third-person' && spec.player.look === 'robot')) playerComps.Look = { kind: spec.player.look, color: spec.player.color ?? '', glow: true, seed: 1 };
  add(spec.player.name === 'Player' ? 'Player' : `Player (${spec.player.name})`, playerComps, { tags: ['player-start'] });

  // ---------------- rules, sound, weather ----------------
  const pickName = spec.entities.find((e) => e.kind === 'pickup')?.name.toLowerCase() ?? '';
  const enemyName = spec.entities.find((e) => e.kind === 'enemy')?.name.toLowerCase() ?? '';
  const cycle = spec.world.cycle === 'none' ? null : cycleEnds(spec, sunI);
  add('Game', {
    Transform: tf([0, 0, 0]),
    Script: {
      name: 'GameRules',
      props: {
        title: spec.ui.title, subtitle: spec.ui.subtitle, objective: objectiveText(spec), goal: spec.rules.goal, target: spec.rules.target, thenReach: spec.rules.thenReach,
        timeLimit: spec.rules.timeLimit, lives: spec.rules.lives, attack: spec.player.attack, hud: spec.ui.hud, winText: spec.ui.winText, loseText: spec.ui.loseText,
        music: spec.audio.music, sfx: spec.audio.sfx, accent: PAL.accent, controls: CONTROLS_HINT[ctl] + (spec.player.attack ? '   F zap' : ''), pickupName: pickName, enemyName, goalName: goalName.toLowerCase(),
        cycle, nav: kind === 'rooms' ? { n: spec.world.size === 'small' ? 3 : spec.world.size === 'medium' ? 4 : 5, R: 12 } : null, spawners: spec.scripts.filter((s) => s.use === 'spawner').map((s) => ({ group: s.target, every: Number(s.params?.every ?? 15), max: Number(s.params?.max ?? 6) })), intro: true, laps: spec.rules.laps ?? 1,
      },
    },
  }, { tags: ['game'] });
  if (spec.audio.ambience !== 'none') add('Ambience', { Transform: tf([0, 2, 0]), AudioSource: { synth: spec.audio.ambience, bus: 'ambience', volume: 0.22, spatial: false, loop: true, autoplay: true } });
  if (spec.world.weather !== 'clear' && spec.world.weather !== 'fog') add('Weather', { Transform: tf([0, 0, 0]), Script: { name: 'Weather', props: { kind: spec.world.weather, amount: 1 } } });

  // ---------------- render settings ----------------
  const fogNear = { clear: H * 1.2, mist: 14, fog: 6, rain: 30, snow: 34, dust: 18, embers: 40 }[spec.world.weather];
  const fogFar = { clear: H * 3.2 + 60, mist: 75, fog: 45, rain: 120, snow: 140, dust: 80, embers: 150 }[spec.world.weather];
  const zenith = mixHex(B.zenith, T.skyTint, spec.world.time === 'day' ? 0 : 0.25);
  const sky = { sun: T.sun, zenith: shadeHex(zenith, T.skyMul), horizon: shadeHex(mixHex(B.horizon, T.skyTint, spec.world.time === 'day' ? 0 : 0.45), Math.max(0.22, T.skyMul)), ground: shadeHex(B.ground, Math.max(0.3, T.skyMul)), sunColor: T.sunColor, sunIntensity: night ? 6 : 50, sunSize: night ? 0.05 : 0.03 };
  const fogColor = indoor ? B.fog : shadeHex(mixHex(B.fog, T.skyTint, spec.world.time === 'day' ? 0 : 0.35), Math.max(0.25, T.skyMul));
  // white worlds (snow, desert, mist) already sit near the top of the tone curve: full bloom washed them out
  const bright = !night && (spec.world.biome === 'snow' || spec.world.biome === 'desert' || ['snow', 'mist', 'fog', 'dust'].includes(spec.world.weather));
  const render = {
    toneMapping: 'agx', exposure: T.exposure * (indoor ? 1.1 : 1), environment: 'sky', envIntensity: indoor ? 0.55 : night ? 0.8 : 0.95, background: 'environment', sky,
    shadows: true, shadowMapSize: 2048, bloom: { enabled: true, strength: bright ? PAL.bloom * 0.45 : PAL.bloom, radius: 0.5, threshold: bright ? 1.0 : 0.92 }, ao: { enabled: false, radius: 0.5, intensity: 1 },
    grade: { contrast: PAL.contrast, saturation: PAL.saturation, temperature: PAL.temperature + (spec.world.time === 'dusk' || spec.world.time === 'dawn' ? 0.15 : 0), tint: PAL.tint, vignette: PAL.vignette, lift: PAL.lift },
    fog: { enabled: true, color: fogColor, near: fogNear, far: fogFar }, pixelRatio: 1, msaa: 4,
  };
  const scene: SceneData = { format: 'zron-scene', version: 1, name: spec.title, settings: { render }, entities: ents };
  return { scene, spec, repairs };
}

/** The directional light shines along its local -Z; aim it away from the sky's sun direction. */
function sunRotation([az, el]: [number, number]): V3 {
  const a = (az * Math.PI) / 180, e = (el * Math.PI) / 180;
  const d = new THREE.Vector3(-Math.cos(e) * Math.sin(a), -Math.sin(e), -Math.cos(e) * Math.cos(a));
  const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, -1), d);
  const eu = new THREE.Euler().setFromQuaternion(q, 'XYZ');
  return [eu.x, eu.y, eu.z].map((v) => Math.round(((v * 180) / Math.PI) * 100) / 100) as V3;
}

function faceAlong(p: V3, path: V3[]): number {
  if (path.length < 2) return 0;
  let best = 0, bd = Infinity;
  path.forEach((q, i) => { const d = Math.hypot(q[0] - p[0], q[2] - p[2]); if (d < bd) { bd = d; best = i; } });
  const a = path[best], b = path[(best + 1) % path.length];
  return (Math.atan2(b[0] - a[0], b[2] - a[2]) * 180) / Math.PI;
}

function cycleEnds(spec: GameSpec, sunI: number) {
  const from = TIMES[spec.world.time], to = TIMES[spec.world.cycle === 'to-night' ? 'night' : 'day'];
  const end = (t: TimeP, i: number) => ({ sun: i, sunColor: t.sunColor, sky: t.hemi, exposure: t.exposure, fog: shadeHex(mixHex(BIOMES[spec.world.biome].fog, t.skyTint, 0.4), Math.max(0.2, t.skyMul)) });
  const a = end(from, sunI), b = end(to, to.sunI * (spec.world.cycle === 'to-night' ? 0.8 : 1));
  // nightfall ends in moonlight you can still play in (0.7 exposure / 0.25 sky was near black in the fox recording)
  if (spec.world.cycle === 'to-night') { b.exposure = 1.1; b.sky = 0.7; }
  return { from: a, to: b };
}

/** A whole editor project (scene + spec) from a spec. */
export function buildProject(input: unknown) {
  const b = buildGame(input);
  return { format: 'zron-project' as const, version: 1 as const, name: b.spec.title, scene: b.scene, scripts: {}, spec: b.spec, repairs: b.repairs };
}
