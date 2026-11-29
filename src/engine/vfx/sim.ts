import { bakeCurve, bakeGradient, hexToRgb, effectRng, sampleTable, swirl } from './curves';
import { resolveEffect, type EffectDef } from './effect';

/** A hit from a world raycast: distance along the ray and the surface normal. */
export interface RayHit { t: number; nx: number; ny: number; nz: number }
export type Raycaster = (ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, dist: number) => RayHit | null;

/** Something that happened to a particle that a sub-emitter may react to (world space). */
export interface ParticleEvent {
  kind: 'birth' | 'death' | 'collision';
  x: number; y: number; z: number;
  vx: number; vy: number; vz: number;
}

const LUT = 64;
const srgbToLinear = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const G = 9.81;
const DEG = Math.PI / 180;

/**
 * The CPU side of one emitter: spawning, forces, collisions and ageing over flat typed arrays
 * (structure of arrays, dead particles swap-removed so the live ones stay packed at the front).
 * It knows nothing about three.js; `ParticleRenderer` uploads the packed arrays to instanced buffers.
 */
export class ParticleSim {
  readonly def: EffectDef;
  readonly max: number;
  count = 0;
  /** Seconds since play (all cycles). */
  time = 0;
  playing = true;
  /** True once a non-looping effect has finished emitting and every particle is gone. */
  done = false;
  // per particle
  readonly px: Float32Array; readonly py: Float32Array; readonly pz: Float32Array;
  readonly vx: Float32Array; readonly vy: Float32Array; readonly vz: Float32Array;
  readonly age: Float32Array; readonly life: Float32Array;
  readonly size: Float32Array; readonly rot: Float32Array; readonly spin: Float32Array;
  readonly tint: Float32Array; readonly rand: Float32Array;
  /** Output for rendering: current size, colour (rgba) and sheet frame per particle. */
  readonly outSize: Float32Array; readonly outColor: Float32Array; readonly outFrame: Float32Array;
  // trails: ring of points per particle
  readonly trailLen: number;
  readonly trail: Float32Array | null;
  readonly trailN: Uint16Array | null;
  readonly trailHead: Uint16Array | null;
  /** Events this step, read (and cleared) by whoever runs sub-emitters. */
  readonly events: ParticleEvent[] = [];
  /** Turn on to collect events (only when the effect has sub-emitters). */
  collectEvents: boolean;
  /** World raycast for 'world' collisions (the ECS system wires physics in). */
  raycast: Raycaster | null = null;
  /** Emitter pose: column-major 4x4 (three.js Matrix4.elements). Identity by default. */
  readonly matrix = new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
  private acc = 0;
  private distAcc = 0;
  private lastPos: [number, number, number] | null = null;
  private cycleBursts: number[] = [];
  private cycle = 0;
  private random: () => number;
  private lutSize: Float32Array; private lutSpeed: Float32Array | null; private lutColor: Float32Array;
  private tmp = [0, 0, 0];

  constructor(def: Partial<EffectDef>) {
    const d = (this.def = resolveEffect(def));
    const n = (this.max = d.maxParticles);
    const f = () => new Float32Array(n);
    this.px = f(); this.py = f(); this.pz = f();
    this.vx = f(); this.vy = f(); this.vz = f();
    this.age = f(); this.life = f(); this.size = f(); this.rot = f(); this.spin = f(); this.rand = f();
    this.tint = new Float32Array(n * 3);
    this.outSize = f(); this.outColor = new Float32Array(n * 4); this.outFrame = f();
    this.trailLen = d.trail?.enabled ? Math.max(2, Math.min(64, Math.floor(d.trail.length))) : 0;
    this.trail = this.trailLen ? new Float32Array(n * this.trailLen * 3) : null;
    this.trailN = this.trailLen ? new Uint16Array(n) : null;
    this.trailHead = this.trailLen ? new Uint16Array(n) : null;
    this.lutSize = bakeCurve(d.sizeOverLife, LUT, 1);
    this.lutSpeed = d.speedOverLife ? bakeCurve(d.speedOverLife, LUT, 1) : null;
    this.lutColor = bakeGradient(d.color, LUT);
    // gradients are authored in sRGB; shading is linear
    for (let i = 0; i < LUT; i++) for (let j = 0; j < 3; j++) this.lutColor[i * 4 + j] = srgbToLinear(this.lutColor[i * 4 + j]);
    this.random = effectRng(d.seed ?? ((Math.random() * 1e9) | 0));
    this.collectEvents = !!d.subEmitters?.length;
    this.cycleBursts = d.bursts.map(() => 0);
  }

  /** Runs one full cycle in quick steps (only for looping effects; call after the emitter pose is set) so the effect starts mid-flow (a fire that is already burning). */
  prewarm() {
    if (!this.def.loop) return;
    const steps = Math.ceil(Math.max(this.def.duration, this.def.life[1]) / (1 / 30));
    const ev = this.collectEvents;
    this.collectEvents = false;
    for (let i = 0; i < steps; i++) this.step(1 / 30);
    this.collectEvents = ev;
  }

  play() { this.playing = true; this.done = false; }
  /** Stops emitting; live particles finish their lives. */
  stop() { this.playing = false; }
  clear() { this.count = 0; this.acc = 0; }
  restart() { this.clear(); this.time = 0; this.cycle = 0; this.cycleBursts.fill(0); this.done = false; this.playing = true; }

  /** Emits `n` particles now (on top of rate and bursts). Optional world position and velocity override. */
  emit(n: number, at?: [number, number, number], vel?: [number, number, number], inherit = 0) {
    for (let i = 0; i < n && this.count < this.max; i++) this.spawn(at, vel, inherit);
  }

  private rr(r: [number, number]) {
    return r[0] + (r[1] - r[0]) * this.random();
  }

  private spawn(at?: [number, number, number], vel?: [number, number, number], inherit = 0) {
    const d = this.def, s = d.shape, i = this.count++;
    const R = this.random;
    let x = 0, y = 0, z = 0, dx = 0, dy = 1, dz = 0;
    const rad = s.radius ?? 0.5;
    switch (s.type) {
      case 'sphere':
      case 'hemisphere': {
        // uniform direction, then a radius (cube root for volume, 1 for surface)
        const u = R() * 2 - 1, th = R() * Math.PI * 2, q = Math.sqrt(1 - u * u);
        dx = q * Math.cos(th); dy = s.type === 'hemisphere' ? Math.abs(u) : u; dz = q * Math.sin(th);
        const r = s.surface ? rad : rad * Math.cbrt(R());
        x = dx * r; y = dy * r; z = dz * r;
        break;
      }
      case 'cone': {
        const a = (s.angle ?? 25) * DEG, th = R() * Math.PI * 2;
        const r = s.surface ? rad : rad * Math.sqrt(R());
        x = Math.cos(th) * r; z = Math.sin(th) * r;
        // direction leans outward in proportion to where on the base it starts
        const lean = Math.tan(a) * (rad > 0 ? r / rad : R());
        dx = Math.cos(th) * lean; dy = 1; dz = Math.sin(th) * lean;
        const l = Math.hypot(dx, dy, dz); dx /= l; dy /= l; dz /= l;
        break;
      }
      case 'box': {
        const sz = s.size ?? [1, 1, 1];
        x = (R() - 0.5) * sz[0]; y = (R() - 0.5) * sz[1]; z = (R() - 0.5) * sz[2];
        if (s.radial) { const l = Math.hypot(x, y, z) || 1; dx = x / l; dy = y / l; dz = z / l; }
        break;
      }
      case 'circle': {
        const th = R() * Math.PI * 2, r = s.surface ? rad : rad * Math.sqrt(R());
        x = Math.cos(th) * r; z = Math.sin(th) * r;
        if (s.radial) { dx = Math.cos(th); dy = 0; dz = Math.sin(th); }
        break;
      }
      case 'edge': {
        x = (R() - 0.5) * (s.size?.[0] ?? 1);
        break;
      }
      default: break;
    }
    const sp = this.rr(d.speed);
    let vx = dx * sp, vy = dy * sp, vz = dz * sp;
    if (d.space === 'world' && !at) {
      // emitter pose -> world
      const m = this.matrix;
      const wx = m[0] * x + m[4] * y + m[8] * z + m[12];
      const wy = m[1] * x + m[5] * y + m[9] * z + m[13];
      const wz = m[2] * x + m[6] * y + m[10] * z + m[14];
      const ux = m[0] * vx + m[4] * vy + m[8] * vz;
      const uy = m[1] * vx + m[5] * vy + m[9] * vz;
      const uz = m[2] * vx + m[6] * vy + m[10] * vz;
      // remove scale from the velocity so a scaled emitter does not shoot faster
      const sc = Math.hypot(m[4], m[5], m[6]) || 1;
      x = wx; y = wy; z = wz; vx = ux / sc; vy = uy / sc; vz = uz / sc;
    }
    if (at) { x += at[0]; y += at[1]; z += at[2]; }
    if (vel) { vx += vel[0] * inherit; vy += vel[1] * inherit; vz += vel[2] * inherit; }
    this.px[i] = x; this.py[i] = y; this.pz[i] = z;
    this.vx[i] = vx; this.vy[i] = vy; this.vz[i] = vz;
    this.age[i] = 0;
    this.life[i] = Math.max(0.01, this.rr(d.life));
    this.size[i] = this.rr(d.size);
    this.rot[i] = this.rr(d.rotation) * DEG;
    this.spin[i] = this.rr(d.spin) * DEG;
    this.rand[i] = R();
    if (d.startColor) {
      const a = hexToRgb(d.startColor[0]), b = hexToRgb(d.startColor[1]), t = R();
      for (let j = 0; j < 3; j++) this.tint[i * 3 + j] = srgbToLinear(a[j] + (b[j] - a[j]) * t);
    } else this.tint.fill(1, i * 3, i * 3 + 3);
    if (this.trailN) { this.trailN[i] = 0; this.trailHead![i] = 0; this.pushTrail(i); }
    if (this.collectEvents) this.event('birth', i);
  }

  private event(kind: ParticleEvent['kind'], i: number) {
    let x = this.px[i], y = this.py[i], z = this.pz[i], vx = this.vx[i], vy = this.vy[i], vz = this.vz[i];
    if (this.def.space === 'local') {
      const m = this.matrix;
      [x, y, z] = [m[0] * x + m[4] * y + m[8] * z + m[12], m[1] * x + m[5] * y + m[9] * z + m[13], m[2] * x + m[6] * y + m[10] * z + m[14]];
      [vx, vy, vz] = [m[0] * vx + m[4] * vy + m[8] * vz, m[1] * vx + m[5] * vy + m[9] * vz, m[2] * vx + m[6] * vy + m[10] * vz];
    }
    this.events.push({ kind, x, y, z, vx, vy, vz });
  }

  private pushTrail(i: number) {
    const L = this.trailLen, tr = this.trail!, n = this.trailN!, h = this.trailHead!;
    const min = this.def.trail?.minDistance ?? 0;
    if (n[i] > 0 && min > 0) {
      const o = (i * L + h[i]) * 3;
      if (Math.hypot(tr[o] - this.px[i], tr[o + 1] - this.py[i], tr[o + 2] - this.pz[i]) < min) {
        // keep the head glued to the particle without adding a point
        tr[o] = this.px[i]; tr[o + 1] = this.py[i]; tr[o + 2] = this.pz[i];
        return;
      }
    }
    h[i] = n[i] === 0 ? 0 : (h[i] + 1) % L;
    const o = (i * L + h[i]) * 3;
    tr[o] = this.px[i]; tr[o + 1] = this.py[i]; tr[o + 2] = this.pz[i];
    if (n[i] < L) n[i]++;
  }

  /** Trail point k of particle i (0 = newest) into out. */
  trailPoint(i: number, k: number, out: number[]) {
    const L = this.trailLen, h = this.trailHead![i];
    const o = (i * L + ((h - k + L * 4) % L)) * 3;
    out[0] = this.trail![o]; out[1] = this.trail![o + 1]; out[2] = this.trail![o + 2];
    return out;
  }

  private kill(i: number) {
    const last = --this.count;
    if (i === last) return;
    const arrs = [this.px, this.py, this.pz, this.vx, this.vy, this.vz, this.age, this.life, this.size, this.rot, this.spin, this.rand];
    for (const a of arrs) a[i] = a[last];
    for (let j = 0; j < 3; j++) this.tint[i * 3 + j] = this.tint[last * 3 + j];
    if (this.trail) {
      const L = this.trailLen * 3;
      this.trail.copyWithin(i * L, last * L, last * L + L);
      this.trailN![i] = this.trailN![last];
      this.trailHead![i] = this.trailHead![last];
    }
  }

  /** Emitter position in world space (from the matrix). */
  private emitterPos(): [number, number, number] {
    return [this.matrix[12], this.matrix[13], this.matrix[14]];
  }

  /** Advances the effect by dt seconds. */
  step(dt: number) {
    if (dt <= 0) return;
    const d = this.def;
    // ---- emission ----
    if (this.playing) {
      const tCycle = this.time - this.cycle * d.duration;
      let n = 0;
      this.acc += d.rate * dt;
      n += Math.floor(this.acc);
      this.acc -= Math.floor(this.acc);
      if (d.rateOverDistance) {
        const p = this.emitterPos();
        if (this.lastPos) this.distAcc += Math.hypot(p[0] - this.lastPos[0], p[1] - this.lastPos[1], p[2] - this.lastPos[2]) * d.rateOverDistance;
        this.lastPos = p;
        n += Math.floor(this.distAcc);
        this.distAcc -= Math.floor(this.distAcc);
      }
      d.bursts.forEach((b, k) => {
        const cycles = b.cycles ?? 1, iv = b.interval ?? 0.1;
        while (this.cycleBursts[k] < cycles && tCycle + dt >= b.time + this.cycleBursts[k] * iv) {
          n += b.count;
          this.cycleBursts[k]++;
        }
      });
      for (let i = 0; i < n && this.count < this.max; i++) this.spawn();
      this.time += dt;
      if (this.time - this.cycle * d.duration >= d.duration) {
        if (d.loop) { this.cycle++; this.cycleBursts.fill(0); }
        else this.playing = false;
      }
    } else if (this.count === 0 && !d.loop) this.done = true;

    // ---- forces and motion ----
    const gy = -G * d.gravity * dt;
    const drag = Math.max(0, 1 - d.drag * dt);
    const wind = d.wind, nz = d.noise, col = d.collision?.enabled ? d.collision : null;
    const ex = d.space === 'world' ? this.matrix[12] : 0, ey = d.space === 'world' ? this.matrix[13] : 0, ez = d.space === 'world' ? this.matrix[14] : 0;
    const tmp = this.tmp;
    const speedLut = this.lutSpeed;
    for (let i = 0; i < this.count; i++) {
      this.age[i] += dt;
      if (this.age[i] >= this.life[i]) {
        if (this.collectEvents) this.event('death', i);
        this.kill(i);
        i--;
        continue;
      }
      let vx = this.vx[i], vy = this.vy[i] + gy, vz = this.vz[i];
      if (wind) { vx += wind[0] * dt; vy += wind[1] * dt; vz += wind[2] * dt; }
      if (nz && nz.strength) {
        const f = nz.frequency || 1, sc = (nz.scroll ?? 0) * this.time;
        swirl(this.px[i] * f + sc, this.py[i] * f, this.pz[i] * f - sc, tmp);
        vx += tmp[0] * nz.strength * dt; vy += tmp[1] * nz.strength * dt; vz += tmp[2] * nz.strength * dt;
      }
      if (d.attract || d.orbit) {
        const rx = this.px[i] - ex, ry = this.py[i] - ey, rz = this.pz[i] - ez;
        const l = Math.hypot(rx, ry, rz) || 1;
        if (d.attract) { vx -= (rx / l) * d.attract * dt; vy -= (ry / l) * d.attract * dt; vz -= (rz / l) * d.attract * dt; }
        if (d.orbit) { vx += -rz * d.orbit * dt; vz += rx * d.orbit * dt; }
      }
      vx *= drag; vy *= drag; vz *= drag;
      this.vx[i] = vx; this.vy[i] = vy; this.vz[i] = vz;
      // speed over life scales the step, not the stored velocity (so it is a multiplier, not a decay)
      const sm = speedLut ? sampleTable(speedLut, this.age[i] / this.life[i]) : 1;
      let mx = vx * dt * sm, my = vy * dt * sm, mz = vz * dt * sm;
      if (col) {
        let hit: RayHit | null = null;
        if (col.mode === 'plane') {
          const py = col.planeY ?? 0;
          if (this.py[i] >= py && this.py[i] + my < py && my < 0) hit = { t: (this.py[i] - py) / -my, nx: 0, ny: 1, nz: 0 };
        } else if (this.raycast) {
          const len = Math.hypot(mx, my, mz);
          if (len > 1e-5) {
            const h = this.raycast(this.px[i], this.py[i], this.pz[i], mx / len, my / len, mz / len, len);
            if (h) hit = { t: h.t / len, nx: h.nx, ny: h.ny, nz: h.nz };
          }
        }
        if (hit) {
          // move to the contact, reflect the normal part, keep some of the tangent part
          const t = Math.max(0, hit.t - 0.01);
          this.px[i] += mx * t; this.py[i] += my * t; this.pz[i] += mz * t;
          const vn = vx * hit.nx + vy * hit.ny + vz * hit.nz;
          const b = col.bounce ?? 0.4, fr = col.friction ?? 0.8;
          const tx = vx - vn * hit.nx, ty = vy - vn * hit.ny, tz = vz - vn * hit.nz;
          this.vx[i] = tx * fr - vn * hit.nx * b; this.vy[i] = ty * fr - vn * hit.ny * b; this.vz[i] = tz * fr - vn * hit.nz * b;
          mx = my = mz = 0;
          if (this.collectEvents) this.event('collision', i);
          const loss = col.lifeLoss ?? 0;
          if (loss >= 1) { if (this.collectEvents) this.event('death', i); this.kill(i); i--; continue; }
          if (loss > 0) this.age[i] += (this.life[i] - this.age[i]) * loss;
        }
      }
      this.px[i] += mx; this.py[i] += my; this.pz[i] += mz;
      this.rot[i] += this.spin[i] * dt;
      if (this.trail) this.pushTrail(i);
    }
    this.shade();
  }

  /** Writes size, colour and frame per live particle from the over-life tables. */
  private shade() {
    const d = this.def, sheet = d.render.sheet;
    const frames = sheet ? sheet.cols * sheet.rows : 1;
    const inten = d.render.intensity ?? 1;
    const lutC = this.lutColor;
    for (let i = 0; i < this.count; i++) {
      const t = this.age[i] / this.life[i];
      this.outSize[i] = this.size[i] * sampleTable(this.lutSize, t);
      // colour from the baked gradient (nearest of 64 is plenty), times the start tint
      const k = Math.min(LUT - 1, Math.round(t * (LUT - 1))) * 4;
      const o = i * 4;
      this.outColor[o] = lutC[k] * this.tint[i * 3] * inten;
      this.outColor[o + 1] = lutC[k + 1] * this.tint[i * 3 + 1] * inten;
      this.outColor[o + 2] = lutC[k + 2] * this.tint[i * 3 + 2] * inten;
      this.outColor[o + 3] = lutC[k + 3];
      if (sheet && frames > 1) {
        const start = sheet.randomStart ? Math.floor(this.rand[i] * frames) : 0;
        const f = sheet.mode === 'fps' ? Math.floor(this.age[i] * (sheet.fps ?? 12)) : Math.floor(t * frames);
        this.outFrame[i] = (start + f) % frames;
      } else this.outFrame[i] = 0;
    }
  }

  /** Total particles alive (for budgets and the editor's readout). */
  get alive() {
    return this.count;
  }
}
