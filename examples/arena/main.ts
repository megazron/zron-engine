// Example: Bug Swarm, a top-down arena survival game in 2D. Bugs pour in from the edges in waves that grow;
// your ship fires at the mouse (or at the nearest bug on touch screens and with ?bot=1). Hearts heal,
// bolts give rapid fire for a while. Score is bugs zapped plus a bonus per wave survived.
import * as THREE from 'three';
import * as Z from '../../src/engine/index';
import { Transform, Sprite, SpriteAnimator, Tilemap, Camera2D, Script, TILE, type Entity } from '../../src/engine/index';

const BOT = new URLSearchParams(location.search).has('bot');
const shell = new Z.GameShell({
  id: 'bug-swarm', title: 'Bug Swarm', tagline: 'Hold the arena. The bugs keep coming.', accent: '#ff6b3d',
  how: '<p><kbd>WASD</kbd> or arrows: fly &nbsp; <b>Mouse</b>: aim (you fire all the time)</p><p>Bugs that touch you cost a heart; you have three. Red hearts heal, blue bolts give rapid fire for 8 seconds. Every wave you clear is worth a bonus.</p><p>On a phone: drag the left half to fly; the ship aims at the nearest bug.</p><p><kbd>Esc</kbd> pauses.</p>',
});
const app = await Z.createApp({
  canvas: document.getElementById('game') as HTMLCanvasElement,
  libPath: '../../zron-libs/',
  render: { toneMapping: 'none', environment: 'room', envIntensity: 0.5, background: '#07090f', shadows: false, msaa: 0, bloom: { enabled: true, strength: 0.7, radius: 0.5, threshold: 0.7 }, ao: { enabled: false, radius: 0.5, intensity: 1 }, grade: { contrast: 1.06, saturation: 1.1, temperature: 0, tint: 0, vignette: 0.3, lift: 0 } },
});
Z.registerBuiltinScripts();
app.physics!.gravity.set(0, 0, 0);
const w = app.world;

// arena: a walled room of metal on a dark floor
const N = 24, M = 15;
const rows = Array.from({ length: M }, (_, r) => Array.from({ length: N }, (_, c) => (r === 0 || r === M - 1 || c === 0 || c === N - 1 ? 'M' : (c === 6 || c === 17) && (r === 4 || r === 10) ? 'M' : (r + c) % 2 ? '.' : ',')).join(''));
const T = Z.tilesFromText(rows, { M: TILE.metal, '.': TILE.dark, ',': TILE.wallBack });
const floor = w.create('Arena');
w.add(floor, Transform, { position: [-N / 2, -M / 2, 0] });
w.add(floor, Tilemap, { tileset: 'proc:tiles-neon', tilesetGrid: [8, 4], width: T.width, height: T.height, data: T.data, solid: [TILE.metal], allSolid: false, order: -10 });

const ship = w.create('Ship');
w.add(ship, Transform, { position: [0, 0, 0] });
w.add(ship, Sprite, { image: 'proc:sprite-ship', sheet: [2, 1], size: [1.45, 1.45], order: 10, glow: 0.3 });
w.add(ship, SpriteAnimator, { clips: Z.SPRITE_SHEETS.ship.clips });
w.add(ship, Script, { name: 'TopDown2D', props: { speed: 7.5, accel: 60, turnToMove: false } });
w.tag(ship, 'player');
const cam = w.create('Camera 2D');
w.add(cam, Transform, {});
w.add(cam, Camera2D, { size: M + 1, follow: '', smoothing: 0 });

// pools: bullets, bugs, pickups, sparks
const pool = (n: number, make: (i: number) => Entity) => Array.from({ length: n }, (_, i) => { const e = make(i); w.setEnabled(e, false); return e; });
const sprite = (name: string, img: string, sheet: number, size: number, order: number, glow = 0, color = '#ffffff') => {
  const e = w.create(name);
  w.add(e, Transform, {});
  w.add(e, Sprite, { image: img, sheet: [sheet, 1], size: [size, size], order, glow, color });
  const clips = Z.SPRITE_SHEETS[img.replace('proc:sprite-', '')]?.clips;
  if (clips && Object.keys(clips).length) w.add(e, SpriteAnimator, { clips });
  return e;
};
const bullets = pool(60, (i) => sprite('Bolt ' + i, 'proc:sprite-spark', 4, 0.45, 8, 2, '#3dfa9a')).map((e) => ({ e, vx: 0, vy: 0, life: 0 }));
const bugs = pool(70, (i) => sprite('Bug ' + i, 'proc:sprite-bug', 2, 1.15, 6)).map((e) => ({ e, hp: 1, speed: 2, alive: false, wob: Math.random() * 6 }));
const pickups = pool(6, (i) => sprite('Pickup ' + i, 'proc:sprite-heart', 2, 0.9, 7, 0.6)).map((e) => ({ e, kind: 'heart' as 'heart' | 'bolt', alive: false }));
const sparks = pool(30, (i) => sprite('Spark ' + i, 'proc:sprite-spark', 4, 0.9, 9, 1.5, '#ff6b3d')).map((e) => ({ e, life: 0 }));

const S = { score: 0, hearts: 3, wave: 0, left: 0, spawnT: 0, fireT: 0, rapid: 0, hurt: 0, time: 0, over: false, toSpawn: 0, waveT: 0 };
const sfx = (k: string, v = 0.4) => app.audio?.synth(k, { volume: v });
const pos = (e: Entity) => w.get(e, Transform)!.position;
const shipBody = (): Z.CharacterBody | undefined => app.scripts.instance(ship)?.state.p?.body;

function startWave() {
  S.wave++;
  S.toSpawn = 6 + S.wave * 4;
  S.left = S.toSpawn;
  S.spawnT = 1.2;
  shell.message(`Wave ${S.wave}`);
  sfx('select', 0.5);
}
function spawnBug() {
  const b = bugs.find((x) => !x.alive);
  if (!b) return;
  const side = Math.floor(Math.random() * 4), t = Math.random() * 2 - 1;
  const x = side < 2 ? (side ? 1 : -1) * (N / 2 - 1.6) : t * (N / 2 - 2), y = side >= 2 ? (side === 2 ? 1 : -1) * (M / 2 - 1.6) : t * (M / 2 - 2);
  const p = pos(b.e); p[0] = x; p[1] = y;
  b.alive = true; b.hp = S.wave > 3 && Math.random() < 0.25 ? 3 : 1; b.speed = 1.8 + Math.min(2.6, S.wave * 0.22) + Math.random() * 0.6;
  w.get(b.e, Sprite)!.size = b.hp > 1 ? [1.75, 1.75] : [1.15, 1.15];
  w.get(b.e, Sprite)!.color = b.hp > 1 ? '#ffc23d' : '#ffffff';
  w.setEnabled(b.e, true);
  S.toSpawn--;
}
function burst(x: number, y: number) {
  const s = sparks.find((q) => q.life <= 0);
  if (!s) return;
  s.life = 0.3; const p = pos(s.e); p[0] = x; p[1] = y;
  w.setEnabled(s.e, true);
}
function reset() {
  Object.assign(S, { score: 0, hearts: 3, wave: 0, left: 0, spawnT: 0, fireT: 0, rapid: 0, hurt: 0, time: 0, over: false, toSpawn: 0, waveT: 0 });
  for (const b of bugs) { b.alive = false; w.setEnabled(b.e, false); }
  for (const b of bullets) { b.life = 0; w.setEnabled(b.e, false); }
  for (const p of pickups) { p.alive = false; w.setEnabled(p.e, false); }
  shipBody()?.teleport(new THREE.Vector3(0, 0.4, 0));
  startWave();
}

const aim = new THREE.Vector2();
app.onFrame.add((dt) => {
  shell.hud([['score', String(S.score)], ['wave', String(S.wave)], ['hearts', '♥'.repeat(Math.max(0, S.hearts))]]);
  if (shell.state !== 'playing' || S.over || dt === 0) return;
  const sp = pos(ship);
  const sx = sp[0], sy = sp[1] + 0.4;
  S.time += dt; S.hurt -= dt; S.rapid -= dt;
  w.get(ship, Sprite)!.opacity = S.hurt > 0 ? (Math.floor(S.time * 14) % 2 ? 0.3 : 1) : 1;
  // aim: mouse on a desktop, nearest bug on touch and for the bot
  const live = bugs.filter((b) => b.alive);
  const near = live.reduce<typeof live[0] | null>((a, b) => (!a || Math.hypot(pos(b.e)[0] - sx, pos(b.e)[1] - sy) < Math.hypot(pos(a.e)[0] - sx, pos(a.e)[1] - sy) ? b : a), null);
  if (BOT || app.input.lastDevice === 'touch' || app.input.lastDevice === 'gamepad') { if (near) aim.set(pos(near.e)[0] - sx, pos(near.e)[1] - sy); }
  else {
    const r = app.renderer.canvas.getBoundingClientRect();
    const m = Z.screenToWorld2D(app.camera2d.camera, ((app.input.mouse.x - r.left) / r.width) * 2 - 1, -((app.input.mouse.y - r.top) / r.height) * 2 + 1);
    aim.set(m.x - sx, m.y - sy);
  }
  if (aim.lengthSq() > 0.01) w.get(ship, Transform)!.rotation[2] = (Math.atan2(-aim.x, aim.y) * 180) / Math.PI;
  // fire
  S.fireT -= dt;
  if (S.fireT <= 0 && aim.lengthSq() > 0.01) {
    S.fireT = S.rapid > 0 ? 0.07 : 0.2;
    const b = bullets.find((q) => q.life <= 0);
    if (b) { const d = aim.clone().normalize(); b.vx = d.x * 18; b.vy = d.y * 18; b.life = 0.9; const p = pos(b.e); p[0] = sx + d.x * 0.6; p[1] = sy + d.y * 0.6; w.setEnabled(b.e, true); sfx('zap', 0.12); }
  }
  for (const b of bullets) {
    if (b.life <= 0) continue;
    b.life -= dt;
    const p = pos(b.e); p[0] += b.vx * dt; p[1] += b.vy * dt;
    if (Math.abs(p[0]) > N / 2 - 1 || Math.abs(p[1]) > M / 2 - 1) b.life = 0;
    for (const g of live) {
      if (!g.alive) continue;
      const q = pos(g.e);
      if (Math.hypot(q[0] - p[0], q[1] - p[1]) < (g.hp > 1 ? 0.9 : 0.62)) {
        b.life = 0;
        if (--g.hp <= 0) { g.alive = false; w.setEnabled(g.e, false); S.score += 10; S.left--; burst(q[0], q[1]); sfx('boom', 0.25); if (Math.random() < 0.06) dropPickup(q[0], q[1]); }
        else sfx('hit', 0.2);
        break;
      }
    }
    if (b.life <= 0) w.setEnabled(b.e, false);
  }
  for (const s of sparks) if (s.life > 0) { s.life -= dt; if (s.life <= 0) w.setEnabled(s.e, false); }
  // bugs chase, wobble, and push apart a little
  for (const g of live) {
    if (!g.alive) continue;
    const q = pos(g.e);
    g.wob += dt * 5;
    const dx = sx - q[0], dy = sy - q[1], d = Math.hypot(dx, dy) || 1;
    let vx = (dx / d) * g.speed + Math.cos(g.wob) * 0.6, vy = (dy / d) * g.speed + Math.sin(g.wob) * 0.6;
    for (const o of live) { if (o === g || !o.alive) continue; const r = pos(o.e), ex = q[0] - r[0], ey = q[1] - r[1], l = Math.hypot(ex, ey); if (l < 1.0 && l > 0.01) { vx += (ex / l) * 2; vy += (ey / l) * 2; } }
    q[0] = Math.max(-N / 2 + 1.4, Math.min(N / 2 - 1.4, q[0] + vx * dt)); q[1] = Math.max(-M / 2 + 1.4, Math.min(M / 2 - 1.4, q[1] + vy * dt));
    w.get(g.e, Transform)!.rotation[2] = (Math.atan2(-vx, vy) * 180) / Math.PI;
    if (d < (g.hp > 1 ? 1.1 : 0.8) && S.hurt <= 0) {
      S.hearts--; S.hurt = 1.4; sfx('hit', 0.6); shell.message(S.hearts > 0 ? 'Hit!' : '');
      if (S.hearts <= 0) { S.over = true; sfx('lose', 0.6); shell.over(false, S.score, `You held out to wave ${S.wave} (${Z.formatTime(S.time)}).`); return; }
    }
  }
  for (const p of pickups) {
    if (!p.alive) continue;
    const q = pos(p.e);
    if (Math.hypot(q[0] - sx, q[1] - sy) < 0.95) {
      p.alive = false; w.setEnabled(p.e, false); sfx('pickup', 0.4);
      if (p.kind === 'heart') { S.hearts = Math.min(5, S.hearts + 1); shell.message('+1 heart'); } else { S.rapid = 8; shell.message('Rapid fire!'); }
    }
  }
  // waves
  if (S.toSpawn > 0) { S.spawnT -= dt; if (S.spawnT <= 0) { spawnBug(); S.spawnT = Math.max(0.18, 0.9 - S.wave * 0.06); } }
  else if (S.left <= 0) { S.waveT += dt; if (S.waveT > 1.6) { S.waveT = 0; S.score += S.wave * 50; shell.message(`Wave ${S.wave} cleared  +${S.wave * 50}`); startWave(); } }
  if (BOT) bot(sx, sy, live);
});

function dropPickup(x: number, y: number) {
  const p = pickups.find((q) => !q.alive);
  if (!p) return;
  p.alive = true; p.kind = Math.random() < 0.5 ? 'heart' : 'bolt';
  const s = w.get(p.e, Sprite)!;
  s.image = p.kind === 'heart' ? 'proc:sprite-heart' : 'proc:sprite-bolt'; s.sheet = [p.kind === 'heart' ? 2 : 1, 1];
  const q = pos(p.e); q[0] = x; q[1] = y;
  w.setEnabled(p.e, true);
}

// the bot keeps its distance: away from close bugs, towards the middle, towards pickups
function bot(sx: number, sy: number, live: { e: Entity; alive: boolean }[]) {
  const ctx = app.scripts.instance(ship);
  if (!ctx) return;
  const d: Z.Drive2D = ctx.state.drive ?? (ctx.state.drive = { x: 0, y: 0, jump: false, held: false });
  let vx = -sx * 0.08, vy = -sy * 0.08;
  for (const g of live) { if (!g.alive) continue; const q = pos(g.e), ex = sx - q[0], ey = sy - q[1], l = Math.hypot(ex, ey); if (l < 5) { vx += (ex / l) * (5 - l); vy += (ey / l) * (5 - l); } }
  for (const p of pickups) if (p.alive) { const q = pos(p.e); vx += (q[0] - sx) * 0.3; vy += (q[1] - sy) * 0.3; }
  const l = Math.hypot(vx, vy);
  d.x = l > 0.2 ? vx / l : 0; d.y = l > 0.2 ? vy / l : 0;
}

await app.assets.preload(['proc:tiles-neon', 'proc:sprite-ship', 'proc:sprite-bug', 'proc:sprite-spark', 'proc:sprite-heart', 'proc:sprite-bolt']);
app.frame(performance.now());
await app.prewarm();
Z.addTouchControls(app.input, document.getElementById('stage')!, []);
shell.onPause = (on) => (app.timeScale = on ? 0 : 1);
shell.onRestart = () => reset();
shell.onStart = () => { app.audio?.unlock(); reset(); };
app.resetClock();
app.start();
shell.menu();
(window as any).__zron = { ready: true, app, shell, state: S };
