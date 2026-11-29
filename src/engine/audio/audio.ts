import * as THREE from 'three';
import type { Entity, System, World } from '../ecs/world';
import { AudioSource, Transform } from '../components';
import type { AssetManager } from '../assets/assets';
import type { RenderSync } from '../render/sync';

export type BusName = 'master' | 'music' | 'sfx' | 'ambience' | 'ui';

/**
 * Web Audio mixer: master bus with a limiter, child buses (music, sfx, ambience, ui) with their own
 * gain and mute, spatial voices (HRTF panners) that follow entities, and a listener that follows the camera.
 * Browsers start audio suspended until a user gesture; `unlock()` is wired to the first input automatically.
 */
export class AudioEngine {
  readonly ctx: AudioContext;
  readonly buses = new Map<BusName, GainNode>();
  private muted = new Map<BusName, number>();
  /** A tap of the final mix (for recording or meters). */
  readonly output: MediaStreamAudioDestinationNode | null;

  constructor() {
    this.ctx = new AudioContext({ latencyHint: 'interactive' });
    const limiter = this.ctx.createDynamicsCompressor();
    limiter.threshold.value = -3;
    limiter.knee.value = 0;
    limiter.ratio.value = 20;
    limiter.attack.value = 0.002;
    limiter.release.value = 0.1;
    limiter.connect(this.ctx.destination);
    let out: MediaStreamAudioDestinationNode | null = null;
    try {
      out = this.ctx.createMediaStreamDestination();
      limiter.connect(out);
    } catch { /* not in every environment */ }
    this.output = out;
    const master = this.ctx.createGain();
    master.connect(limiter);
    this.buses.set('master', master);
    for (const b of ['music', 'sfx', 'ambience', 'ui'] as BusName[]) {
      const g = this.ctx.createGain();
      g.connect(master);
      this.buses.set(b, g);
    }
    const unlock = () => this.unlock();
    for (const ev of ['pointerdown', 'keydown', 'touchstart']) window.addEventListener(ev, unlock, { once: false, passive: true });
  }

  unlock() {
    if (this.ctx.state !== 'running') void this.ctx.resume();
  }

  bus(name: BusName) {
    return this.buses.get(name)!;
  }

  setVolume(name: BusName, v: number, fade = 0.05) {
    const g = this.bus(name).gain;
    g.setTargetAtTime(v, this.ctx.currentTime, fade);
    if (this.muted.has(name)) this.muted.set(name, v);
  }
  volume(name: BusName) {
    return this.muted.get(name) ?? this.bus(name).gain.value;
  }
  mute(name: BusName, on: boolean) {
    if (on && !this.muted.has(name)) {
      this.muted.set(name, this.bus(name).gain.value);
      this.bus(name).gain.setTargetAtTime(0, this.ctx.currentTime, 0.03);
    } else if (!on && this.muted.has(name)) {
      const v = this.muted.get(name)!;
      this.muted.delete(name);
      this.bus(name).gain.setTargetAtTime(v, this.ctx.currentTime, 0.03);
    }
  }

  /** Plays a decoded buffer once on a bus. Optional position makes it spatial. */
  playBuffer(buf: AudioBuffer, opts: { bus?: BusName; volume?: number; rate?: number; at?: THREE.Vector3; loop?: boolean } = {}) {
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    src.loop = !!opts.loop;
    src.playbackRate.value = opts.rate ?? 1;
    const g = this.ctx.createGain();
    g.gain.value = opts.volume ?? 1;
    src.connect(g);
    let tail: AudioNode = g;
    if (opts.at) {
      const p = this.panner(2);
      p.positionX.value = opts.at.x; p.positionY.value = opts.at.y; p.positionZ.value = opts.at.z;
      g.connect(p);
      tail = p;
    }
    tail.connect(this.bus(opts.bus ?? 'sfx'));
    src.start();
    return src;
  }

  panner(refDistance: number) {
    const p = this.ctx.createPanner();
    p.panningModel = 'HRTF';
    p.distanceModel = 'inverse';
    p.refDistance = refDistance;
    p.rolloffFactor = 1;
    return p;
  }

  /** Small synthesised sounds, so prototypes and samples need no audio files. */
  synth(kind: string, opts: { bus?: BusName; volume?: number; pitch?: number; at?: THREE.Vector3 } = {}) {
    const ctx = this.ctx, t = ctx.currentTime, v = opts.volume ?? 0.5, pitch = opts.pitch ?? 1;
    const g = ctx.createGain();
    let tail: AudioNode = g;
    if (opts.at) {
      const p = this.panner(2);
      p.positionX.value = opts.at.x; p.positionY.value = opts.at.y; p.positionZ.value = opts.at.z;
      g.connect(p);
      tail = p;
    }
    tail.connect(this.bus(opts.bus ?? 'sfx'));
    const osc = (type: OscillatorType, f0: number, f1: number, dur: number, vol = 1) => {
      const o = ctx.createOscillator();
      const og = ctx.createGain();
      o.type = type;
      o.frequency.setValueAtTime(f0 * pitch, t);
      o.frequency.exponentialRampToValueAtTime(Math.max(1, f1 * pitch), t + dur);
      og.gain.setValueAtTime(0.0001, t);
      og.gain.exponentialRampToValueAtTime(v * vol, t + 0.008);
      og.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      o.connect(og).connect(g);
      o.start(t);
      o.stop(t + dur + 0.05);
    };
    const noise = (dur: number, freq: number, vol = 1, q = 1) => {
      const n = ctx.createBufferSource();
      n.buffer = this.noiseBuffer();
      const f = ctx.createBiquadFilter();
      f.type = 'bandpass';
      f.frequency.value = freq * pitch;
      f.Q.value = q;
      const ng = ctx.createGain();
      ng.gain.setValueAtTime(v * vol, t);
      ng.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      n.connect(f).connect(ng).connect(g);
      n.start(t, Math.random());
      n.stop(t + dur + 0.05);
    };
    switch (kind) {
      case 'jump': osc('triangle', 260, 520, 0.18); break;
      case 'land': noise(0.12, 300, 1.2, 0.8); osc('sine', 120, 60, 0.12, 0.6); break;
      case 'step': noise(0.07, 900 + Math.random() * 500, 0.5, 1.5); break;
      case 'pickup': osc('sine', 880, 1320, 0.12); setTimeout(() => this.synth('chime', opts), 70); break;
      case 'chime': osc('sine', 1320, 1318, 0.6, 0.6); osc('sine', 1980, 1975, 0.5, 0.25); break;
      case 'thud': noise(0.2, 180, 1.5, 0.7); osc('sine', 90, 45, 0.2); break;
      case 'click': osc('square', 1800, 1200, 0.04, 0.3); break;
      case 'door': osc('sawtooth', 70, 50, 0.9, 0.35); noise(0.9, 400, 0.6, 0.6); break;
      case 'win': [523, 659, 784, 1046].forEach((f, i) => setTimeout(() => osc('triangle', f, f, 0.35), i * 110)); break;
      case 'error': osc('square', 220, 110, 0.25, 0.4); break;
      case 'hit': noise(0.18, 700, 1.2, 0.9); osc('square', 180, 70, 0.2, 0.5); break;
      case 'zap': osc('sawtooth', 1400, 300, 0.14, 0.35); break;
      case 'boom': noise(0.6, 140, 1.8, 1); osc('sine', 80, 30, 0.5, 0.8); break;
      case 'bounce': osc('sine', 300, 600, 0.1, 0.5); break;
      case 'lose': [392, 330, 262, 196].forEach((f, i) => setTimeout(() => osc('triangle', f, f * 0.98, 0.4), i * 150)); break;
      case 'select': osc('triangle', 660, 990, 0.08, 0.4); break;
      default: osc('sine', 440, 440, 0.2);
    }
  }

  private nb: AudioBuffer | null = null;
  noiseBuffer() {
    if (!this.nb) {
      const n = this.ctx.sampleRate * 2;
      this.nb = this.ctx.createBuffer(1, n, this.ctx.sampleRate);
      const d = this.nb.getChannelData(0);
      for (let i = 0; i < n; i++) d[i] = Math.random() * 2 - 1;
    }
    return this.nb;
  }

  /** A looping synthesised bed (hum, water, wind) as a node you can connect to a bus or panner. */
  loopSynth(kind: string): AudioNode {
    const ctx = this.ctx;
    const out = ctx.createGain();
    if (kind === 'hum') {
      for (const [f, v] of [[55, 0.25], [110, 0.12], [165, 0.05]]) {
        const o = ctx.createOscillator();
        o.frequency.value = f;
        const g = ctx.createGain();
        g.gain.value = v;
        o.connect(g).connect(out);
        o.start();
      }
    } else {
      const n = ctx.createBufferSource();
      n.buffer = this.noiseBuffer();
      n.loop = true;
      const f = ctx.createBiquadFilter();
      f.type = kind === 'water' ? 'bandpass' : 'lowpass';
      f.frequency.value = kind === 'water' ? 1400 : 500;
      f.Q.value = kind === 'water' ? 0.6 : 0.3;
      // slow wobble so it does not sound like static
      const lfo = ctx.createOscillator();
      lfo.frequency.value = kind === 'water' ? 0.7 : 0.15;
      const lg = ctx.createGain();
      lg.gain.value = kind === 'water' ? 500 : 250;
      lfo.connect(lg).connect(f.frequency);
      lfo.start();
      const g = ctx.createGain();
      g.gain.value = kind === 'water' ? 0.5 : 0.35;
      n.connect(f).connect(g).connect(out);
      n.start();
    }
    return out;
  }

  /** Moves the listener to a camera (position and facing). */
  follow(cam: THREE.Object3D) {
    const l = this.ctx.listener;
    const p = new THREE.Vector3(), f = new THREE.Vector3(), u = new THREE.Vector3();
    cam.getWorldPosition(p);
    cam.getWorldDirection(f);
    u.set(0, 1, 0).applyQuaternion(cam.getWorldQuaternion(new THREE.Quaternion()));
    if (l.positionX) {
      const t = this.ctx.currentTime;
      l.positionX.setTargetAtTime(p.x, t, 0.02); l.positionY.setTargetAtTime(p.y, t, 0.02); l.positionZ.setTargetAtTime(p.z, t, 0.02);
      l.forwardX.setTargetAtTime(f.x, t, 0.02); l.forwardY.setTargetAtTime(f.y, t, 0.02); l.forwardZ.setTargetAtTime(f.z, t, 0.02);
      l.upX.setTargetAtTime(u.x, t, 0.02); l.upY.setTargetAtTime(u.y, t, 0.02); l.upZ.setTargetAtTime(u.z, t, 0.02);
    } else {
      (l as any).setPosition(p.x, p.y, p.z);
      (l as any).setOrientation(f.x, f.y, f.z, u.x, u.y, u.z);
    }
  }

  dispose() {
    void this.ctx.close();
  }
}

interface Voice {
  gain: GainNode;
  panner?: PannerNode;
  src?: AudioScheduledSourceNode;
  key: string;
}

/** Plays AudioSource components (clips or synth beds), keeps spatial voices on their entity, and the listener on the camera. */
export class AudioSystem implements System {
  name = 'audio';
  phase = 'late' as const;
  order = 120;
  private voices = new Map<Entity, Voice>();
  private off: (() => void)[] = [];

  constructor(
    readonly engine: AudioEngine,
    private assets: AssetManager,
    private sync: RenderSync,
    private camera: () => THREE.Object3D,
  ) {
    assets.audioContext = engine.ctx;
  }

  init(world: World) {
    const stop = (e: Entity) => {
      const v = this.voices.get(e);
      if (!v) return;
      try { v.src?.stop(); } catch { /* already stopped */ }
      v.gain.disconnect();
      this.voices.delete(e);
    };
    this.off.push(
      world.on('entity:destroyed', stop),
      world.on('component:removed', ({ entity, type }: any) => type === AudioSource && stop(entity)),
      world.on('entity:enabled', ({ entity, enabled }: any) => { if (!enabled) for (const d of world.descendants(entity)) stop(d); }),
    );
  }

  run(world: World) {
    this.engine.follow(this.camera());
    const p = new THREE.Vector3();
    for (const e of world.query([Transform, AudioSource])) {
      const a = world.get(e, AudioSource)!;
      const key = `${a.clip}|${a.synth}|${a.bus}|${a.loop}|${a.spatial}|${a.refDistance}`;
      let v = this.voices.get(e);
      if (v && v.key !== key) {
        try { v.src?.stop(); } catch { /* */ }
        v.gain.disconnect();
        this.voices.delete(e);
        v = undefined;
      }
      if (!v && a.autoplay) v = this.start(e, a, key);
      if (!v) continue;
      v.gain.gain.value = a.volume;
      if (v.panner) {
        const o = this.sync.object(e);
        if (o) {
          o.getWorldPosition(p);
          v.panner.positionX.value = p.x; v.panner.positionY.value = p.y; v.panner.positionZ.value = p.z;
        }
      }
    }
  }

  private start(e: Entity, a: ReturnType<typeof AudioSource.create>, key: string): Voice {
    const ctx = this.engine.ctx;
    const gain = ctx.createGain();
    gain.gain.value = a.volume;
    const v: Voice = { gain, key };
    let tail: AudioNode = gain;
    if (a.spatial) {
      v.panner = this.engine.panner(a.refDistance);
      gain.connect(v.panner);
      tail = v.panner;
    }
    tail.connect(this.engine.bus(a.bus as BusName));
    if (a.synth !== 'none') {
      if (a.synth === 'chime') this.engine.synth('chime');
      else this.engine.loopSynth(a.synth).connect(gain);
    } else if (a.clip) {
      this.assets.load<AudioBuffer>(a.clip, 'audio').then((buf) => {
        if (this.voices.get(e) !== v) return;
        const s = ctx.createBufferSource();
        s.buffer = buf;
        s.loop = a.loop;
        s.connect(gain);
        s.start();
        v.src = s;
      });
    }
    this.voices.set(e, v);
    return v;
  }

  dispose() {
    for (const f of this.off) f();
    for (const v of this.voices.values()) {
      try { v.src?.stop(); } catch { /* */ }
      v.gain.disconnect();
    }
    this.voices.clear();
  }
}
