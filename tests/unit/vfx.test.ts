import { describe, it, expect } from 'vitest';
import {
  evalCurve, evalGradient, bakeCurve, sampleTable, noise3, ParticleSim, resolveEffect, EFFECT_PRESETS, effectPreset,
  emitterEffect, World, Transform, ParticleEmitter, ParticleSystem, spawnEffect, PRESET_NAMES,
} from '../../src/engine/index';

describe('curves and gradients', () => {
  it('curves interpolate, hold the ends, and ease', () => {
    const c = { keys: [{ t: 0, v: 0 }, { t: 0.5, v: 1, ease: 'smooth' as const }, { t: 1, v: 0 }] };
    expect(evalCurve(c, -1)).toBe(0);
    expect(evalCurve(c, 0.25)).toBeCloseTo(0.5);
    expect(evalCurve(c, 0.5)).toBe(1);
    expect(evalCurve(c, 0.75)).toBeCloseTo(0.5);
    expect(evalCurve(c, 0.6)).toBeGreaterThan(1 - 0.2); // smoothstep stays high near the start
    expect(evalCurve(undefined, 0.3, 7)).toBe(7);
    const step = { keys: [{ t: 0, v: 2, ease: 'step' as const }, { t: 1, v: 5 }] };
    expect(evalCurve(step, 0.99)).toBe(2);
  });
  it('baked tables match the curve', () => {
    const c = { keys: [{ t: 0, v: 1 }, { t: 1, v: 3 }] };
    const tab = bakeCurve(c, 32);
    for (const t of [0, 0.1, 0.5, 0.77, 1]) expect(sampleTable(tab, t)).toBeCloseTo(evalCurve(c, t), 4);
  });
  it('gradients blend colours and carry a separate alpha', () => {
    const g = { colors: [{ t: 0, c: '#000000' }, { t: 1, c: '#ffffff' }], alpha: [{ t: 0, v: 1 }, { t: 1, v: 0 }] };
    const o = evalGradient(g, 0.5);
    expect(o[0]).toBeCloseTo(0.5, 2);
    expect(o[3]).toBeCloseTo(0.5, 2);
  });
  it('noise is smooth and bounded', () => {
    let max = 0;
    for (let i = 0; i < 500; i++) {
      const a = noise3(i * 0.13, i * 0.07, i * 0.05);
      max = Math.max(max, Math.abs(a));
      expect(Math.abs(noise3(i * 0.13 + 1e-4, i * 0.07, i * 0.05) - a)).toBeLessThan(0.01);
    }
    expect(max).toBeLessThanOrEqual(1);
  });
});

describe('particle simulation', () => {
  it('rate emits the expected count and particles die at the end of life', () => {
    const s = new ParticleSim({ rate: 100, life: [0.5, 0.5], maxParticles: 1000, seed: 3 });
    for (let i = 0; i < 30; i++) s.step(1 / 60); // 0.5 s
    expect(s.count).toBeGreaterThanOrEqual(48);
    expect(s.count).toBeLessThanOrEqual(51);
    s.stop();
    for (let i = 0; i < 40; i++) s.step(1 / 60);
    expect(s.count).toBe(0);
  });
  it('bursts fire once per cycle and repeat with cycles', () => {
    const s = new ParticleSim({ rate: 0, duration: 1, loop: true, life: [5, 5], maxParticles: 999, bursts: [{ time: 0, count: 10 }, { time: 0.5, count: 5, cycles: 2, interval: 0.1 }] });
    for (let i = 0; i < 60; i++) s.step(1 / 60);
    expect(s.count).toBe(20);
    for (let i = 0; i < 60; i++) s.step(1 / 60);
    expect(s.count).toBe(40);
  });
  it('never exceeds maxParticles', () => {
    const s = new ParticleSim({ rate: 10000, life: [9, 9], maxParticles: 64 });
    for (let i = 0; i < 10; i++) s.step(0.1);
    expect(s.count).toBe(64);
  });
  it('gravity pulls down, drag slows, wind pushes', () => {
    const s = new ParticleSim({ rate: 0, life: [9, 9], speed: [0, 0], gravity: 1, drag: 0, shape: { type: 'point' }, wind: [2, 0, 0] });
    s.emit(1);
    for (let i = 0; i < 60; i++) s.step(1 / 60);
    expect(s.py[0]).toBeLessThan(-4.5);
    expect(s.py[0]).toBeGreaterThan(-5.2);
    expect(s.px[0]).toBeGreaterThan(0.9);
    const d = new ParticleSim({ rate: 0, life: [9, 9], speed: [10, 10], gravity: 0, drag: 2, shape: { type: 'point' } });
    d.emit(1);
    for (let i = 0; i < 60; i++) d.step(1 / 60);
    expect(Math.hypot(d.vx[0], d.vy[0], d.vz[0])).toBeLessThan(2);
  });
  it('plane collisions bounce and keep particles above the plane', () => {
    const s = new ParticleSim({ rate: 0, life: [9, 9], speed: [0, 0], gravity: 1, drag: 0, shape: { type: 'point' }, collision: { enabled: true, mode: 'plane', planeY: -1, bounce: 0.5 } });
    s.emit(1);
    let minY = 0, bounced = false;
    for (let i = 0; i < 240; i++) { s.step(1 / 60); minY = Math.min(minY, s.py[0]); if (s.vy[0] > 0.5) bounced = true; }
    expect(minY).toBeGreaterThan(-1.02);
    expect(bounced).toBe(true);
  });
  it('world collisions use the raycast hook and can kill on hit', () => {
    const s = new ParticleSim({ rate: 0, life: [9, 9], speed: [5, 5], shape: { type: 'point' }, gravity: 0, drag: 0, collision: { enabled: true, mode: 'world', lifeLoss: 1 } });
    s.raycast = (_ox, oy, _oz, _dx, dy, _dz, dist) => (dy > 0 && oy + dist > 1 ? { t: 1 - oy, nx: 0, ny: -1, nz: 0 } : null);
    s.collectEvents = true;
    s.emit(1);
    for (let i = 0; i < 30; i++) s.step(1 / 60);
    expect(s.count).toBe(0);
    expect(s.events.some((e) => e.kind === 'collision')).toBe(true);
  });
  it('size and colour follow their over-life curves', () => {
    const s = new ParticleSim({ rate: 0, life: [1, 1], size: [2, 2], sizeOverLife: { keys: [{ t: 0, v: 0 }, { t: 1, v: 1 }] }, color: { colors: [{ t: 0, c: '#ffffff' }], alpha: [{ t: 0, v: 1 }, { t: 1, v: 0 }] }, render: { blend: 'additive', look: 'soft', intensity: 1 } });
    s.emit(1);
    for (let i = 0; i < 30; i++) s.step(1 / 60);
    expect(s.outSize[0]).toBeCloseTo(1, 1);
    expect(s.outColor[3]).toBeCloseTo(0.5, 1);
  });
  it('texture sheet frames advance over life', () => {
    const s = new ParticleSim({ rate: 0, life: [1, 1], render: { blend: 'additive', look: 'flame', sheet: { cols: 4, rows: 4, mode: 'life' } } });
    s.emit(1);
    s.step(0.01);
    const f0 = s.outFrame[0];
    for (let i = 0; i < 50; i++) s.step(0.01);
    expect(s.outFrame[0]).toBeGreaterThan(f0);
    expect(s.outFrame[0]).toBeLessThan(16);
  });
  it('trails record a history per particle', () => {
    const s = new ParticleSim({ rate: 0, life: [9, 9], speed: [3, 3], shape: { type: 'point' }, trail: { enabled: true, length: 8, width: 0.1 } });
    s.emit(2);
    for (let i = 0; i < 20; i++) s.step(1 / 60);
    expect(s.trailN![0]).toBe(8);
    const a = s.trailPoint(0, 0, [0, 0, 0]), b = s.trailPoint(0, 7, [0, 0, 0]);
    expect(a[1]).toBeGreaterThan(b[1]); // newest point is higher (moving up)
  });
  it('prewarm starts a looping effect already full', () => {
    const s = new ParticleSim({ ...effectPreset('fire'), seed: 1 });
    expect(s.count).toBe(0);
    s.prewarm();
    expect(s.count).toBeGreaterThan(40);
  });
  it('same seed, same result', () => {
    const run = () => { const s = new ParticleSim({ ...effectPreset('magic'), seed: 42 }); for (let i = 0; i < 40; i++) s.step(1 / 60); return [s.count, s.px[3], s.py[5]]; };
    expect(run()).toEqual(run());
  });
  it('world-space particles start at the emitter pose', () => {
    const s = new ParticleSim({ rate: 0, shape: { type: 'point' }, speed: [0, 0] });
    s.matrix[12] = 5; s.matrix[13] = 2;
    s.emit(1);
    expect(s.px[0]).toBe(5);
    expect(s.py[0]).toBe(2);
  });
});

describe('presets and the ECS system', () => {
  it('every preset resolves and steps within its budget', () => {
    for (const name of Object.keys(EFFECT_PRESETS)) {
      const d = resolveEffect(effectPreset(name));
      const s = new ParticleSim({ ...d, seed: 7 });
      if (d.loop) s.prewarm();
      for (let i = 0; i < 120; i++) s.step(1 / 60);
      expect(s.count).toBeLessThanOrEqual(d.maxParticles);
    }
  });
  it('overrides merge on top of a preset', () => {
    const d = emitterEffect({ preset: 'fire', effect: { rate: 5, render: { intensity: 9 } } });
    expect(d.rate).toBe(5);
    expect(d.render.intensity).toBe(9);
    expect(d.render.look).toBe('flame');
  });
  it('the system runs emitters, sub-emitters, and removes finished one-shots', () => {
    const w = new World();
    const sys = new ParticleSystem();
    w.services.set('particles', sys);
    w.addSystem(sys);
    const e = w.create('Fire');
    w.add(e, Transform, { position: [1, 12, 0] });
    w.add(e, ParticleEmitter, { preset: 'rain' });
    for (let i = 0; i < 90; i++) w.runPhase('late', 1 / 60);
    expect(sys.sim(e)!.count).toBeGreaterThan(100);
    // rain splashes come from collision sub-emitters
    expect(sys.stats().emitters).toBe(2);
    expect(sys.stats().particles).toBeGreaterThan(sys.sim(e)!.count);
    const one = spawnEffect(w, { rate: 0, loop: false, duration: 0.2, bursts: [{ time: 0, count: 10 }], life: [0.3, 0.3] }, [0, 1, 0]);
    for (let i = 0; i < 60; i++) w.runPhase('late', 1 / 60);
    expect(w.exists(one)).toBe(false);
    expect(PRESET_NAMES).toContain('explosion');
  });
});
