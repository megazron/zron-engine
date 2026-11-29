import type { Curve, Gradient } from './curves';

/** Where new particles start, relative to the emitter. Angles in degrees, sizes in metres. */
export interface EmitShape {
  type: 'point' | 'sphere' | 'hemisphere' | 'cone' | 'box' | 'circle' | 'edge';
  radius?: number;
  /** Cone half-angle. */
  angle?: number;
  /** Box size (x, y, z) or edge length (x). */
  size?: [number, number, number];
  /** Emit from the surface only (sphere, hemisphere, circle, cone base). */
  surface?: boolean;
  /** Push particles outward from the shape centre instead of along +Y (sphere, circle, box). */
  radial?: boolean;
}

export interface Burst {
  /** Seconds into the cycle. */
  time: number;
  count: number;
  /** How many times it repeats (1 = once per cycle). */
  cycles?: number;
  interval?: number;
}

export interface SubEmitter {
  /** When it fires: as a particle is born, dies, or hits something. */
  on: 'birth' | 'death' | 'collision';
  /** A preset name or a full effect. */
  effect: string | EffectDef;
  /** Particles per trigger. */
  count: number;
  /** Fraction of the parent particle's velocity the children start with. */
  inherit?: number;
  /** Chance per trigger, 0..1. */
  chance?: number;
}

export interface EffectRender {
  blend: 'additive' | 'alpha';
  /** Built-in procedural sprite, or 'texture' to use `texture`. */
  look: 'soft' | 'spark' | 'smoke' | 'flame' | 'ring' | 'drop' | 'star' | 'texture';
  texture?: string;
  /** Texture sheet animation: grid of frames; 'life' plays once over the particle's life, 'fps' loops. */
  sheet?: { cols: number; rows: number; mode: 'life' | 'fps'; fps?: number; randomStart?: boolean };
  /** Soft particles: fade over this distance (m) where they meet scene geometry. 0 turns it off. */
  soft?: number;
  /** 'camera' faces the camera; 'velocity' stretches along motion; 'horizontal' lies flat (ripples, decals). */
  align?: 'camera' | 'velocity' | 'horizontal';
  /** Length added per m/s of speed when aligned to velocity. */
  stretch?: number;
  /** HDR multiplier on colour (bloom picks it up). */
  intensity?: number;
}

export interface Trail {
  enabled: boolean;
  /** Points kept per particle. */
  length: number;
  width: number;
  /** Only add a point after the particle moved this far. */
  minDistance?: number;
  /** Width along the trail, head (0) to tail (1). */
  widthOverTrail?: Curve;
  /** Alpha multiplier along the trail, head to tail. */
  fade?: number;
}

/** Everything about one effect, as plain JSON. Missing fields take the defaults from `defaultEffect`. */
export interface EffectDef {
  name?: string;
  /** Length of one cycle in seconds. */
  duration: number;
  loop: boolean;
  /** Start as if it had been running one full cycle (fires, smoke columns, rain). */
  prewarm: boolean;
  maxParticles: number;
  /** Particles move in world space (they stay behind when the emitter moves) or with the emitter. */
  space: 'world' | 'local';
  /** Particles per second. */
  rate: number;
  /** Extra particles per metre the emitter moves (trails behind a moving object). */
  rateOverDistance?: number;
  bursts: Burst[];
  shape: EmitShape;
  /** [min, max] ranges picked per particle. */
  life: [number, number];
  speed: [number, number];
  size: [number, number];
  rotation: [number, number];
  spin: [number, number];
  /** Start tint picked between two colours (multiplied with the gradient). */
  startColor?: [string, string];
  sizeOverLife?: Curve;
  speedOverLife?: Curve;
  color?: Gradient;
  /** Multiplier on 9.81 m/s² downward. Negative rises. */
  gravity: number;
  /** Velocity loss per second (0..). */
  drag: number;
  wind?: [number, number, number];
  noise?: { strength: number; frequency: number; scroll?: number };
  /** Pulls particles toward (positive) or pushes from (negative) the emitter. */
  attract?: number;
  /** Turns around the emitter's Y axis (vortex), radians per second at 1 m. */
  orbit?: number;
  collision?: {
    enabled: boolean;
    /** 'plane' bounces on a horizontal plane at planeY; 'world' raycasts the physics colliders. */
    mode: 'plane' | 'world';
    planeY?: number;
    bounce?: number;
    /** Fraction of tangential speed kept on a hit. */
    friction?: number;
    /** Fraction of remaining life lost per hit (1 kills on first hit). */
    lifeLoss?: number;
  };
  subEmitters?: SubEmitter[];
  trail?: Trail;
  render: EffectRender;
  seed?: number;
}

export const defaultEffect = (): EffectDef => ({
  duration: 2,
  loop: true,
  prewarm: false,
  maxParticles: 500,
  space: 'world',
  rate: 30,
  bursts: [],
  shape: { type: 'cone', radius: 0.2, angle: 20 },
  life: [1, 1.6],
  speed: [1.5, 2.5],
  size: [0.15, 0.3],
  rotation: [0, 360],
  spin: [-30, 30],
  sizeOverLife: { keys: [{ t: 0, v: 0.6 }, { t: 0.3, v: 1 }, { t: 1, v: 0.2 }] },
  color: { colors: [{ t: 0, c: '#3dfa9a' }, { t: 1, c: '#2bb8ff' }], alpha: [{ t: 0, v: 0 }, { t: 0.1, v: 1 }, { t: 1, v: 0 }] },
  gravity: 0,
  drag: 0.2,
  render: { blend: 'additive', look: 'soft', intensity: 1.5 },
});

/** Fills missing fields from the defaults (deep enough for every nested object above). */
export function resolveEffect(def: Partial<EffectDef> | undefined): EffectDef {
  const d = defaultEffect();
  const e = { ...d, ...(def ?? {}) } as EffectDef;
  e.shape = { ...d.shape, ...(def?.shape ?? {}) };
  e.render = { ...d.render, ...(def?.render ?? {}) };
  e.bursts = def?.bursts ?? [];
  if (def && 'sizeOverLife' in def) e.sizeOverLife = def.sizeOverLife;
  if (def && 'color' in def) e.color = def.color;
  e.maxParticles = Math.max(1, Math.min(20000, Math.floor(e.maxParticles)));
  for (const c of [e.sizeOverLife, e.speedOverLife]) if (c) c.keys.sort((a, b) => a.t - b.t);
  return e;
}
