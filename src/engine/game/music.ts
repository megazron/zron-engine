/**
 * Small generative music for built games: a chord progression per mood played as a soft pad, a bass line,
 * plucked arpeggios and (for some moods) light percussion, all synthesised with Web Audio. Call `update()`
 * every frame; it schedules a little ahead of time. Not a composer: it is pleasant background, no more.
 */
import type { AudioEngine } from '../audio/audio';

export type Mood = 'calm' | 'tense' | 'upbeat' | 'eerie' | 'heroic';

interface MoodDef { bpm: number; root: number; prog: number[][]; drums: boolean; arp: number[]; pad: number; bright: number }
// chords as semitone offsets from the root (MIDI note numbers)
const MOODS: Record<Mood, MoodDef> = {
  calm: { bpm: 76, root: 57, prog: [[0, 4, 7, 11], [-3, 0, 4, 7], [5, 9, 12, 16], [2, 5, 9, 12]], drums: false, arp: [0, 2, 1, 3], pad: 0.05, bright: 1600 },
  tense: { bpm: 96, root: 50, prog: [[0, 3, 7], [1, 5, 8], [0, 3, 7], [-2, 2, 5]], drums: true, arp: [0, 1, 2, 1], pad: 0.04, bright: 1100 },
  upbeat: { bpm: 118, root: 60, prog: [[0, 4, 7], [7, 11, 14], [9, 12, 16], [5, 9, 12]], drums: true, arp: [0, 1, 2, 1, 0, 2, 1, 2], pad: 0.035, bright: 2400 },
  eerie: { bpm: 64, root: 52, prog: [[0, 3, 6], [-1, 3, 6], [0, 3, 7], [1, 4, 8]], drums: false, arp: [2, 0, 1], pad: 0.05, bright: 900 },
  heroic: { bpm: 104, root: 55, prog: [[0, 4, 7], [-4, 0, 3], [-2, 2, 5], [5, 9, 12]], drums: true, arp: [0, 1, 2, 3, 2, 1], pad: 0.045, bright: 2000 },
};

const hz = (m: number) => 440 * Math.pow(2, (m - 69) / 12);

export class Music {
  private out: GainNode;
  private next = 0;
  private step = 0;
  private def: MoodDef;
  private stopped = false;

  constructor(private audio: AudioEngine, mood: Mood, volume = 0.5) {
    this.def = MOODS[mood] ?? MOODS.calm;
    this.out = audio.ctx.createGain();
    this.out.gain.value = volume;
    this.out.connect(audio.bus('music'));
  }

  /** Schedules the next notes. Cheap; call it every frame. */
  update() {
    if (this.stopped) return;
    const ctx = this.audio.ctx;
    if (ctx.state !== 'running') return;
    if (this.next < ctx.currentTime) this.next = ctx.currentTime + 0.05;
    const sixteenth = 60 / this.def.bpm / 4;
    while (this.next < ctx.currentTime + 0.25) {
      this.play(this.step, this.next, sixteenth);
      this.next += sixteenth;
      this.step++;
    }
  }

  private play(step: number, t: number, s16: number) {
    const d = this.def;
    const bar = Math.floor(step / 16), inBar = step % 16;
    const chord = d.prog[bar % d.prog.length];
    if (inBar === 0) {
      for (const n of chord) this.voice('sawtooth', hz(d.root + n), t, s16 * 16, d.pad, d.bright * 0.5, 0.6, 1.2);
      this.voice('triangle', hz(d.root - 12 + chord[0]), t, s16 * 7, 0.14, 600, 0.02, 0.3);
    }
    if (inBar === 8) this.voice('triangle', hz(d.root - 12 + (chord[2] ?? chord[0])), t, s16 * 7, 0.11, 600, 0.02, 0.3);
    if (inBar % 2 === 0) {
      const i = d.arp[(step / 2) % d.arp.length | 0] % chord.length;
      if ((step * 7919) % 5 !== 0 || inBar === 0) this.voice('triangle', hz(d.root + 12 + chord[i]), t, s16 * 1.8, 0.07, d.bright, 0.005, 0.25);
    }
    if (d.drums) {
      if (inBar % 8 === 0) this.kick(t);
      if (inBar % 8 === 4) this.hat(t, 0.08, 1800);
      if (inBar % 2 === 1) this.hat(t, 0.025, 7000);
    }
  }

  private voice(type: OscillatorType, f: number, t: number, dur: number, vol: number, cutoff: number, attack: number, release: number) {
    const ctx = this.audio.ctx;
    const o = ctx.createOscillator(), o2 = ctx.createOscillator(), g = ctx.createGain(), lp = ctx.createBiquadFilter();
    o.type = o2.type = type;
    o.frequency.value = f;
    o2.frequency.value = f * 1.004;
    lp.type = 'lowpass';
    lp.frequency.value = cutoff;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + attack + 0.005);
    g.gain.setValueAtTime(vol, t + Math.max(attack, dur - release));
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur + release);
    o.connect(lp); o2.connect(lp); lp.connect(g).connect(this.out);
    o.start(t); o2.start(t);
    o.stop(t + dur + release + 0.05); o2.stop(t + dur + release + 0.05);
  }

  private kick(t: number) {
    const ctx = this.audio.ctx;
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.frequency.setValueAtTime(120, t);
    o.frequency.exponentialRampToValueAtTime(40, t + 0.15);
    g.gain.setValueAtTime(0.35, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.2);
    o.connect(g).connect(this.out);
    o.start(t);
    o.stop(t + 0.25);
  }

  private hat(t: number, vol: number, f: number) {
    const ctx = this.audio.ctx;
    const n = ctx.createBufferSource(), hp = ctx.createBiquadFilter(), g = ctx.createGain();
    n.buffer = this.audio.noiseBuffer();
    hp.type = 'highpass';
    hp.frequency.value = f;
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.06);
    n.connect(hp).connect(g).connect(this.out);
    n.start(t, Math.random());
    n.stop(t + 0.08);
  }

  stop() {
    this.stopped = true;
    const ctx = this.audio.ctx;
    this.out.gain.setTargetAtTime(0, ctx.currentTime, 0.2);
    setTimeout(() => this.out.disconnect(), 1500);
  }
}
