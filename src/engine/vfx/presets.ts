import type { EffectDef } from './effect';

type P = Partial<EffectDef>;

/**
 * Built-in effects. Each is a plain EffectDef, so the editor can start from one and change anything.
 * Budgets: every preset stays under 600 live particles at its default rate.
 */
export const EFFECT_PRESETS: Record<string, P> = {
  fire: {
    name: 'Fire', duration: 1, loop: true, prewarm: true, maxParticles: 220, rate: 90,
    shape: { type: 'cone', radius: 0.35, angle: 8 },
    life: [0.6, 1.1], speed: [1.2, 2.2], size: [0.45, 0.8], rotation: [0, 360], spin: [-60, 60],
    sizeOverLife: { keys: [{ t: 0, v: 0.5, ease: 'smooth' }, { t: 0.35, v: 1 }, { t: 1, v: 0.25 }] },
    color: {
      colors: [{ t: 0, c: '#fff2c0' }, { t: 0.25, c: '#ffb13d' }, { t: 0.6, c: '#ff4a1c' }, { t: 1, c: '#5a1208' }],
      alpha: [{ t: 0, v: 0 }, { t: 0.12, v: 1 }, { t: 0.7, v: 0.7 }, { t: 1, v: 0 }],
    },
    gravity: -0.12, drag: 0.6, noise: { strength: 1.4, frequency: 1.6, scroll: 1.2 },
    render: { blend: 'additive', look: 'flame', sheet: { cols: 4, rows: 4, mode: 'life', randomStart: true }, soft: 0.4, intensity: 2.2 },
    subEmitters: [{ on: 'death', effect: 'embers', count: 1, chance: 0.08, inherit: 0.5 }],
  },
  embers: {
    name: 'Embers', duration: 1, loop: false, maxParticles: 120, rate: 0,
    shape: { type: 'point' }, life: [0.8, 1.6], speed: [0.2, 0.8], size: [0.03, 0.06], rotation: [0, 0], spin: [0, 0],
    sizeOverLife: { keys: [{ t: 0, v: 1 }, { t: 1, v: 0.3 }] },
    color: { colors: [{ t: 0, c: '#ffd27a' }, { t: 1, c: '#ff5a1c' }], alpha: [{ t: 0, v: 1 }, { t: 1, v: 0 }] },
    gravity: -0.15, drag: 0.4, noise: { strength: 2.5, frequency: 2 },
    render: { blend: 'additive', look: 'soft', intensity: 3 },
  },
  smoke: {
    name: 'Smoke', duration: 2, loop: true, prewarm: true, maxParticles: 160, rate: 22,
    shape: { type: 'cone', radius: 0.4, angle: 12 },
    life: [3, 4.5], speed: [0.6, 1.1], size: [0.8, 1.3], rotation: [0, 360], spin: [-20, 20],
    sizeOverLife: { keys: [{ t: 0, v: 0.4, ease: 'smooth' }, { t: 1, v: 2.4 }] },
    color: {
      colors: [{ t: 0, c: '#8a8f96' }, { t: 1, c: '#3a3d42' }],
      alpha: [{ t: 0, v: 0 }, { t: 0.15, v: 0.45 }, { t: 1, v: 0 }],
    },
    gravity: -0.03, drag: 0.35, wind: [0.35, 0, 0], noise: { strength: 0.5, frequency: 0.6, scroll: 0.3 },
    render: { blend: 'alpha', look: 'smoke', sheet: { cols: 2, rows: 2, mode: 'life', randomStart: true }, soft: 0.8, intensity: 1 },
  },
  sparks: {
    name: 'Sparks', duration: 1.2, loop: true, maxParticles: 400, rate: 0,
    bursts: [{ time: 0, count: 60 }, { time: 0.6, count: 25 }],
    shape: { type: 'hemisphere', radius: 0.05 },
    // 2.5 to 5 cm sparks vanished below a pixel at 9 m in the recording of the sample
    life: [0.5, 1.1], speed: [3, 7], size: [0.05, 0.09], rotation: [0, 0], spin: [0, 0],
    sizeOverLife: { keys: [{ t: 0, v: 1 }, { t: 1, v: 0.4 }] },
    color: { colors: [{ t: 0, c: '#ffffff' }, { t: 0.3, c: '#ffd36a' }, { t: 1, c: '#ff6b3d' }], alpha: [{ t: 0, v: 1 }, { t: 0.8, v: 1 }, { t: 1, v: 0 }] },
    gravity: 1, drag: 0.5,
    collision: { enabled: true, mode: 'world', planeY: 0, bounce: 0.35, friction: 0.6, lifeLoss: 0.3 },
    render: { blend: 'additive', look: 'spark', align: 'velocity', stretch: 0.045, intensity: 4 },
  },
  rain: {
    name: 'Rain', duration: 1, loop: true, prewarm: true, maxParticles: 3000, rate: 1500, space: 'world',
    shape: { type: 'box', size: [30, 0.1, 30] },
    // thin enough to read as rain, wide enough to still cover a pixel at 10 m
    life: [1.2, 1.4], speed: [0, 0], size: [0.03, 0.04], rotation: [0, 0], spin: [0, 0],
    sizeOverLife: { keys: [{ t: 0, v: 1 }, { t: 1, v: 1 }] },
    color: { colors: [{ t: 0, c: '#a9c6e8' }], alpha: [{ t: 0, v: 0 }, { t: 0.1, v: 0.55 }, { t: 1, v: 0.55 }] },
    gravity: 1.6, drag: 0, wind: [-1.5, 0, 0.4],
    collision: { enabled: true, mode: 'plane', planeY: 0, bounce: 0, lifeLoss: 1 },
    subEmitters: [{ on: 'collision', effect: 'splash', count: 1, chance: 0.25 }],
    render: { blend: 'additive', look: 'drop', align: 'velocity', stretch: 0.03, intensity: 1.1 },
  },
  splash: {
    name: 'Splash', duration: 1, loop: false, maxParticles: 700, rate: 0, space: 'world',
    shape: { type: 'point' }, life: [0.25, 0.4], speed: [0, 0], size: [0.12, 0.22], rotation: [0, 0], spin: [0, 0],
    sizeOverLife: { keys: [{ t: 0, v: 0.2 }, { t: 1, v: 1 }] },
    color: { colors: [{ t: 0, c: '#c8dcf2' }], alpha: [{ t: 0, v: 0.6 }, { t: 1, v: 0 }] },
    gravity: 0, drag: 0,
    render: { blend: 'additive', look: 'ring', align: 'horizontal', intensity: 1 },
  },
  magic: {
    name: 'Magic', duration: 2, loop: true, prewarm: true, maxParticles: 300, rate: 70,
    shape: { type: 'circle', radius: 0.9, surface: true },
    life: [1.2, 2], speed: [0.1, 0.4], size: [0.06, 0.14], rotation: [0, 360], spin: [-90, 90],
    sizeOverLife: { keys: [{ t: 0, v: 0, ease: 'smooth' }, { t: 0.2, v: 1 }, { t: 1, v: 0 }] },
    startColor: ['#3dfa9a', '#2bb8ff'],
    color: { colors: [{ t: 0, c: '#ffffff' }, { t: 1, c: '#bfe9ff' }], alpha: [{ t: 0, v: 1 }, { t: 1, v: 0 }] },
    gravity: -0.12, drag: 0.3, orbit: 1.6, attract: 0.25, noise: { strength: 0.6, frequency: 1.2 },
    trail: { enabled: true, length: 14, width: 0.05, minDistance: 0.04, fade: 1 },
    render: { blend: 'additive', look: 'star', intensity: 3 },
  },
  explosion: {
    name: 'Explosion', duration: 2.5, loop: true, maxParticles: 500, rate: 0,
    bursts: [{ time: 0, count: 40 }],
    shape: { type: 'sphere', radius: 0.4, radial: true },
    life: [0.6, 1.2], speed: [2.5, 6], size: [0.9, 1.6], rotation: [0, 360], spin: [-90, 90],
    sizeOverLife: { keys: [{ t: 0, v: 0.3, ease: 'smooth' }, { t: 0.25, v: 1 }, { t: 1, v: 1.4 }] },
    speedOverLife: { keys: [{ t: 0, v: 1 }, { t: 0.3, v: 0.25 }, { t: 1, v: 0.05 }] },
    color: {
      colors: [{ t: 0, c: '#ffe7a8' }, { t: 0.15, c: '#ffc85a' }, { t: 0.4, c: '#ff5a1c' }, { t: 0.7, c: '#3b2a24' }, { t: 1, c: '#1a1614' }],
      alpha: [{ t: 0, v: 0.8 }, { t: 0.6, v: 0.7 }, { t: 1, v: 0 }],
    },
    gravity: -0.05, drag: 1.5, noise: { strength: 1, frequency: 0.8 },
    subEmitters: [{ on: 'birth', effect: 'sparks-burst', count: 3, inherit: 1.2 }],
    render: { blend: 'additive', look: 'flame', sheet: { cols: 4, rows: 4, mode: 'life', randomStart: true }, soft: 0.6, intensity: 1.5 },
  },
  'sparks-burst': {
    name: 'Explosion sparks', duration: 1, loop: false, maxParticles: 300, rate: 0,
    shape: { type: 'point' }, life: [0.6, 1.3], speed: [1, 3], size: [0.03, 0.06], rotation: [0, 0], spin: [0, 0],
    color: { colors: [{ t: 0, c: '#fff0c0' }, { t: 1, c: '#ff6b3d' }], alpha: [{ t: 0, v: 1 }, { t: 1, v: 0 }] },
    gravity: 1, drag: 0.4,
    collision: { enabled: true, mode: 'world', planeY: 0, bounce: 0.3, friction: 0.5 },
    render: { blend: 'additive', look: 'spark', align: 'velocity', stretch: 0.04, intensity: 4 },
  },
};

/** Names shown in the editor's preset list (sub-effects that only make sense as children are left out). */
export const PRESET_NAMES = ['fire', 'smoke', 'sparks', 'rain', 'magic', 'explosion', 'embers'];

/** A deep copy of a preset (safe to edit). Unknown names give the default effect. */
export function effectPreset(name: string): Partial<EffectDef> {
  const p = EFFECT_PRESETS[name];
  return p ? JSON.parse(JSON.stringify(p)) : {};
}
