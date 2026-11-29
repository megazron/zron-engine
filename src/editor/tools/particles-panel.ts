import { h, toast } from '../panels';
import type { Editor } from '../editor';
import * as Z from '../../engine/index';
import type { EffectDef } from '../../engine/index';
import { FloatWindow, num, check, select, text, color, btn, row, section, range, vec3, refreshAll } from './ui';
import { curveEditor, gradientEditor } from './curve-editor';

const SHAPES = ['point', 'sphere', 'hemisphere', 'cone', 'box', 'circle', 'edge'] as const;
const LOOKS = ['soft', 'spark', 'smoke', 'flame', 'ring', 'drop', 'star', 'texture'] as const;

/**
 * Particles window: presets, live playback controls, and every part of the effect (emission, shape,
 * per-particle ranges, over-life curves and gradient, forces, collision, sub-emitters, trails, render).
 * Edits go to the emitter's `effect` as a full definition and show immediately, also while not playing.
 */
export class ParticlesPanel {
  readonly win: FloatWindow;
  private stat = h('span', { class: 'zt-stat' });
  private mine = false;
  private timer = 0;

  constructor(private ed: Editor) {
    this.win = new FloatWindow('particles', 'Particles', { x: innerWidth - 700, y: 64, w: 380, h: Math.min(760, innerHeight - 90) });
    for (const ev of ['select', 'history', 'play', 'project']) ed.on(ev, () => this.render());
    ed.on('scene', () => { if (!this.mine) this.render(); });
    this.win.actions.append(this.stat);
    this.win.onClose = () => clearInterval(this.timer);
  }

  toggle(on?: boolean) {
    const o = this.win.toggle(on);
    clearInterval(this.timer);
    if (o) {
      this.render();
      this.timer = window.setInterval(() => this.tick(), 250);
    }
    return o;
  }

  private get entity(): Z.Entity | 0 {
    const e = this.ed.selection;
    return e && this.ed.world.has(e, Z.ParticleEmitter) ? e : 0;
  }

  private tick() {
    const s = this.ed.app.particles.stats();
    const sim = this.entity ? this.ed.app.particles.sim(this.entity) : undefined;
    this.stat.innerHTML = sim ? `<b>${sim.count}</b>/${sim.max} · all <b>${s.particles}</b>` : `all <b>${s.particles}</b> in ${s.emitters}`;
  }

  // ---- editing: one undo step per finished edit ----
  private def(): EffectDef {
    const c = this.ed.world.get(this.entity as Z.Entity, Z.ParticleEmitter)!;
    return Z.emitterEffect(c);
  }
  private edit(fn: (d: EffectDef) => void) {
    const e = this.entity;
    if (!e) return;
    if (!this.ed.playing) this.ed.beginChange();
    const c = this.ed.world.get(e, Z.ParticleEmitter)!;
    const d = JSON.parse(JSON.stringify(this.def())) as EffectDef;
    fn(d);
    // a customised effect stands on its own (removed options stay removed instead of falling back to the preset)
    c.preset = 'custom';
    c.effect = d;
  }
  private commit = () => {
    if (!this.ed.playing) this.ed.endChange();
    this.mine = true;
    this.ed.emit('scene');
    this.mine = false;
  };
  private hooks = { onCommit: this.commit };

  /** Field helpers bound to the current effect. */
  private n(get: (d: EffectDef) => number, set: (d: EffectDef, v: number) => void, o: { min?: number; max?: number; step?: number; int?: boolean } = {}) {
    return num(() => get(this.def()), (v) => this.edit((d) => set(d, v)), { ...o, ...this.hooks });
  }

  render() {
    const b = this.win.body;
    if (!this.win.open) return;
    b.textContent = '';
    const e = this.entity;
    if (!e) {
      b.append(h('div', { class: 'zt-empty' }, 'Select an entity with a ParticleEmitter, or make one here.', h('br'), h('br'),
        btn('New emitter', () => this.create(), 'primary'),
        this.ed.selection ? h('span', {}, ' ', btn('Add to selection', () => this.addTo(this.ed.selection as Z.Entity))) : null));
      b.append(h('div', { class: 'zt-note' }, 'Presets: fire, smoke, sparks, rain, magic, explosion. Every value can be changed after.'));
      return;
    }
    const w = this.ed.world;
    const c = w.get(e, Z.ParticleEmitter)!;
    const d = this.def();
    const sim = () => this.ed.app.particles.sim(e);
    // presets + transport
    const chips = h('div', { class: 'zt-chips' }, ...Z.PRESET_NAMES.map((p) => {
      const ch = h('button', { class: 'zt-chip' + (c.preset === p && !c.effect ? ' on' : '') }, p);
      ch.onclick = () => { this.ed.change(() => { c.preset = p; c.effect = null; }); };
      return ch;
    }));
    b.append(
      h('div', { class: 'zt-note' }, h('b', {}, w.name(e)), c.preset === 'custom' ? `  (custom${d.name ? ', from ' + d.name : ''})` : '  (preset ' + c.preset + ')'),
      chips,
      h('div', { class: 'zt-ctl', style: 'margin-bottom:6px;flex-wrap:wrap' },
        btn(c.playing ? 'Pause' : 'Play', () => { this.ed.change(() => (c.playing = !c.playing)); }),
        btn('Restart', () => sim()?.restart()),
        btn('Burst 25', () => sim()?.emit(25)),
        btn('Copy JSON', () => { void navigator.clipboard?.writeText(JSON.stringify(d, null, 2)); toast('Effect JSON copied'); }),
        btn('Reset to preset', () => this.ed.change(() => { const base = Object.entries(Z.EFFECT_PRESETS).find(([, p]) => p.name === d.name)?.[0]; c.preset = base ?? 'fire'; c.effect = null; }), 'danger'),
      ),
      row('sim speed', num(() => c.speed, (v) => (c.speed = v), { min: 0, max: 10, step: 0.05 })),
      row('preview in edit', check(() => c.preview, (v) => (c.preview = v))),
    );
    const n = this.n.bind(this);
    b.append(
      section('px-emit', 'Emission',
        row('rate / s', n((d) => d.rate, (d, v) => (d.rate = v), { min: 0, step: 1 })),
        row('rate / metre', n((d) => d.rateOverDistance ?? 0, (d, v) => (d.rateOverDistance = v), { min: 0, step: 0.5 })),
        row('duration s', n((d) => d.duration, (d, v) => (d.duration = v), { min: 0.05, step: 0.05 })),
        row('loop / prewarm', check(() => d.loop, (v) => this.edit((d) => (d.loop = v)), this.hooks), h('span', { class: 'zt-dim' }, 'prewarm'), check(() => d.prewarm, (v) => this.edit((d) => (d.prewarm = v)), this.hooks)),
        row('max particles', n((d) => d.maxParticles, (d, v) => (d.maxParticles = v), { min: 1, max: 20000, int: true, step: 10 })),
        row('space', select(['world', 'local'] as const, () => d.space, (v) => this.edit((d) => (d.space = v)), this.hooks)),
        this.bursts(d),
      ),
      section('px-shape', 'Shape',
        row('type', select(SHAPES, () => d.shape.type, (v) => this.edit((d) => (d.shape.type = v)), this.hooks)),
        row('radius', n((d) => d.shape.radius ?? 0.5, (d, v) => (d.shape.radius = v), { min: 0, step: 0.05 })),
        row('cone angle', n((d) => d.shape.angle ?? 25, (d, v) => (d.shape.angle = v), { min: 0, max: 89, step: 1 })),
        row('box size', vec3(() => d.shape.size ?? [1, 1, 1], (v) => this.edit((d) => (d.shape.size = v)), this.hooks)),
        row('surface / radial', check(() => !!d.shape.surface, (v) => this.edit((d) => (d.shape.surface = v)), this.hooks), h('span', { class: 'zt-dim' }, 'radial'), check(() => !!d.shape.radial, (v) => this.edit((d) => (d.shape.radial = v)), this.hooks)),
      ),
      section('px-part', 'Particle',
        row('life s', range(() => this.def().life, (v) => this.edit((d) => (d.life = v)), { min: 0.01, step: 0.05, ...this.hooks })),
        row('speed', range(() => this.def().speed, (v) => this.edit((d) => (d.speed = v)), { step: 0.1, ...this.hooks })),
        row('size', range(() => this.def().size, (v) => this.edit((d) => (d.size = v)), { min: 0, step: 0.01, ...this.hooks })),
        row('rotation °', range(() => this.def().rotation, (v) => this.edit((d) => (d.rotation = v)), { step: 5, ...this.hooks })),
        row('spin °/s', range(() => this.def().spin, (v) => this.edit((d) => (d.spin = v)), { step: 5, ...this.hooks })),
        row('start tint', check(() => !!d.startColor, (v) => this.edit((d) => (d.startColor = v ? ['#ffffff', '#ffffff'] : undefined)), this.hooks),
          d.startColor ? color(() => this.def().startColor![0], (v) => this.edit((d) => (d.startColor![0] = v)), this.hooks) : null,
          d.startColor ? color(() => this.def().startColor![1], (v) => this.edit((d) => (d.startColor![1] = v)), this.hooks) : null),
      ),
      section('px-life', 'Over life',
        h('div', { class: 'zt-note' }, 'Size'),
        curveEditor(() => this.def().sizeOverLife ?? Z.constCurve(1), (cv) => this.edit((d) => (d.sizeOverLife = cv)), this.hooks),
        h('div', { class: 'zt-note' }, 'Speed multiplier'),
        curveEditor(() => this.def().speedOverLife ?? Z.constCurve(1), (cv) => this.edit((d) => (d.speedOverLife = cv)), this.hooks),
        h('div', { class: 'zt-note' }, 'Colour and alpha'),
        gradientEditor(() => this.def().color ?? { colors: [{ t: 0, c: '#ffffff' }], alpha: [{ t: 0, v: 1 }, { t: 1, v: 0 }] }, (g) => this.edit((d) => (d.color = g)), this.hooks),
      ),
      section('px-force', 'Forces',
        row('gravity ×', n((d) => d.gravity, (d, v) => (d.gravity = v), { step: 0.05 })),
        row('drag', n((d) => d.drag, (d, v) => (d.drag = v), { min: 0, step: 0.05 })),
        row('wind', vec3(() => this.def().wind ?? [0, 0, 0], (v) => this.edit((d) => (d.wind = v)), { step: 0.1, ...this.hooks })),
        row('noise', n((d) => d.noise?.strength ?? 0, (d, v) => (d.noise = { frequency: 1, ...d.noise, strength: v }), { min: 0, step: 0.1 }),
          h('span', { class: 'zt-dim' }, 'freq'), n((d) => d.noise?.frequency ?? 1, (d, v) => (d.noise = { strength: 0, ...d.noise, frequency: v }), { min: 0.01, step: 0.05 })),
        row('noise scroll', n((d) => d.noise?.scroll ?? 0, (d, v) => (d.noise = { strength: 0, frequency: 1, ...d.noise, scroll: v }), { step: 0.05 })),
        row('attract', n((d) => d.attract ?? 0, (d, v) => (d.attract = v), { step: 0.05 })),
        row('vortex', n((d) => d.orbit ?? 0, (d, v) => (d.orbit = v), { step: 0.05 })),
      ),
      section('px-col', 'Collision',
        row('enabled', check(() => !!d.collision?.enabled, (v) => this.edit((d) => (d.collision = { mode: 'plane', ...d.collision, enabled: v })), this.hooks)),
        row('mode', select(['plane', 'world'] as const, () => d.collision?.mode ?? 'plane', (v) => this.edit((d) => (d.collision = { enabled: true, ...d.collision, mode: v })), { ...this.hooks, labels: { plane: 'ground plane', world: 'scene colliders' } })),
        row('plane height', n((d) => d.collision?.planeY ?? 0, (d, v) => (d.collision = { enabled: true, mode: 'plane', ...d.collision, planeY: v }), { step: 0.1 })),
        row('bounce', n((d) => d.collision?.bounce ?? 0.4, (d, v) => (d.collision = { enabled: true, mode: 'plane', ...d.collision, bounce: v }), { min: 0, max: 1.5, step: 0.05 })),
        row('friction', n((d) => d.collision?.friction ?? 0.8, (d, v) => (d.collision = { enabled: true, mode: 'plane', ...d.collision, friction: v }), { min: 0, max: 1, step: 0.05 })),
        row('life lost / hit', n((d) => d.collision?.lifeLoss ?? 0, (d, v) => (d.collision = { enabled: true, mode: 'plane', ...d.collision, lifeLoss: v }), { min: 0, max: 1, step: 0.05 })),
      ),
      section('px-sub', 'Sub-emitters', this.subs(d)),
      section('px-trail', 'Trails',
        row('enabled', check(() => !!d.trail?.enabled, (v) => this.edit((d) => (d.trail = { length: 12, width: 0.06, ...d.trail, enabled: v })), this.hooks)),
        row('points', n((d) => d.trail?.length ?? 12, (d, v) => (d.trail = { enabled: true, width: 0.06, ...d.trail, length: v }), { min: 2, max: 64, int: true, step: 1 })),
        row('width', n((d) => d.trail?.width ?? 0.06, (d, v) => (d.trail = { enabled: true, length: 12, ...d.trail, width: v }), { min: 0, step: 0.01 })),
        row('min step m', n((d) => d.trail?.minDistance ?? 0, (d, v) => (d.trail = { enabled: true, length: 12, width: 0.06, ...d.trail, minDistance: v }), { min: 0, step: 0.01 })),
        row('tail fade', n((d) => d.trail?.fade ?? 1, (d, v) => (d.trail = { enabled: true, length: 12, width: 0.06, ...d.trail, fade: v }), { min: 0, max: 1, step: 0.05 })),
      ),
      section('px-render', 'Render',
        row('look', select(LOOKS, () => d.render.look, (v) => this.edit((d) => (d.render.look = v)), this.hooks)),
        d.render.look === 'texture' ? row('texture url', text(() => d.render.texture ?? '', (v) => this.edit((d) => (d.render.texture = v)), this.hooks)) : null,
        row('blend', select(['additive', 'alpha'] as const, () => d.render.blend, (v) => this.edit((d) => (d.render.blend = v)), this.hooks)),
        row('align', select(['camera', 'velocity', 'horizontal'] as const, () => d.render.align ?? 'camera', (v) => this.edit((d) => (d.render.align = v)), this.hooks)),
        row('stretch', n((d) => d.render.stretch ?? 0, (d, v) => (d.render.stretch = v), { min: 0, step: 0.005 })),
        row('intensity', n((d) => d.render.intensity ?? 1, (d, v) => (d.render.intensity = v), { min: 0, max: 50, step: 0.1 })),
        row('soft fade m', n((d) => d.render.soft ?? 0, (d, v) => (d.render.soft = v), { min: 0, step: 0.05 })),
        row('sheet cols×rows', n((d) => d.render.sheet?.cols ?? 1, (d, v) => (d.render.sheet = { rows: 1, mode: 'life', ...d.render.sheet, cols: v }), { min: 1, max: 16, int: true, step: 1 }),
          n((d) => d.render.sheet?.rows ?? 1, (d, v) => (d.render.sheet = { cols: 1, mode: 'life', ...d.render.sheet, rows: v }), { min: 1, max: 16, int: true, step: 1 })),
        row('sheet mode', select(['life', 'fps'] as const, () => d.render.sheet?.mode ?? 'life', (v) => this.edit((d) => (d.render.sheet = { cols: 1, rows: 1, ...d.render.sheet, mode: v })), this.hooks),
          n((d) => d.render.sheet?.fps ?? 12, (d, v) => (d.render.sheet = { cols: 1, rows: 1, mode: 'fps', ...d.render.sheet, fps: v }), { min: 1, max: 60, step: 1 })),
        row('random frame', check(() => !!d.render.sheet?.randomStart, (v) => this.edit((d) => (d.render.sheet = { cols: 1, rows: 1, mode: 'life', ...d.render.sheet, randomStart: v })), this.hooks)),
        h('div', { class: 'zt-note' }, 'Built-in looks are drawn in code (no image files). Flame has a 4×4 sheet, smoke 2×2. Soft fade needs a perspective camera; it draws scene depth once per frame while a soft emitter is visible.'),
      ),
    );
    refreshAll(b);
  }

  private bursts(d: EffectDef) {
    const list = h('div', { class: 'zt-list' });
    d.bursts.forEach((_, i) => {
      const g = <K extends keyof Z.Burst>(k: K, dflt: number) => num(() => (this.def().bursts[i]?.[k] as number) ?? dflt, (v) => this.edit((d) => ((d.bursts[i] as any)[k] = v)), { min: 0, step: k === 'count' ? 1 : 0.05, int: k === 'count' || k === 'cycles', ...this.hooks });
      list.append(h('div', { class: 'zt-item' },
        row('at s / count', g('time', 0), g('count', 10)),
        row('repeat / every', g('cycles', 1), g('interval', 0.1), btn('×', () => { this.edit((d) => d.bursts.splice(i, 1)); this.commit(); this.render(); }, 'danger', 'Remove burst')),
      ));
    });
    return h('div', {}, h('div', { class: 'zt-note' }, 'Bursts'), list, btn('+ burst', () => { this.edit((d) => d.bursts.push({ time: 0, count: 20 })); this.commit(); this.render(); }));
  }

  private subs(d: EffectDef) {
    const list = h('div', { class: 'zt-list' });
    const presets = Object.keys(Z.EFFECT_PRESETS);
    (d.subEmitters ?? []).forEach((s, i) => {
      const upd = (fn: (x: Z.SubEmitter) => void) => this.edit((d) => fn(d.subEmitters![i]));
      list.append(h('div', { class: 'zt-item' },
        row('when', select(['birth', 'death', 'collision'] as const, () => s.on, (v) => upd((x) => (x.on = v)), this.hooks),
          select(presets, () => (typeof s.effect === 'string' ? s.effect : presets[0]), (v) => upd((x) => (x.effect = v)), this.hooks)),
        row('count / chance', num(() => this.def().subEmitters![i].count, (v) => upd((x) => (x.count = v)), { min: 0, int: true, ...this.hooks }),
          num(() => this.def().subEmitters![i].chance ?? 1, (v) => upd((x) => (x.chance = v)), { min: 0, max: 1, step: 0.05, ...this.hooks })),
        row('inherit vel.', num(() => this.def().subEmitters![i].inherit ?? 0, (v) => upd((x) => (x.inherit = v)), { step: 0.05, ...this.hooks }),
          btn('×', () => { this.edit((d) => d.subEmitters!.splice(i, 1)); this.commit(); this.render(); }, 'danger', 'Remove')),
      ));
    });
    return h('div', {}, list, btn('+ sub-emitter', () => { this.edit((d) => (d.subEmitters = [...(d.subEmitters ?? []), { on: 'death', effect: 'embers', count: 3 }])); this.commit(); this.render(); }),
      h('div', { class: 'zt-note' }, 'A sub-emitter spawns another effect where a particle is born, dies or hits something (sparks on impact, splashes where rain lands).'));
  }

  private create() {
    let e = 0 as Z.Entity;
    this.ed.change(() => {
      e = this.ed.world.create('Particles');
      const p = this.ed.orbit.target;
      this.ed.world.add(e, Z.Transform, { position: [p.x, Math.max(0, p.y - 1), p.z] });
      this.ed.world.add(e, Z.ParticleEmitter, { preset: 'fire' });
    });
    this.ed.select(e);
  }

  private addTo(e: Z.Entity) {
    this.ed.change(() => { this.ed.world.add(e, Z.ParticleEmitter, { preset: 'magic' }); });
    this.render();
  }
}
