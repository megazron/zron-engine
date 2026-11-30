// Example: Pixel Run, a 2D platformer. Tilemap level from text, a sprite hero on the Platformer2D mover,
// coins, slimes you can stomp, spikes, pushable crates (2D physics), checkpoints, a flag, lives, a timer,
// high scores, pause, touch controls and synthesised sound. `?bot=1` lets a simple bot play (recordings).
import * as THREE from 'three';
import * as Z from '../../src/engine/index';
import { Transform, Sprite, SpriteAnimator, Tilemap, Camera2D, RigidBody, Collider, Script, TILE, type Entity } from '../../src/engine/index';

const params = new URLSearchParams(location.search);
const BOT = params.has('bot');
const shell = new Z.GameShell({
  id: 'pixel-run', title: 'Pixel Run', tagline: 'Run, jump, stomp. Grab the coins and reach the flag.', accent: '#3dfa9a',
  how: '<p><kbd>A</kbd><kbd>D</kbd> or arrows: run &nbsp; <kbd>Space</kbd> / <kbd>W</kbd>: jump (hold to jump higher)</p><p>Land on slimes to squash them. Spikes and falling cost a life. Banners save your place. Coins are 100, slimes 200, and time left at the flag is a bonus.</p><p>On a phone: left half of the screen moves, the Jump button jumps.</p><p><kbd>Esc</kbd> pauses.</p>',
});

const app = await Z.createApp({
  canvas: document.getElementById('game') as HTMLCanvasElement,
  libPath: '../../zron-libs/',
  render: { toneMapping: 'none', exposure: 1, environment: 'room', envIntensity: 0.6, background: '#79c3ee', bloom: { enabled: true, strength: 0.35, radius: 0.4, threshold: 0.92 }, ao: { enabled: false, radius: 0.5, intensity: 1 }, shadows: false, msaa: 0, grade: { contrast: 1.04, saturation: 1.08, temperature: 0, tint: 0, vignette: 0.18, lift: 0 } } as any,
});
Z.registerBuiltinScripts();
app.physics!.gravity.y = -40;
const w = app.world;
shell.progress(0.3);

// ---------------------------------------------------------------- level from text
// # ground   = grass top   < > grass edges   S stone   B brick   P plank   ^ spikes   f flowers   b bush
// o coin   s slime   k crate (physics)   C checkpoint   F flag   @ start
const ROWS = [
  '',
  '',
  '                                                                   o o o',
  '                                    o o o                         <=====>                                   o o o',
  '                                   <=====>                                          o   o                  <=====>',
  '                                                       o o                         SSS SSS',
  '                        o o         s                 <===>                                                          o o F',
  '    o o o              <===>       <=====>                    BBBBB                    s           o o o            <===>  SS',
  '  <=======>      o                                  C                               <=====>       <=====>      C           SS',
  '               o   o                         <=========>     k      <=========>                                    SS      SS',
  '  @     b                f   s        k     #############  k k  b  ###########    ^^^^  f     s     b   f  k   ###########SS  f',
  '<==============>   <================>  <====#############=========###########=============================================SS====>',
  '################   ##################  ##################################################################################SS#####',
  '################   ##################  ########################################################################################',
];
const LEGEND: Record<string, number> = { '#': TILE.ground, '=': TILE.top, '<': TILE.topLeft, '>': TILE.topRight, S: TILE.stone, B: TILE.brick, P: TILE.plank, '^': TILE.spikes, f: TILE.flowers, b: TILE.bush };
const SOLID: number[] = [TILE.ground, TILE.top, TILE.topLeft, TILE.topRight, TILE.stone, TILE.brick, TILE.plank, TILE.dark, TILE.moss, TILE.crate, TILE.metal, TILE.ice];
const T = Z.tilesFromText(ROWS, LEGEND);
const H = T.height;
const cellPos = (c: number, r: number): [number, number] => [c + 0.5, H - r - 0.5];
const marks: { ch: string; x: number; y: number }[] = [];
ROWS.forEach((row, r) => [...row].forEach((ch, c) => { if ('oskCF@'.includes(ch)) { const [x, y] = cellPos(c, r); marks.push({ ch, x, y }); } }));

const level = w.create('Level');
w.add(level, Transform, {});
w.add(level, Tilemap, { tileset: 'proc:tiles-meadow', tilesetGrid: [8, 4], tileSize: 1, width: T.width, height: T.height, data: T.data, solid: SOLID, allSolid: false, order: -5 });

// far layers: hills and clouds that scroll slower than the level (parallax)
const far = w.create('Hills (far)');
const hillRows = Array.from({ length: 6 }, (_, r) => (r < 3 ? '' : Array.from({ length: 70 }, (_, c) => (r === 3 ? (c % 9 === 2 ? '(' : c % 9 === 3 ? 'H' : c % 9 === 4 ? ')' : ' ') : 'H')).join('')));
const hillT = Z.tilesFromText(hillRows, { '(': TILE.hillL, H: TILE.hill, ')': TILE.hillR });
w.add(far, Transform, { position: [-10, -1, -20], scale: [2, 2, 1] });
w.add(far, Tilemap, { tileset: 'proc:tiles-meadow', tilesetGrid: [8, 4], width: hillT.width, height: hillT.height, data: hillT.data, allSolid: false, solid: [], order: -40, color: '#a9d8c8', opacity: 0.55 });
const clouds = w.create('Clouds');
const cloudT = Z.tilesFromText(Array.from({ length: 4 }, (_, r) => Array.from({ length: 80 }, (_, c) => ((c * 7 + r * 13) % 23 === 0 ? 'c' : ' ')).join('')), { c: TILE.cloud });
w.add(clouds, Transform, { position: [-10, 9, -30], scale: [2, 2, 1] });
w.add(clouds, Tilemap, { tileset: 'proc:tiles-meadow', tilesetGrid: [8, 4], width: cloudT.width, height: cloudT.height, data: cloudT.data, allSolid: false, solid: [], order: -50, opacity: 0.85 });

// ---------------------------------------------------------------- things
const start = marks.find((m) => m.ch === '@')!;
const player = w.create('Hero');
w.add(player, Transform, { position: [start.x, start.y - 0.5, 0] });
w.add(player, Sprite, { image: 'proc:sprite-hero', sheet: [8, 1], size: [1.1, 1.1], order: 10 });
w.add(player, SpriteAnimator, { clips: Z.SPRITE_SHEETS.hero.clips });
w.add(player, Script, { name: 'Platformer2D', props: {} });
w.tag(player, 'player');

const cam = w.create('Camera 2D');
w.add(cam, Transform, { position: [start.x, start.y, 0] });
w.add(cam, Camera2D, { size: 11, follow: 'player', bounds: [0, 0, T.width, T.height + 2], smoothing: 7, lookAhead: 2.2, deadzone: [0.6, 1.2] });

interface Coin { e: Entity; taken: boolean }
interface Slime { e: Entity; x0: number; x1: number; dir: number; dead: number; home: [number, number] }
const coins: Coin[] = [], slimes: Slime[] = [], crates: { e: Entity; home: [number, number] }[] = [], checkpoints: { e: Entity; x: number; y: number; on: boolean }[] = [];
let flag: { x: number; y: number } = { x: 0, y: 0 };
const solidAt = (x: number, y: number) => { const c = Math.floor(x), r = H - 1 - Math.floor(y); const t = T.data[r * T.width + c]; return t !== undefined && SOLID.includes(t); };
for (const m of marks) {
  if (m.ch === 'o') {
    const e = w.create('Coin');
    w.add(e, Transform, { position: [m.x, m.y, 0] });
    w.add(e, Sprite, { image: 'proc:sprite-coin', sheet: [6, 1], size: [0.7, 0.7], order: 5, glow: 0.4 });
    w.add(e, SpriteAnimator, { clips: Z.SPRITE_SHEETS.coin.clips });
    coins.push({ e, taken: false });
  } else if (m.ch === 's') {
    const e = w.create('Slime');
    w.add(e, Transform, { position: [m.x, m.y - 0.15, 0] });
    w.add(e, Sprite, { image: 'proc:sprite-slime', sheet: [4, 1], size: [0.9, 0.9], order: 6 });
    w.add(e, SpriteAnimator, { clips: Z.SPRITE_SHEETS.slime.clips });
    // patrol between the walls or edges on either side
    let x0 = m.x, x1 = m.x;
    while (x0 > 1 && !solidAt(x0 - 1, m.y) && solidAt(x0 - 1, m.y - 1)) x0--;
    while (x1 < T.width - 1 && !solidAt(x1 + 1, m.y) && solidAt(x1 + 1, m.y - 1)) x1++;
    slimes.push({ e, x0: x0 - 0.2, x1: x1 + 0.2, dir: 1, dead: 0, home: [m.x, m.y - 0.15] });
  } else if (m.ch === 'k') {
    const e = w.create('Crate');
    w.add(e, Transform, { position: [m.x, m.y, 0] });
    w.add(e, Sprite, { image: 'proc:sprite-crate', size: [0.96, 0.96], order: 4 });
    w.add(e, RigidBody, { type: 'dynamic', plane2d: true, mass: 3, linearDamping: 0.3 });
    w.add(e, Collider, { shape: 'box', size: [0.96, 0.96, 1], friction: 0.6 });
    crates.push({ e, home: [m.x, m.y] });
  } else if (m.ch === 'C') {
    const e = w.create('Checkpoint');
    w.add(e, Transform, { position: [m.x, m.y, 0] });
    w.add(e, Sprite, { image: 'proc:sprite-flag', sheet: [2, 1], size: [1, 1], order: 3, color: '#8a929e' });
    checkpoints.push({ e, x: m.x, y: m.y, on: false });
  } else if (m.ch === 'F') {
    flag = { x: m.x, y: m.y };
    const e = w.create('Flag');
    w.add(e, Transform, { position: [m.x, m.y + 0.5, 0] });
    w.add(e, Sprite, { image: 'proc:sprite-flag', sheet: [2, 1], size: [2, 2], order: 3, glow: 0.3 });
    w.add(e, SpriteAnimator, { clips: Z.SPRITE_SHEETS.flag.clips });
  }
}

// ---------------------------------------------------------------- rules
const S = { score: 0, lives: 3, time: 0, coins: 0, spawn: new THREE.Vector3(start.x, start.y, 0), hurt: 0, over: false };
const ctxOf = () => app.scripts.instance(player);
const body = (): Z.CharacterBody | undefined => ctxOf()?.state.p?.body;
const sfx = (k: string, v = 0.5) => app.audio?.synth(k, { volume: v });
w.on('2d:jump', () => sfx('jump', 0.35));
w.on('2d:land', () => sfx('step', 0.25));

function respawn(hard: boolean) {
  const b = body();
  if (!b) return;
  b.teleport(S.spawn.clone().add(new THREE.Vector3(0, 0.6, 0)));
  S.hurt = 1.2;
  if (hard) for (const c of crates) { app.physics!.setVelocity(c.e, { x: 0, y: 0, z: 0 }); const tf = w.get(c.e, Transform)!; tf.position[0] = c.home[0]; tf.position[1] = c.home[1]; tf.rotation[2] = 0; w.changed(c.e, Transform); }
}
function hurt(why: string) {
  if (S.hurt > 0 || S.over) return;
  S.lives--;
  sfx('hit', 0.6);
  if (S.lives <= 0) { end(false); return; }
  shell.message(why + `  (${S.lives} left)`);
  respawn(false);
}
function end(won: boolean) {
  S.over = true;
  const bonus = won ? Math.max(0, Math.round((180 - S.time) * 10)) : 0;
  S.score += bonus;
  sfx(won ? 'win' : 'lose', 0.6);
  shell.over(won, S.score, won ? `${S.coins} coins, time ${Z.formatTime(S.time)}, bonus ${bonus}` : 'Out of lives.');
}
function reset() {
  Object.assign(S, { score: 0, lives: 3, time: 0, coins: 0, hurt: 0, over: false });
  S.spawn.set(start.x, start.y, 0);
  for (const c of coins) { c.taken = false; w.setEnabled(c.e, true); }
  for (const s of slimes) { s.dead = 0; w.setEnabled(s.e, true); const tf = w.get(s.e, Transform)!; tf.position[0] = s.home[0]; tf.position[1] = s.home[1]; }
  for (const c of checkpoints) { c.on = false; w.get(c.e, Sprite)!.color = '#8a929e'; if (w.has(c.e, SpriteAnimator)) w.remove(c.e, SpriteAnimator); }
  respawn(true);
}

app.onFrame.add((dt) => {
  // parallax: the far layers follow the camera part of the way, so they seem far behind the level
  const c = app.camera2d.centre();
  const fp = w.get(far, Transform)!.position, cp = w.get(clouds, Transform)!.position;
  fp[0] = c.x * 0.6 - 30; fp[1] = c.y * 0.7 - 3;
  cp[0] = c.x * 0.8 - 40; cp[1] = c.y * 0.85 + 6;
  if (shell.state !== 'playing' || S.over) { shell.hud([['score', String(S.score)], ['lives', '♥'.repeat(Math.max(0, S.lives))]]); return; }
  const b = body();
  if (!b) return;
  S.time += dt;
  S.hurt -= dt;
  const p = b.position;
  // flicker while invulnerable
  const ps = w.get(player, Sprite)!;
  ps.opacity = S.hurt > 0 ? (Math.floor(S.time * 14) % 2 ? 0.35 : 1) : 1;
  for (const c of coins) {
    if (c.taken) continue;
    const t = w.get(c.e, Transform)!.position;
    if (Math.abs(t[0] - p.x) < 0.7 && Math.abs(t[1] - p.y) < 0.9) { c.taken = true; w.setEnabled(c.e, false); S.score += 100; S.coins++; sfx('pickup', 0.35); }
  }
  for (const s of slimes) {
    const tf = w.get(s.e, Transform)!;
    if (s.dead > 0) { s.dead -= dt; w.get(s.e, Sprite)!.size = [0.9, 0.9 * Math.max(0.1, s.dead / 0.4)]; if (s.dead <= 0) w.setEnabled(s.e, false); continue; }
    if (!w.isEnabled(s.e)) continue;
    tf.position[0] += s.dir * 1.6 * dt;
    if (tf.position[0] > s.x1) s.dir = -1;
    if (tf.position[0] < s.x0) s.dir = 1;
    w.get(s.e, Sprite)!.flipX = s.dir < 0;
    const dx = tf.position[0] - p.x, dy = p.y - 0.4 - tf.position[1];
    if (Math.abs(dx) < 0.75 && dy > -0.5 && dy < 0.8) {
      if (b.velocity.y < -1 && dy > 0.05) { s.dead = 0.4; S.score += 200; b.velocity.y = 11; sfx('bounce', 0.6); }
      else hurt('Ouch, a slime!');
    }
  }
  // spikes: the tile the feet are in
  { const c = Math.floor(p.x), r = H - 1 - Math.floor(p.y - 0.5); if (T.data[r * T.width + c] === TILE.spikes) hurt('Spikes!'); }
  if (p.y < -3) hurt('You fell!');
  for (const c of checkpoints) if (!c.on && Math.abs(c.x - p.x) < 0.8 && Math.abs(c.y - p.y) < 1.4) { c.on = true; S.spawn.set(c.x, c.y, 0); w.get(c.e, Sprite)!.color = '#ffffff'; w.add(c.e, SpriteAnimator, { clips: Z.SPRITE_SHEETS.flag.clips }); sfx('chime', 0.5); shell.message('Checkpoint'); }
  if (Math.abs(flag.x - p.x) < 1 && Math.abs(flag.y - p.y) < 2) end(true);
  shell.hud([['score', String(S.score)], ['coins', `${S.coins}/${coins.length}`], ['lives', '♥'.repeat(Math.max(0, S.lives))], ['time', Z.formatTime(S.time)]]);
  if (BOT) botDrive(p, b);
});

// a simple bot for recordings and the smoke test: run right, jump at gaps, walls, spikes and slimes
function botDrive(p: THREE.Vector3, b: Z.CharacterBody) {
  const ctx = ctxOf();
  if (!ctx) return;
  const d: Z.Drive2D = ctx.state.drive ?? (ctx.state.drive = { x: 1, y: 0, jump: false, held: false });
  d.x = 1;
  const foot = p.y - 0.5;
  const gap = !solidAt(p.x + 1.2, foot - 0.5) && !solidAt(p.x + 2.2, foot - 0.5);
  const tileWall = solidAt(p.x + 0.9, foot + 0.4) || solidAt(p.x + 0.9, foot + 1.2);
  // crates are physics bodies, not tiles: the bot used to stand against a stack of them for the rest of the run
  const crateWall = crates.some((c) => { const t = w.get(c.e, Transform)!.position; return t[0] - p.x > 0.3 && t[0] - p.x < 1.4 && t[1] > foot - 0.2 && t[1] < foot + 1.6; });
  // and if it has not moved right for a second, it jumps anyway
  const st = ctx.state.stuck ?? (ctx.state.stuck = { x: p.x, t: 0 });
  if (p.x > st.x + 0.3) { st.x = p.x; st.t = 0; } else st.t += 1 / 60;
  const wall = tileWall || crateWall || st.t > 1;
  if (st.t > 1 && b.grounded) st.t = 0.5;
  const r = H - 1 - Math.floor(foot - 0.5);
  // jump at the last moment before a strip of spikes, so the whole jump clears it (jumping two tiles early landed in it)
  const spikes = [0.9, 1.3].some((k) => T.data[(H - 1 - Math.floor(foot + 0.2)) * T.width + Math.floor(p.x + k)] === TILE.spikes || T.data[r * T.width + Math.floor(p.x + k)] === TILE.spikes);
  const slime = slimes.some((s) => w.isEnabled(s.e) && s.dead <= 0 && (() => { const t = w.get(s.e, Transform)!.position; return t[0] - p.x > 0.4 && t[0] - p.x < 2.4 && Math.abs(t[1] - foot) < 1; })());
  if (b.grounded && (gap || wall || spikes || slime)) d.jump = true;
  // hold jump through the whole rise: releasing it on the first step (still grounded) cut every jump to a short hop
  d.held = d.jump || (!b.grounded && b.velocity.y > 0);
}

// ---------------------------------------------------------------- go
await app.assets.preload(['proc:tiles-meadow', 'proc:sprite-hero', 'proc:sprite-coin', 'proc:sprite-slime', 'proc:sprite-crate', 'proc:sprite-flag']);
shell.progress(0.8);
app.frame(performance.now());
await app.prewarm();
Z.addTouchControls(app.input, document.getElementById('stage')!, [{ name: 'jump', label: 'Jump' }]);
shell.onPause = (on) => (app.timeScale = on ? 0 : 1);
shell.onRestart = () => reset();
shell.onStart = () => { app.audio?.unlock(); reset(); };
app.timeScale = 1;
app.resetClock();
app.start();
shell.menu();
(window as any).__zron = { ready: true, app, shell, state: S };
