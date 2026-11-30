/**
 * The built-in game scripts that specs are built from: GameRules (goals, timer, lives, score, HUD, music,
 * win and lose), Collectible, Enemy, Npc, Hazard, Goal, Checkpoint, Projectile and Weather. They talk
 * through world events (`game:pickup`, `game:hit`, ...) and the shared game state, never through code
 * a generator wrote.
 */
import * as THREE from 'three';
import { defineScript, type ScriptContext } from '../scripting/scripts';
import type { Renderer } from '../render/renderer';
import type { Input } from '../input/input';
import type { Physics } from '../physics/physics';
import type { AudioEngine } from '../audio/audio';
import type { Entity, World } from '../ecs/world';
import { Transform, MeshRenderer, Light, Script } from '../components';
import { serializeScene, loadScene, type EntityData } from '../ecs/scene';
import { clamp, dampAngle, rng } from '../math';
import { gameState, resetBot, resetGameState } from './state';
import { Music, type Mood } from './music';
import { Look } from './look-system';

const v3 = (a: number[]) => new THREE.Vector3(a[0], a[1], a[2]);
const audioOf = (w: World) => w.services.get('audio') as AudioEngine | undefined;
const sfx = (w: World, kind: string, o: { volume?: number; pitch?: number; at?: THREE.Vector3 } = {}) => {
  const a = audioOf(w);
  if (!a || a.ctx.state !== 'running') return;
  const arcade = (w.services.get('game-sfx') as string) === 'arcade';
  a.synth(kind, { volume: o.volume ?? 0.4, pitch: (o.pitch ?? 1) * (arcade ? 1.25 : 1), at: o.at });
};
function playerPos(w: World): THREE.Vector3 | null {
  const g = gameState(w);
  if (!g.player) return null;
  const p = g.player.body.position;
  p.y -= 0.9;
  return p;
}
const SPEED = { slow: 1.6, normal: 2.7, fast: 3.8 } as Record<string, number>;

// ---------------- HUD ----------------
const CSS = `
.zg { position: absolute; inset: 0; pointer-events: none; font: 15px/1.35 'Segoe UI', system-ui, sans-serif; color: #eef3f8; z-index: 6; overflow: hidden; user-select: none; }
.zg .tl { position: absolute; left: 20px; top: 16px; max-width: 46%; text-shadow: 0 2px 8px rgba(0,0,0,.7); }
.zg .tl b { display: block; font-size: 12px; letter-spacing: .16em; text-transform: uppercase; color: var(--zg-accent, #3dfa9a); }
.zg .tl span { font-size: 17px; font-weight: 600; }
.zg .tr { position: absolute; right: 20px; top: 14px; text-align: right; font: 600 22px ui-monospace, Consolas, monospace; text-shadow: 0 2px 8px rgba(0,0,0,.7); }
.zg .tr div { margin-bottom: 4px; }
.zg .tr small { font: 11px system-ui; color: #b9c5d2; letter-spacing: .1em; text-transform: uppercase; margin-right: 6px; }
.zg .tr .low { color: #ff6b3d; }
.zg .cmp { position: absolute; left: 50%; top: 14px; width: 44px; height: 44px; margin-left: -22px; border-radius: 50%; background: rgba(7,9,15,.45); border: 1px solid rgba(255,255,255,.15); display: none; }
.zg .cmp i { position: absolute; left: 50%; top: 50%; width: 0; height: 0; margin: -13px 0 0 -8px; border-left: 8px solid transparent; border-right: 8px solid transparent; border-bottom: 22px solid var(--zg-accent, #3dfa9a); transform-origin: 8px 13px; }
.zg .cmp em { position: absolute; top: 48px; left: 50%; transform: translateX(-50%); font: 600 11px ui-monospace, monospace; font-style: normal; white-space: nowrap; color: #cfd8e3; text-shadow: 0 1px 4px #000; }
.zg .msg { position: absolute; left: 50%; top: 24%; transform: translate(-50%, 0); font-size: 30px; font-weight: 700; text-align: center; opacity: 0; transition: opacity .3s, transform .3s; text-shadow: 0 4px 18px rgba(0,0,0,.7); white-space: nowrap; }
.zg .msg small { display: block; font-size: 16px; font-weight: 500; color: #d3dde8; margin-top: 4px; }
.zg .msg.on { opacity: 1; transform: translate(-50%, -8px); }
.zg .say { position: absolute; left: 50%; bottom: 64px; transform: translateX(-50%); max-width: 70%; background: rgba(7,9,15,.78); border: 1px solid rgba(255,255,255,.14); border-radius: 12px; padding: 10px 16px; font-size: 16px; opacity: 0; transition: opacity .25s; }
.zg .say b { color: var(--zg-accent, #3dfa9a); margin-right: 8px; }
.zg .say.on { opacity: 1; }
.zg .hint { position: absolute; left: 50%; bottom: 18px; transform: translateX(-50%); font-size: 13px; color: #c3cfdb; background: rgba(7,9,15,.55); padding: 5px 14px; border-radius: 20px; border: 1px solid rgba(255,255,255,.08); white-space: nowrap; }
.zg .flash { position: absolute; inset: 0; background: radial-gradient(ellipse at center, rgba(255,60,40,0) 40%, rgba(255,60,40,.55)); opacity: 0; transition: opacity .4s; }
.zg .card { position: absolute; inset: 0; display: flex; align-items: center; justify-content: center; background: radial-gradient(ellipse at center, rgba(7,9,15,.45), rgba(7,9,15,.88)); pointer-events: auto; cursor: pointer; transition: opacity .35s; }
.zg .card > div { text-align: center; max-width: 560px; padding: 0 24px; }
.zg .card small.k { color: var(--zg-accent, #3dfa9a); letter-spacing: .2em; font-size: 12px; text-transform: uppercase; }
.zg .card h1 { font-size: 42px; margin: 6px 0 6px; line-height: 1.1; }
.zg .card p { color: #c6d1dd; line-height: 1.55; margin: 6px 0; }
.zg .card .obj { color: #fff; font-weight: 600; }
.zg .card .go { display: inline-block; margin-top: 16px; padding: 11px 26px; border-radius: 30px; background: var(--zg-accent, #3dfa9a); color: #04110a; font-weight: 700; letter-spacing: .04em; }
.zg .card .keys { margin-top: 16px; font-size: 13px; color: #96a3b5; }
`;

class GameHud {
  root = document.createElement('div');
  private tl = document.createElement('div');
  private tr = document.createElement('div');
  private cmp = document.createElement('div');
  private msgEl = document.createElement('div');
  private sayEl = document.createElement('div');
  private hintEl = document.createElement('div');
  private flashEl = document.createElement('div');
  card: HTMLElement | null = null;
  private msgT = 0;
  private sayT = 0;
  constructor(parent: HTMLElement, accent: string) {
    if (!document.getElementById('zg-css')) {
      const st = document.createElement('style');
      st.id = 'zg-css';
      st.textContent = CSS;
      document.head.append(st);
    }
    this.root.className = 'zg';
    this.root.style.setProperty('--zg-accent', accent);
    this.tl.className = 'tl'; this.tr.className = 'tr'; this.cmp.className = 'cmp'; this.msgEl.className = 'msg'; this.sayEl.className = 'say'; this.hintEl.className = 'hint'; this.flashEl.className = 'flash';
    this.cmp.append(document.createElement('i'), document.createElement('em'));
    this.root.append(this.flashEl, this.tl, this.tr, this.cmp, this.msgEl, this.sayEl, this.hintEl);
    if (getComputedStyle(parent).position === 'static') parent.style.position = 'relative';
    parent.append(this.root);
  }
  setTop(title: string, objective: string) {
    this.tl.replaceChildren(Object.assign(document.createElement('b'), { textContent: title }), Object.assign(document.createElement('span'), { textContent: objective }));
  }
  setStats(rows: [string, string, boolean?][]) {
    this.tr.replaceChildren(...rows.map(([k, v, low]) => { const d = document.createElement('div'); const s = document.createElement('small'); s.textContent = k; d.append(s, v); if (low) d.className = 'low'; return d; }));
  }
  compass(angle: number | null, dist = 0) {
    this.cmp.style.display = angle === null ? 'none' : 'block';
    if (angle !== null) { (this.cmp.firstChild as HTMLElement).style.transform = `rotate(${angle}rad)`; (this.cmp.lastChild as HTMLElement).textContent = `${Math.round(dist)} m`; }
  }
  message(t: string, sub = '', secs = 2.4) {
    this.msgEl.replaceChildren(t, ...(sub ? [Object.assign(document.createElement('small'), { textContent: sub })] : []));
    this.msgEl.classList.add('on');
    clearTimeout(this.msgT);
    if (secs > 0) this.msgT = window.setTimeout(() => this.msgEl.classList.remove('on'), secs * 1000);
  }
  say(name: string, line: string) {
    this.sayEl.replaceChildren(Object.assign(document.createElement('b'), { textContent: name }), line);
    this.sayEl.classList.add('on');
    clearTimeout(this.sayT);
    this.sayT = window.setTimeout(() => this.sayEl.classList.remove('on'), 3200);
  }
  hint(t: string) { this.hintEl.textContent = t; this.hintEl.style.display = t ? 'block' : 'none'; }
  flash() { this.flashEl.style.transition = 'none'; this.flashEl.style.opacity = '1'; requestAnimationFrame(() => { this.flashEl.style.transition = 'opacity .6s'; this.flashEl.style.opacity = '0'; }); }
  showCard(kicker: string, title: string, lines: string[], go: string, keys: string, onGo: () => void) {
    this.card?.remove();
    const c = document.createElement('div');
    c.className = 'card';
    const inner = document.createElement('div');
    inner.append(Object.assign(document.createElement('small'), { className: 'k', textContent: kicker }), Object.assign(document.createElement('h1'), { textContent: title }));
    lines.forEach((l, i) => inner.append(Object.assign(document.createElement('p'), { textContent: l, className: i === lines.length - 1 ? 'obj' : '' })));
    inner.append(Object.assign(document.createElement('span'), { className: 'go', textContent: go }));
    if (keys) inner.append(Object.assign(document.createElement('div'), { className: 'keys', textContent: keys }));
    c.append(inner);
    c.addEventListener('click', onGo);
    this.root.append(c);
    this.card = c;
  }
  hideCard() { const c = this.card; if (!c) return; c.style.opacity = '0'; c.style.pointerEvents = 'none'; setTimeout(() => c.remove(), 400); this.card = null; }
  dispose() { clearTimeout(this.msgT); clearTimeout(this.sayT); this.root.remove(); }
}

// ---------------- GameRules ----------------
interface CycleEnd { sun: number; sunColor: string; sky: number; exposure: number; fog: string }

interface RulesState {
  hud: GameHud | null;
  phase: 'intro' | 'play' | 'won' | 'lost';
  /** Race lap, from 1. */
  lap: number;
  time: number;
  left: number;
  score: number;
  lives: number;
  collected: number;
  defeated: number;
  totalPick: number;
  totalEnemy: number;
  gate: number;
  totalGates: number;
  unlocked: boolean;
  music: Music | null;
  off: (() => void)[];
  spawners: { data: EntityData[]; every: number; max: number; t: number; count: number; points: number[][] }[];
  cycle: { sunE: Entity; skyE: Entity; from: CycleEnd; to: CycleEnd } | null;
  hudT: number;
  keyDown?: (e: KeyboardEvent) => void;
}

function lerpColor(a: string, b: string, t: number) { return '#' + new THREE.Color(a).lerp(new THREE.Color(b), t).getHexString(); }

function rulesTick(ctx: ScriptContext, dt: number) {
  const S: RulesState = ctx.state.r;
  const P = ctx.props;
  const g = gameState(ctx.world);
  const w = ctx.world;
  if (S.phase === 'play') {
    S.time += dt;
    if (P.timeLimit > 0) S.left = Math.max(0, P.timeLimit - S.time);
    g.safe = Math.max(0, g.safe - dt);
    // light over time
    if (S.cycle && P.timeLimit > 0) {
      const k = clamp(S.time / P.timeLimit, 0, 1);
      const e = k * k * (3 - 2 * k);
      const sun = w.get(S.cycle.sunE, Light), sky = w.get(S.cycle.skyE, Light);
      if (sun) { sun.intensity = S.cycle.from.sun + (S.cycle.to.sun - S.cycle.from.sun) * e; sun.color = lerpColor(S.cycle.from.sunColor, S.cycle.to.sunColor, e); }
      if (sky) sky.intensity = S.cycle.from.sky + (S.cycle.to.sky - S.cycle.from.sky) * e;
      const r = ctx.get<Renderer>('renderer');
      r.three.toneMappingExposure = S.cycle.from.exposure + (S.cycle.to.exposure - S.cycle.from.exposure) * e;
      const fog = r.scene.fog as THREE.Fog | null;
      if (fog) fog.color.set(lerpColor(S.cycle.from.fog, S.cycle.to.fog, e));
    }
    // spawners
    for (const sp of S.spawners) {
      sp.t += dt;
      if (sp.t >= sp.every && sp.count < sp.max && sp.data.length) {
        sp.t = 0;
        sp.count++;
        const pt = sp.points[sp.count % sp.points.length];
        const data = JSON.parse(JSON.stringify(sp.data)) as EntityData[];
        (data[0].components.Transform as any).position = [...pt];
        loadScene(w, { entities: data });
        S.totalEnemy++;
      }
    }
    // win and lose
    if (P.goal === 'survive' && S.left <= 0) return finish(ctx, true);
    if (P.goal !== 'survive' && P.timeLimit > 0 && S.left <= 0) return finish(ctx, false);
    // attack
    const input = ctx.get<Input>('input');
    if (P.attack && g.player && (input.pressed('interact') || input.pressed('attack') || (g.autopilot && S.time % 0.5 < dt))) {
      const p = playerPos(w);
      if (p) w.emit('game:attack', { at: p });
      if (!g.autopilot) sfx(w, 'click', { volume: 0.3 });
    }
  }
  // objectives for the compass and the bot
  const p = playerPos(w);
  if (p) {
    const pts: THREE.Vector3[] = [];
    const posOf = (e: Entity) => v3(w.get(e, Transform)!.position);
    const alive = (tag: string) => w.withTag(tag).filter((e) => w.isEnabled(e) && w.get(e, Transform));
    const goals = alive('goal').map(posOf);
    if (P.goal === 'race') {
      const gates = alive('checkpoint').sort((a, b) => gateIndex(w, a) - gateIndex(w, b));
      const next = gates.find((e) => gateIndex(w, e) === S.gate);
      if (next) pts.push(posOf(next).setY(0.5));
      else pts.push(...goals);
    } else {
      const needPick = (P.goal === 'collect' || P.goal === 'score') && !S.unlocked;
      const needEnemy = P.goal === 'defeat' && !S.unlocked;
      if (needPick) pts.push(...alive('pickup').map(posOf));
      if (needEnemy) pts.push(...alive('enemy').map(posOf));
      if (P.goal === 'reach' || S.unlocked) pts.push(...goals);
      if (P.goal === 'survive') pts.push(...alive('powerup').map(posOf));
      pts.sort((a, b) => a.distanceToSquared(p) - b.distanceToSquared(p));
      // the bot prefers things on its own level
      if (g.layout === 'side') pts.sort((a, b) => Math.abs(a.x - p.x) + Math.abs(a.y - p.y) * 2 - (Math.abs(b.x - p.x) + Math.abs(b.y - p.y) * 2));
    }
    g.objectives = pts;
    g.threats = alive('enemy').map(posOf).filter((t) => t.distanceTo(p) < 12);
    g.hazards = alive('hazard').map(posOf).filter((t) => t.distanceTo(p) < 8);
    g.rooms = P.nav ?? null;
  }
  // HUD
  S.hudT -= dt;
  if (S.hud && S.hudT <= 0) {
    S.hudT = 0.1;
    const rows: [string, string, boolean?][] = [];
    const hud: string[] = P.hud;
    if (hud.includes('score')) rows.push(['score', String(S.score)]);
    if (hud.includes('counter')) {
      if (P.goal === 'race') { if (P.laps > 1) rows.push(['lap', `${S.lap}/${P.laps}`]); rows.push(['gates', `${Math.min(S.gate, S.totalGates)}/${S.totalGates}`]); }
      else if (P.goal === 'defeat') rows.push([P.enemyName || 'defeated', `${S.defeated}/${needOf(P, S)}`]);
      else rows.push([P.pickupName || 'found', `${S.collected}/${needOf(P, S)}`]);
    }
    if (hud.includes('timer') && P.timeLimit > 0) { const t = Math.ceil(S.left); rows.push([P.goal === 'survive' ? 'survive' : 'time', `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`, P.goal !== 'survive' && t <= 15]); }
    if (hud.includes('lives')) rows.push(['lives', '♥'.repeat(Math.max(0, S.lives)) || '-', S.lives <= 1]);
    S.hud.setStats(rows);
    if (hud.includes('compass') && p && g.objectives[0] && S.phase === 'play' && g.player) {
      const o = g.objectives[0];
      const a = Math.atan2(o.x - p.x, o.z - p.z);
      const camYaw = g.player.yaw() + Math.PI;
      const rel = g.layout === 'side' ? (o.x > p.x ? Math.PI / 2 : -Math.PI / 2) : -(a - camYaw);
      S.hud.compass(rel, o.distanceTo(p));
    } else S.hud.compass(null);
  }
  S.music?.update();
}

function needOf(P: any, S: RulesState) {
  if (P.goal === 'defeat') return P.target > 0 ? Math.min(P.target, S.totalEnemy) : S.totalEnemy;
  return P.target > 0 && P.goal === 'collect' ? Math.min(P.target, S.totalPick) : S.totalPick;
}

function gateIndex(w: World, e: Entity): number {
  const s = (w.services.get('app') as any)?.scripts?.instance(e);
  return s?.props?.index ?? 0;
}

function finish(ctx: ScriptContext, won: boolean, caught = false) {
  const S: RulesState = ctx.state.r;
  if (S.phase === 'won' || S.phase === 'lost') return;
  S.phase = won ? 'won' : 'lost';
  const g = gameState(ctx.world);
  g.playing = false;
  ctx.world.emit(won ? 'game:won' : 'game:lost', { score: S.score, time: S.time });
  sfx(ctx.world, won ? 'win' : 'error', { volume: 0.5 });
  if (typeof document !== 'undefined' && document.pointerLockElement) document.exitPointerLock();
  const t = Math.round(S.time);
  if (ctx.props.hostUi) return;
  S.hud?.showCard(won ? 'Well played' : 'Game over', won ? ctx.props.winText : caught && /night|time/i.test(ctx.props.loseText) ? 'Caught! Try again?' : ctx.props.loseText, [`Time ${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}${ctx.props.hud.includes('score') ? `   Score ${S.score}` : ''}`, ''], 'Play again', 'R restarts', () => restart(ctx));
}

function restart(ctx: ScriptContext) {
  const fn = ctx.world.services.get('restart') as (() => void) | undefined;
  if (fn) fn();
  else if (typeof location !== 'undefined') location.reload();
}

function startPlay(ctx: ScriptContext) {
  const S: RulesState = ctx.state.r;
  if (S.phase !== 'intro') return;
  S.phase = 'play';
  gameState(ctx.world).playing = true;
  // a short grace at the start, so nothing can catch you before you have moved (a recording lost a life after 3 s)
  gameState(ctx.world).safe = 2.5;
  S.hud?.hideCard();
  const a = audioOf(ctx.world);
  try { a?.unlock(); } catch { /* no audio */ }
  if (a && ctx.props.music && ctx.props.music !== 'none' && !S.music) S.music = new Music(a, ctx.props.music as Mood, 0.45);
  ctx.world.emit('game:start');
  S.hud?.message(ctx.state.objective ?? ctx.props.objective, '', 3.5);
}

function hitPlayer(ctx: ScriptContext, reason: string, respawn: boolean) {
  const S: RulesState = ctx.state.r;
  const g = gameState(ctx.world);
  if (S.phase !== 'play' || g.safe > 0) return;
  S.lives--;
  g.safe = 1.6;
  S.hud?.flash();
  sfx(ctx.world, 'thud', { volume: 0.5 });
  // out of lives: say so, not "Night fell" (a fox caught with 1:43 left was told night had fallen)
  if (S.lives <= 0) return finish(ctx, false, true);
  S.hud?.message(reason, `${S.lives} ${S.lives === 1 ? 'life' : 'lives'} left`, 1.8);
  if (respawn && g.player) g.player.body.teleport(g.player.spawn.clone().add(new THREE.Vector3(0, 1.2, 0)));
}

/** A soft round dot (radial fade), so weather points are blobs and drops rather than squares. */
let dotTex: THREE.Texture | null = null;
function softDot(): THREE.Texture | null {
  if (dotTex || typeof document === 'undefined') return dotTex;
  const c = Object.assign(document.createElement('canvas'), { width: 64, height: 64 });
  const x = c.getContext('2d')!;
  const g = x.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.45, 'rgba(255,255,255,0.55)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  x.fillStyle = g;
  x.fillRect(0, 0, 64, 64);
  dotTex = new THREE.CanvasTexture(c);
  return dotTex;
}

export function registerActors() {
  defineScript('GameRules', {
    props: {
      title: { kind: 'string', default: 'Game' },
      subtitle: { kind: 'string', default: '' },
      objective: { kind: 'string', default: 'Explore' },
      goal: { kind: 'enum', default: 'collect', options: ['collect', 'reach', 'survive', 'defeat', 'score', 'race'] },
      target: { kind: 'int', default: 0 },
      thenReach: { kind: 'boolean', default: false },
      timeLimit: { kind: 'number', default: 0 },
      lives: { kind: 'int', default: 3 },
      attack: { kind: 'boolean', default: false },
      hud: { kind: 'json', default: ['objective', 'counter'] },
      winText: { kind: 'string', default: 'You did it!' },
      loseText: { kind: 'string', default: 'Try again' },
      music: { kind: 'enum', default: 'calm', options: ['calm', 'tense', 'upbeat', 'eerie', 'heroic', 'none'] },
      sfx: { kind: 'enum', default: 'soft', options: ['soft', 'arcade'] },
      accent: { kind: 'color', default: '#3dfa9a' },
      controls: { kind: 'string', default: '' },
      pickupName: { kind: 'string', default: '' },
      enemyName: { kind: 'string', default: '' },
      goalName: { kind: 'string', default: 'the goal' },
      cycle: { kind: 'json', default: null, label: 'light over time' },
      spawners: { kind: 'json', default: [] },
      intro: { kind: 'boolean', default: true, label: 'title card' },
      laps: { kind: 'int', default: 1, min: 1, max: 9, label: 'laps (race)' },
      hostUi: { kind: 'boolean', default: false, label: 'host page shows menus (no own cards)' },
      nav: { kind: 'json', default: null, label: 'room grid (for the bot)' },
    },
    start(ctx) {
      const w = ctx.world, P = ctx.props;
      const g = gameState(w);
      const auto = w.services.get('game-autostart') === true || !P.intro;
      g.playing = false;
      // a fresh game: no powerups, no bot memory from an earlier game in this world (the layout is the controller's)
      g.speedMul = 1; g.jumpMul = 1; g.safe = 0;
      resetBot(g);
      w.services.set('game-sfx', P.sfx);
      const S: RulesState = {
        hud: null, phase: 'intro', lap: 1, time: 0, left: P.timeLimit, score: 0, lives: P.lives, collected: 0, defeated: 0,
        totalPick: w.withTag('pickup').length, totalEnemy: w.withTag('enemy').length, gate: 0, totalGates: w.withTag('checkpoint').length,
        unlocked: false, music: null, off: [], spawners: [], cycle: null, hudT: 0,
      };
      ctx.state.r = S;
      // "Collect all 12 berries" was written when the game was made; after a pickup is added or removed by hand, say the real count
      ctx.state.objective = P.goal === 'collect' && !(P.target > 0) ? String(P.objective).replace(/\ball \d+\b/, `all ${S.totalPick}`) : P.objective;
      const input = ctx.get<Input>('input');
      input.bind({ buttons: { attack: ['KeyF', 'Pad:B', 'Touch:attack'] }, axes: {} });
      // spawners copy the first member of a group
      for (const sp of (P.spawners ?? []) as { group: string; every: number; max: number }[]) {
        const members = w.withTag('group:' + sp.group);
        if (!members.length) continue;
        const data = serializeScene(w, '', undefined, [members[0]]).entities;
        delete data[0].parent;
        S.spawners.push({ data, every: sp.every, max: sp.max, t: 0, count: 0, points: members.map((m) => [...w.get(m, Transform)!.position]) });
      }
      if (P.cycle) {
        const sunE = w.withTag('sun')[0], skyE = w.withTag('sky')[0];
        if (sunE && skyE) S.cycle = { sunE, skyE, from: P.cycle.from, to: P.cycle.to };
      }
      if (typeof document !== 'undefined') {
        const r = ctx.get<Renderer>('renderer');
        S.hud = new GameHud(r.canvas.parentElement ?? document.body, P.accent);
        S.hud.setTop(P.title, ctx.state.objective);
        S.hud.hint(P.attack ? 'F or E to zap' : '');
        if (!auto && !P.hostUi) S.hud.showCard('Made with Zron Engine', P.title, [P.subtitle, ctx.state.objective ?? P.objective].filter(Boolean), 'Click to play', P.controls, () => {
          startPlay(ctx);
          const canvas = r.canvas;
          if (/Mouse look|mouse/.test(P.controls)) (canvas.requestPointerLock?.() as any)?.catch?.(() => {});
        });
        S.keyDown = (e: KeyboardEvent) => {
          if ((e.target as HTMLElement)?.tagName === 'INPUT' || (e.target as HTMLElement)?.tagName === 'TEXTAREA') return;
          if (S.phase === 'intro' && (e.code === 'Enter' || e.code === 'Space')) startPlay(ctx);
          else if (!P.hostUi && (S.phase === 'won' || S.phase === 'lost') && (e.code === 'KeyR' || e.code === 'Enter')) restart(ctx);
        };
        window.addEventListener('keydown', S.keyDown);
      }
      S.off.push(
        w.on('game:pickup', (ev: any) => {
          if (S.phase !== 'play') return;
          S.score += ev.value ?? 1;
          if (ev.effect) {
            const st = gameState(w);
            if (ev.effect === 'speed') { st.speedMul = 1.6; setTimeout(() => (st.speedMul = 1), 6000); S.hud?.message('Speed up!', '', 1.4); }
            if (ev.effect === 'jump') { st.jumpMul = 1.45; setTimeout(() => (st.jumpMul = 1), 8000); S.hud?.message('Super jump!', '', 1.4); }
            if (ev.effect === 'health') { S.lives = Math.min(9, S.lives + 1); S.hud?.message('+1 life', '', 1.4); }
            if (ev.effect === 'shield') { st.safe = 6; S.hud?.message('Shield!', '6 seconds', 1.4); }
            if (ev.effect === 'time') { S.left += 20; if (P.timeLimit) P.timeLimit += 20; S.hud?.message('+20 seconds', '', 1.4); }
            return;
          }
          S.collected++;
          const need = needOf(P, S);
          if ((P.goal === 'collect' && S.collected >= need) || (P.goal === 'score' && S.score >= P.target)) {
            if (P.thenReach) { S.unlocked = true; w.emit('game:unlock'); S.hud?.message(`Now reach ${P.goalName}`, '', 3); sfx(w, 'chime'); S.hud?.setTop(P.title, `Reach ${P.goalName}`); }
            else finish(ctx, true);
          } else if (P.goal === 'collect' && need - S.collected <= 3) S.hud?.message(`${need - S.collected} to go`, '', 1.2);
        }),
        w.on('game:defeat', (ev: any) => {
          if (S.phase !== 'play') return;
          S.defeated++;
          S.score += ev.value ?? 10;
          sfx(w, 'thud', { pitch: 1.6, volume: 0.35 });
          if (P.goal === 'defeat' && S.defeated >= needOf(P, S)) {
            if (P.thenReach) { S.unlocked = true; w.emit('game:unlock'); S.hud?.message(`Now reach ${P.goalName}`, '', 3); }
            else finish(ctx, true);
          }
          if (P.goal === 'score' && S.score >= P.target) finish(ctx, true);
        }),
        w.on('game:hit', (ev: any) => hitPlayer(ctx, ev?.reason ?? 'Ouch!', ev?.respawn ?? true)),
        w.on('player:respawn', () => { if (S.phase === 'play') { gameState(w).safe = 0; hitPlayer(ctx, 'You fell!', false); } }),
        w.on('game:reach', () => {
          if (S.phase !== 'play') return;
          if (P.goal === 'race' && S.gate >= S.totalGates && S.lap < P.laps) {
            // another lap: gates start again from the first
            S.lap++;
            S.gate = 0;
            sfx(w, 'chime');
            S.hud?.message(S.lap === P.laps ? 'Final lap!' : `Lap ${S.lap}/${P.laps}`, '', 1.6);
            w.emit('game:lap', S.lap);
            w.emit('game:gate', 0);
            return;
          }
          if (P.goal === 'reach' || S.unlocked || (P.goal === 'race' && S.gate >= S.totalGates)) return finish(ctx, true);
          if (P.goal === 'race') S.hud?.message(`Gate ${S.gate + 1} next`, '', 1.4);
          else if (P.goal !== 'survive') S.hud?.message(P.objective.split(',')[0].replace(/\.$/, ''), 'first', 1.8);
        }),
        w.on('game:checkpoint', (ev: any) => {
          if (S.phase !== 'play') return;
          const g2 = gameState(w);
          if (P.goal === 'race') {
            if (ev.index !== S.gate) return;
            S.gate++;
            sfx(w, 'chime');
            if (g2.player) g2.player.spawn.copy(ev.at);
            S.hud?.message(S.gate >= S.totalGates ? 'Now the finish line!' : `Gate ${S.gate}/${S.totalGates}`, '', 1.2);
            w.emit('game:gate', S.gate);
          } else if (g2.player && g2.player.spawn.distanceTo(ev.at) > 1) {
            g2.player.spawn.copy(ev.at);
            sfx(w, 'chime', { volume: 0.3 });
            S.hud?.message('Checkpoint', '', 1.2);
          }
        }),
        w.on('game:say', (ev: any) => S.hud?.say(ev.name, ev.line)),
      );
      (w.services as Map<string, unknown>).set('game-rules', { start: () => startPlay(ctx), state: S, finish: (won: boolean) => finish(ctx, won) });
      if (auto) startPlay(ctx);
    },
    update(ctx, dt) { if (ctx.state.r) rulesTick(ctx, dt); },
    destroy(ctx) {
      const S: RulesState | undefined = ctx.state.r;
      if (!S) return;
      for (const f of S.off) f();
      S.hud?.dispose();
      S.music?.stop();
      if (S.keyDown) window.removeEventListener('keydown', S.keyDown);
      const g = gameState(ctx.world);
      g.playing = true;
      resetGameState(ctx.world);
      ctx.world.services.delete('game-rules');
    },
  });

  /** A pickup: touch it to collect. Critters (behaviour `flee` or `wander`) run about and must be caught. */
  defineScript('Collectible', {
    props: {
      value: { kind: 'int', default: 1 },
      effect: { kind: 'string', default: '', label: 'powerup effect' },
      behaviour: { kind: 'enum', default: 'idle', options: ['idle', 'wander', 'flee'] },
      speed: { kind: 'enum', default: 'normal', options: ['slow', 'normal', 'fast'] },
      radius: { kind: 'number', default: 0.9 },
      move: { kind: 'json', default: null, label: 'mover (distance, axis, period)' },
    },
    start(ctx) { ctx.state.home = v3(ctx.transform.position); ctx.state.t = rng(ctx.entity)() * 6; ctx.state.dir = 0; },
    update(ctx, dt) {
      const w = ctx.world;
      const p = playerPos(w);
      applyMove(ctx, dt);
      const pos = v3(ctx.transform.position);
      if (ctx.props.behaviour !== 'idle' && gameState(w).playing) critter(ctx, p, dt, ctx.props.behaviour === 'flee' ? 7 : 0, SPEED[ctx.props.speed] * 1.15);
      if (!p || !gameState(w).playing) return;
      const dy = pos.y - p.y;
      if (Math.hypot(pos.x - p.x, pos.z - p.z) < ctx.props.radius && dy > -1.2 && dy < 2.2) {
        sfx(w, ctx.props.effect ? 'chime' : 'pickup', { volume: 0.4, at: pos });
        w.emit('game:pickup', { entity: ctx.entity, value: ctx.props.value, effect: ctx.props.effect || undefined });
        w.setEnabled(ctx.entity, false);
      }
    },
  });

  /** Enemies: idle, wander, patrol, chase, flee, shoot or guard. Touching one costs a life; `F` zaps close ones. */
  defineScript('Enemy', {
    props: {
      behaviour: { kind: 'enum', default: 'chase', options: ['idle', 'wander', 'patrol', 'chase', 'flee', 'shoot', 'guard'] },
      speed: { kind: 'enum', default: 'normal', options: ['slow', 'normal', 'fast'] },
      value: { kind: 'int', default: 10 },
      radius: { kind: 'number', default: 0.7 },
      sight: { kind: 'number', default: 13 },
      leash: { kind: 'number', default: 30, label: 'gives up this far from home' },
      range: { kind: 'number', default: 7, label: 'patrol / roam range' },
      axis: { kind: 'enum', default: 'x', options: ['x', 'z'], label: 'patrol axis' },
      flying: { kind: 'boolean', default: false },
    },
    start(ctx) {
      ctx.state.home = v3(ctx.transform.position);
      const r = rng(ctx.entity * 7 + 3);
      ctx.state.rng = r;
      ctx.state.t = r() * 6;
      ctx.state.face = (ctx.transform.rotation[1] * Math.PI) / 180;
      ctx.state.wp = null;
      // a few seconds' grace before the first shot, and shooters out of step with each other
      ctx.state.fire = 3.5 + r() * 2.5;
      // after any catch, the pack near the player backs off for a few seconds (it used to sit on the respawn and
      // catch again the moment the short grace ran out: the fox recordings lost lives in twos and threes)
      ctx.state.offHit = ctx.world.on('game:hit', () => {
        const pp = playerPos(ctx.world);
        if (pp && v3(ctx.transform.position).distanceTo(pp) < 16) { ctx.state.tired = 4; ctx.state.chaseT = 0; }
      });
      ctx.state.off = ctx.world.on('game:attack', (ev: any) => {
        if (!ctx.world.isEnabled(ctx.entity)) return;
        const pos = v3(ctx.transform.position);
        if (pos.distanceTo(ev.at) < 2.8 + ctx.props.radius) {
          ctx.world.emit('game:defeat', { entity: ctx.entity, value: ctx.props.value });
          ctx.state.dying = 0.35;
        }
      });
    },
    update(ctx, dt) {
      const w = ctx.world, P = ctx.props, S = ctx.state;
      if (S.dying !== undefined) {
        S.dying -= dt;
        const k = Math.max(0, S.dying / 0.35);
        ctx.transform.scale = [k, k, k];
        if (S.dying <= 0) { w.setEnabled(ctx.entity, false); delete S.dying; }
        return;
      }
      const g = gameState(w);
      const p = playerPos(w);
      if (!g.playing) return;
      S.t += dt;
      const pos = v3(ctx.transform.position);
      const spd = SPEED[P.speed] ?? 2.7;
      let target: THREE.Vector3 | null = null;
      let speed = spd * 0.6;
      const dist = p ? Math.hypot(p.x - pos.x, p.z - pos.z) : 1e9;
      const toPlayer = p ? Math.atan2(p.x - pos.x, p.z - pos.z) : 0;
      switch (P.behaviour) {
        case 'idle': if (p && dist < 8) S.face = dampAngle(S.face, toPlayer, 4, dt); break;
        case 'patrol': {
          const k = Math.sin(S.t * spd / Math.max(1, P.range) * 0.9);
          const tp = (S.home as THREE.Vector3).clone();
          if (P.axis === 'z') tp.z += k * P.range; else tp.x += k * P.range;
          target = tp;
          speed = spd * 0.8;
          break;
        }
        case 'chase': case 'guard': {
          const sightR = P.behaviour === 'guard' ? Math.min(P.sight, 9) : P.sight;
          const sees = p && dist < sightR && (P.behaviour !== 'guard' || Math.abs(Math.atan2(Math.sin(toPlayer - S.face), Math.cos(toPlayer - S.face))) < 1.1 || dist < 3);
          const far = pos.distanceTo(S.home) > (P.behaviour === 'guard' ? 12 : P.leash);
          // a hunter tires: after 7 s of running you down it drops back to a trot for 3 s, so a player who keeps
          // moving (walking, not only sprinting) can always break away; it also backs off for a while after a catch
          if (S.tired > 0) { S.tired -= dt; target = p && dist < 6 ? pos.clone().add(pos.clone().sub(p).setY(0).normalize().multiplyScalar(3)) : wanderPoint(ctx, pos); speed = spd * 0.55; break; }
          if (sees && !far && g.safe <= 0) { target = p!.clone(); speed = spd; S.alert = 1.5; S.chaseT = (S.chaseT ?? 0) + dt; if (S.chaseT > 7 && P.behaviour === 'chase') { S.tired = 3; S.chaseT = 0; } }
          else if (S.alert > 0) { S.alert -= dt; target = p ? p.clone() : null; speed = spd * 0.9; }
          else if (P.behaviour === 'guard') { target = pos.distanceTo(S.home) > 0.5 ? S.home.clone() : null; if (!target) S.face += dt * 0.6 * Math.sin(S.t * 0.3); }
          else target = wanderPoint(ctx, pos);
          break;
        }
        case 'wander': target = wanderPoint(ctx, pos); speed = spd * 0.6; break;
        case 'flee': if (p && dist < 8) { target = pos.clone().add(pos.clone().sub(p).setY(0).normalize().multiplyScalar(3)); speed = spd; } else target = wanderPoint(ctx, pos); break;
        case 'shoot': {
          if (p && dist < 18) {
            S.face = dampAngle(S.face, toPlayer, 5, dt);
            if (dist < 7) { target = pos.clone().add(pos.clone().sub(p).setY(0).normalize().multiplyScalar(2)); speed = spd * 0.7; }
            else if (dist > 14) { target = p.clone(); speed = spd * 0.7; }
            S.fire -= dt;
            if (S.fire <= 0 && g.safe <= 0) { S.fire = 2.6 + S.rng() * 1.6; shoot(ctx, pos, p); }
          } else target = wanderPoint(ctx, pos);
          break;
        }
      }
      // side view: walkers stay on their own platform or stretch of ground (they used to walk off into the air)
      if (target && g.layout === 'side' && !P.flying) target.x = clamp(target.x, S.home.x - Math.max(0.6, P.range), S.home.x + Math.max(0.6, P.range));
      if (target) moveTowards(ctx, pos, target, speed, dt, P.flying || g.layout === 'side');
      ctx.transform.rotation[1] = (S.face * 180) / Math.PI;
      // side view: landing on a walker from above defeats it and bounces the player
      if (p && g.layout === 'side' && !P.flying && g.player) {
        const dy = p.y - pos.y, vy = g.player.body.velocity.y;
        if (Math.abs(p.x - pos.x) < P.radius + 0.5 && dy > 0.3 && dy < 1.7 && vy < -0.5) {
          g.player.body.velocity.y = 9;
          w.emit('game:defeat', { entity: ctx.entity, value: P.value });
          S.dying = 0.35;
          return;
        }
      }
      // touch
      if (p && g.safe <= 0) {
        const dy = p.y - pos.y;
        // side view: a walker is only as tall as it looks (about its width), so a jump that clears it is safe
        const top = P.flying ? 2.6 : g.layout === 'side' ? Math.max(0.9, P.radius * 2) : 1.6;
        if (dist < P.radius + 0.45 && dy > -1.5 && dy < top) w.emit('game:hit', { reason: 'Caught!', respawn: true });
      }
    },
    destroy(ctx) { ctx.state.off?.(); ctx.state.offHit?.(); },
  });

  /** A friendly character who turns to the player and says its lines when close. */
  defineScript('Npc', {
    props: { name: { kind: 'string', default: 'Friend' }, lines: { kind: 'json', default: ['Hello!'] }, radius: { kind: 'number', default: 3.2 } },
    start(ctx) { ctx.state.i = 0; ctx.state.t = 0; ctx.state.face = (ctx.transform.rotation[1] * Math.PI) / 180; },
    update(ctx, dt) {
      const p = playerPos(ctx.world);
      if (!p || !gameState(ctx.world).playing) return;
      const pos = v3(ctx.transform.position);
      const d = Math.hypot(p.x - pos.x, p.z - pos.z);
      if (d < 7) ctx.state.face = dampAngle(ctx.state.face, Math.atan2(p.x - pos.x, p.z - pos.z), 4, dt);
      ctx.transform.rotation[1] = (ctx.state.face * 180) / Math.PI;
      ctx.state.t -= dt;
      const lines = (ctx.props.lines as string[]) ?? [];
      if (d < ctx.props.radius && ctx.state.t <= 0 && lines.length) {
        ctx.world.emit('game:say', { name: ctx.props.name, line: lines[ctx.state.i % lines.length] });
        ctx.state.i++;
        ctx.state.t = 3.6;
      }
      if (d > ctx.props.radius + 3) ctx.state.t = Math.min(ctx.state.t, 0);
    },
  });

  /** Spikes, lava, fire, mines, saws, lasers: touching costs a life. */
  defineScript('Hazard', {
    props: { radius: { kind: 'number', default: 0.8 }, height: { kind: 'number', default: 1 }, move: { kind: 'json', default: null, label: 'mover (distance, axis, period)' } },
    start(ctx) { ctx.state.home = v3(ctx.transform.position); },
    update(ctx, dt) {
      applyMove(ctx, dt);
      const p = playerPos(ctx.world);
      if (!p || !gameState(ctx.world).playing) return;
      const pos = v3(ctx.transform.position);
      const dy = p.y - pos.y;
      if (Math.hypot(p.x - pos.x, p.z - pos.z) < ctx.props.radius && dy > -0.8 && dy < ctx.props.height) ctx.world.emit('game:hit', { reason: 'Ouch!', respawn: true });
    },
  });

  /** The place to reach. Rules decide whether it counts yet (it dims while locked). */
  defineScript('Goal', {
    props: { radius: { kind: 'number', default: 1.8 }, locked: { kind: 'boolean', default: false } },
    start(ctx) {
      const lk = ctx.world.get(ctx.entity, Look);
      ctx.state.pulse = lk?.pulse ?? 0;
      if (ctx.props.locked && lk) lk.pulse = 0;
      ctx.state.off = ctx.world.on('game:unlock', () => { const l = ctx.world.get(ctx.entity, Look); if (l) l.pulse = ctx.state.pulse || 1; });
      ctx.state.cool = 0;
    },
    update(ctx, dt) {
      ctx.state.cool -= dt;
      const p = playerPos(ctx.world);
      if (!p || !gameState(ctx.world).playing) return;
      const pos = v3(ctx.transform.position);
      if (Math.hypot(p.x - pos.x, p.z - pos.z) < ctx.props.radius + 0.5 && Math.abs(p.y - pos.y) < 3 && ctx.state.cool <= 0) {
        ctx.state.cool = 2;
        ctx.world.emit('game:reach', { entity: ctx.entity });
      }
    },
    destroy(ctx) { ctx.state.off?.(); },
  });

  /** Race gates (in `index` order) and checkpoints (respawn points). */
  defineScript('Checkpoint', {
    props: { index: { kind: 'int', default: 0 }, radius: { kind: 'number', default: 2.6 } },
    start(ctx) {
      ctx.state.cool = 0;
      ctx.state.off = ctx.world.on('game:gate', (n: any) => { const l = ctx.world.get(ctx.entity, Look); if (!l) return; l.pulse = n === ctx.props.index ? 1.2 : 0; l.color = n > ctx.props.index ? '#262c38' : ''; });
      const l = ctx.world.get(ctx.entity, Look);
      if (l && ctx.world.withTag('goal').length && ctx.props.index === 0) l.pulse = 1.2;
    },
    update(ctx, dt) {
      ctx.state.cool -= dt;
      const p = playerPos(ctx.world);
      if (!p || ctx.state.cool > 0) return;
      const pos = v3(ctx.transform.position);
      if (Math.hypot(p.x - pos.x, p.z - pos.z) < ctx.props.radius && Math.abs(p.y - pos.y) < 4) {
        ctx.state.cool = 1;
        ctx.world.emit('game:checkpoint', { index: ctx.props.index, at: pos.clone().add(new THREE.Vector3(0, 0.2, 0)), entity: ctx.entity });
      }
    },
    destroy(ctx) { ctx.state.off?.(); },
  });

  /** A shot from a `shoot` enemy: flies straight, costs a life on contact, fades after a few seconds. */
  defineScript('Projectile', {
    props: { velocity: { kind: 'vec3', default: [0, 0, 8] }, life: { kind: 'number', default: 3.5 } },
    start(ctx) { ctx.state.t = 0; },
    update(ctx, dt) {
      const P = ctx.props;
      ctx.state.t += dt;
      for (let i = 0; i < 3; i++) ctx.transform.position[i] += P.velocity[i] * dt;
      const p = playerPos(ctx.world);
      const pos = v3(ctx.transform.position);
      if (p && pos.distanceTo(p.clone().add(new THREE.Vector3(0, 0.9, 0))) < 0.75 && gameState(ctx.world).playing) { ctx.world.emit('game:hit', { reason: 'Hit!', respawn: false }); ctx.world.destroy(ctx.entity); return; }
      const physics = ctx.world.services.get('physics') as Physics | undefined;
      const hit = physics?.raycast(pos, v3(P.velocity).normalize(), 0.3);
      if (ctx.state.t > P.life || (hit && !ctx.world.hasTag(hit.entity, 'player'))) ctx.world.destroy(ctx.entity);
    },
  });

  /** Rain, snow, dust, embers or drifting mist around the camera. */
  defineScript('Weather', {
    props: { kind: { kind: 'enum', default: 'rain', options: ['rain', 'snow', 'dust', 'embers', 'mist'] }, amount: { kind: 'number', default: 1, min: 0, max: 3 } },
    start(ctx) {
      const r = ctx.get<Renderer>('renderer');
      const kind = ctx.props.kind as string;
      // mist is the fog alone: soft sprites, at any size or height, read as grey blobs in every recording
      if (kind === 'mist') return;
      const n = Math.round((kind === 'rain' ? 2400 : 1400) * ctx.props.amount);
      const R = 22;
      const pos = new Float32Array(n * 3);
      const rnd = rng(17);
      for (let i = 0; i < n; i++) { pos[i * 3] = (rnd() - 0.5) * R * 2; pos[i * 3 + 1] = rnd() * (kind === 'mist' ? 2.5 : 14); pos[i * 3 + 2] = (rnd() - 0.5) * R * 2; }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      const color = { rain: '#9fb4d8', snow: '#ffffff', dust: '#d8c08e', embers: '#ff8a3d', mist: '#dfe6ee' }[kind] ?? '#fff';
      const mat = new THREE.PointsMaterial({ map: softDot(), alphaTest: 0.001, color, size: kind === 'rain' ? 0.06 : kind === 'mist' ? 6 : kind === 'snow' ? 0.12 : 0.08, transparent: true, opacity: kind === 'mist' ? 0.03 : kind === 'rain' ? 0.55 : 0.8, depthWrite: false, blending: kind === 'embers' ? THREE.AdditiveBlending : THREE.NormalBlending, sizeAttenuation: true, fog: true });
      if (kind === 'rain') { mat.size = 0.05; }
      const pts = new THREE.Points(geo, mat);
      pts.frustumCulled = false;
      r.scene.add(pts);
      ctx.state.w = { pts, R, kind, rnd };
    },
    update(ctx, dt) {
      const W = ctx.state.w;
      if (!W) return;
      const cam = ctx.get<Renderer>('renderer').camera;
      const a = W.pts.geometry.attributes.position as THREE.BufferAttribute;
      const fall = { rain: 16, snow: 1.4, dust: 0.3, embers: -0.8, mist: 0.05 }[W.kind as string] ?? 1;
      const drift = W.kind === 'dust' ? 3 : W.kind === 'mist' ? 0.4 : W.kind === 'snow' ? 0.5 : 0.2;
      const t = ctx.world.time;
      for (let i = 0; i < a.count; i++) {
        let x = a.getX(i), y = a.getY(i), z = a.getZ(i);
        y -= fall * dt;
        x += Math.sin(t * 0.7 + i) * drift * dt + (W.kind === 'dust' ? drift * dt : 0);
        // mist hugs the ground (puffs floating at head height read as blurry discs in the recordings)
        const top = W.kind === 'mist' ? 2.5 : 14;
        if (y < 0) y += top;
        if (y > top) y -= top;
        // wrap round the camera
        const cx = cam.position.x, cz = cam.position.z;
        if (x - cx > W.R) x -= W.R * 2; else if (x - cx < -W.R) x += W.R * 2;
        if (z - cz > W.R) z -= W.R * 2; else if (z - cz < -W.R) z += W.R * 2;
        if (W.kind === 'mist') {
          // a 4 m soft sprite right in front of the lens covered a third of the screen: a puff closer than 9 m moves to the far side
          const dx = x - cx, dz = z - cz, d = Math.hypot(dx, dz);
          if (d < 9) { const k = d > 0.01 ? (W.R - 1) / d : 0; x = cx - (d > 0.01 ? dx * k : W.R - 1); z = cz - dz * k; }
        }
        a.setXYZ(i, x, y, z);
      }
      a.needsUpdate = true;
      W.pts.position.y = W.kind === 'mist' ? 0 : Math.max(0, cam.position.y - 7);
    },
    destroy(ctx) { const W = ctx.state.w; if (!W) return; W.pts.removeFromParent(); W.pts.geometry.dispose(); W.pts.material.dispose(); },
  });
}

// ---------------- movement helpers ----------------
function wanderPoint(ctx: ScriptContext, pos: THREE.Vector3): THREE.Vector3 {
  const S = ctx.state;
  if (!S.wp || pos.distanceTo(S.wp) < 0.6 || S.wpT <= 0) {
    const r = S.rng ?? Math.random;
    const range = ctx.props.range ?? 6;
    S.wp = S.home.clone().add(new THREE.Vector3((r() - 0.5) * 2 * range, 0, gameState(ctx.world).layout === 'side' ? 0 : (r() - 0.5) * 2 * range));
    S.wpT = 4 + r() * 3;
  }
  S.wpT -= 1 / 60;
  return S.wp;
}

function moveTowards(ctx: ScriptContext, pos: THREE.Vector3, target: THREE.Vector3, speed: number, dt: number, free: boolean) {
  const S = ctx.state;
  // walkers follow the navmesh when one can be baked (around walls, up ramps, across links); else they steer straight
  if (!free) {
    const via = (ctx.world.services.get('nav') as { steer?: (e: number, p: number[], g: number[]) => THREE.Vector3 | null } | undefined)?.steer?.(ctx.entity, [pos.x, pos.y, pos.z], [target.x, target.y, target.z]);
    if (via) target = via;
  }
  const d = new THREE.Vector3(target.x - pos.x, 0, target.z - pos.z);
  if (gameState(ctx.world).layout === 'side') d.z = -pos.z;
  const l = d.length();
  if (l < 0.15) return;
  d.divideScalar(l);
  if (!free) {
    const physics = ctx.world.services.get('physics') as Physics | undefined;
    const hit = physics?.raycast(pos.clone().add(new THREE.Vector3(0, 0.5, 0)), d, 1.2);
    if (hit && !ctx.world.hasTag(hit.entity, 'player')) d.applyAxisAngle(new THREE.Vector3(0, 1, 0), (S.side ??= 1) * 1.3);
    if (hit && ((S.blockT = (S.blockT ?? 0) + dt) > 1)) { S.side = -(S.side ?? 1); S.blockT = 0; S.wp = null; }
  }
  const step = Math.min(l, speed * dt);
  ctx.transform.position[0] += d.x * step;
  ctx.transform.position[2] += d.z * step;
  S.face = dampAngle(S.face ?? 0, Math.atan2(d.x, d.z), 8, dt);
}

function critter(ctx: ScriptContext, p: THREE.Vector3 | null, dt: number, fleeR: number, speed: number) {
  const pos = v3(ctx.transform.position);
  const S = ctx.state;
  S.rng ??= rng(ctx.entity * 13 + 1);
  let target: THREE.Vector3;
  if (p && fleeR && pos.distanceTo(p) < fleeR) {
    target = pos.clone().add(pos.clone().sub(p).setY(0).normalize().multiplyScalar(3));
    // do not run away for ever: tire near the edge of the home range
    if (target.distanceTo(S.home) > 14) target = S.home.clone();
  } else {
    target = wanderPoint(ctx, pos);
    speed *= 0.5;
  }
  moveTowards(ctx, pos, target, speed, dt, false);
  ctx.transform.rotation[1] = ((S.face ?? 0) * 180) / Math.PI;
}

function applyMove(ctx: ScriptContext, dt: number) {
  const m = ctx.props.move as { distance: number; axis: string; period: number } | null;
  if (!m || !ctx.state.home) return;
  ctx.state.mt = (ctx.state.mt ?? 0) + dt;
  const k = Math.sin((ctx.state.mt / Math.max(0.3, m.period)) * Math.PI * 2) * (m.distance ?? 3);
  const i = m.axis === 'y' ? 1 : m.axis === 'z' ? 2 : 0;
  ctx.transform.position[i] = ctx.state.home.getComponent(i) + k;
}

function shoot(ctx: ScriptContext, from: THREE.Vector3, to: THREE.Vector3) {
  const w = ctx.world;
  const start = from.clone().add(new THREE.Vector3(0, ctx.props.flying ? 1.4 : 1.0, 0));
  const dir = to.clone().add(new THREE.Vector3(0, 0.9, 0)).sub(start).normalize();
  start.addScaledVector(dir, 0.8);
  const e = w.create('Shot');
  w.add(e, Transform, { position: [start.x, start.y, start.z], scale: [0.28, 0.28, 0.28] });
  w.add(e, MeshRenderer, { shape: 'sphere', color: '#1a0a06', emissive: '#ff6b3d', emissiveIntensity: 4, castShadow: false, receiveShadow: false });
  const vel = dir.multiplyScalar(9);
  w.add(e, Script, { name: 'Projectile', props: { velocity: [vel.x, vel.y, vel.z], life: 3.5 } });
  sfx(w, 'click', { volume: 0.25, pitch: 0.6, at: start });
}
