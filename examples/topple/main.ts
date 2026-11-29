// Example: Topple, a 2D physics puzzle. Drag back from the launcher and let go to fling a ball; knock every
// glowing orb off its tower with as few shots as you can. Crates, planks and orbs are real 2D rigid bodies
// (Rapier, held to the XY plane), so towers lean, slide and fall the way they should. Three levels.
import * as THREE from 'three';
import * as Z from '../../src/engine/index';
import { Transform, Sprite, Tilemap, Camera2D, RigidBody, Collider, TILE, type Entity } from '../../src/engine/index';

const BOT = new URLSearchParams(location.search).has('bot');
const shell = new Z.GameShell({
  id: 'topple', title: 'Topple', tagline: 'Fling the ball. Knock every orb down.', accent: '#2bb8ff',
  how: '<p><b>Drag back</b> from the launcher (mouse or finger) and let go to fling the ball. The further you pull, the harder it goes.</p><p>An orb is down when it falls below its tower. Clear all orbs to finish the level. Shots you do not use are worth 500 each.</p><p><kbd>R</kbd> restarts the level. <kbd>Esc</kbd> pauses.</p>',
});
const app = await Z.createApp({
  canvas: document.getElementById('game') as HTMLCanvasElement,
  libPath: '../../zron-libs/',
  render: { toneMapping: 'none', environment: 'room', envIntensity: 0.5, background: '#1a2238', shadows: false, msaa: 0, bloom: { enabled: true, strength: 0.6, radius: 0.5, threshold: 0.75 }, ao: { enabled: false, radius: 0.5, intensity: 1 }, grade: { contrast: 1.05, saturation: 1.1, temperature: 0, tint: 0, vignette: 0.25, lift: 0 } },
});
Z.registerBuiltinScripts();
app.physics!.gravity.set(0, -14, 0);
const w = app.world;

// the ground and the launcher ledge
const G = Z.tilesFromText([
  '                                        ',
  '                                        ',
  '##                                      ',
  '##                                      ',
  '======================================== ',
  '########################################',
], { '#': TILE.stone, '=': TILE.top });
const ground = w.create('Ground');
w.add(ground, Transform, { position: [-2, -3.5, 0] });
w.add(ground, Tilemap, { tileset: 'proc:tiles-castle', tilesetGrid: [8, 4], width: G.width, height: G.height, data: G.data, allSolid: true, order: -10, friction: 0.9 });
const cam = w.create('Camera 2D');
w.add(cam, Transform, { position: [11.5, 2, 0] });
w.add(cam, Camera2D, { size: 15, smoothing: 0 });
// a castle hall behind the towers: dim back wall with lit windows, drawn behind everything
const back = Z.tilesFromText(Array.from({ length: 9 }, (_, r) => Array.from({ length: 22 }, (_, c) => (r % 4 === 1 && c % 5 === 2 ? 'W' : 'w')).join('')), { w: TILE.wallBack, W: TILE.window });
const hall = w.create('Hall');
w.add(hall, Transform, { position: [-4, -1.5, -5], scale: [2, 2, 1] });
w.add(hall, Tilemap, { tileset: 'proc:tiles-castle', tilesetGrid: [8, 4], width: back.width, height: back.height, data: back.data, allSolid: false, solid: [], order: -30, color: '#8a90a8' });
const LAUNCH = new THREE.Vector2(-1, 1.4);
const FLOOR = -1.5; // world y of the ground surface

type Piece = { e: Entity; kind: 'crate' | 'plank' | 'orb' | 'pillar' };
// a level is a list of pieces: [kind, x, y, rotation]
const LEVELS: [Piece['kind'], number, number, number?][][] = [
  [['crate', 18, -1], ['crate', 18, 0], ['crate', 18, 1], ['orb', 18, 1.9], ['crate', 22, -1], ['crate', 22, 0], ['orb', 22, 0.9]],
  [['pillar', 17, -0.5], ['pillar', 20, -0.5], ['plank', 18.5, 0.7], ['orb', 18.5, 1.3], ['orb', 17.2, 1.3], ['crate', 24, -1], ['crate', 25, -1], ['crate', 24.5, 0], ['orb', 24.5, 0.9]],
  [['pillar', 16, -0.5], ['pillar', 19, -0.5], ['plank', 17.5, 0.7], ['pillar', 16.5, 1.9], ['pillar', 18.5, 1.9], ['plank', 17.5, 3.1], ['orb', 17.5, 3.7], ['orb', 17.5, 1.3], ['crate', 23, -1], ['crate', 23, 0], ['crate', 23, 1], ['crate', 23, 2], ['orb', 23, 2.9]],
];
const SHOTS = [3, 4, 5];
let pieces: Piece[] = [];
const ball = w.create('Ball');
w.add(ball, Transform, { position: [LAUNCH.x, LAUNCH.y, 0] });
w.add(ball, Sprite, { image: 'proc:sprite-ball', size: [0.7, 0.7], order: 8, glow: 0.2 });
const dots = Array.from({ length: 12 }, (_, i) => { const e = w.create('Aim ' + i); w.add(e, Transform, {}); w.add(e, Sprite, { image: 'proc:sprite-spark', sheet: [4, 1], size: [0.22, 0.22], order: 9, color: '#bfeaff', opacity: 0.8 }); w.setEnabled(e, false); return e; });

function addPiece(kind: Piece['kind'], x: number, y: number, rot = 0) {
  const e = w.create(kind);
  const size = kind === 'plank' ? [4.2, 0.4] : kind === 'pillar' ? [0.5, 2] : kind === 'orb' ? [0.8, 0.8] : [1, 1];
  w.add(e, Transform, { position: [x, y, 0], rotation: [0, 0, rot] });
  w.add(e, Sprite, { image: kind === 'orb' ? 'proc:sprite-gem' : kind === 'crate' ? 'proc:sprite-crate' : 'proc:sprite-plank', sheet: [kind === 'orb' ? 4 : 1, 1], size: kind === 'pillar' ? [2, 0.5] : size as [number, number], order: kind === 'orb' ? 6 : 4, glow: kind === 'orb' ? 0.8 : 0 });
  if (kind === 'pillar') w.get(e, Transform)!.rotation[2] = 90;
  w.add(e, RigidBody, { type: 'dynamic', plane2d: true, mass: kind === 'orb' ? 0.5 : kind === 'crate' ? 1.2 : 0.8, linearDamping: 0.05, angularDamping: 0.2 });
  if (kind === 'orb') w.add(e, Collider, { shape: 'sphere', radius: 0.38, friction: 0.5, restitution: 0.2 });
  else w.add(e, Collider, { shape: 'box', size: kind === 'pillar' ? [2, 0.5, 1] : [size[0], size[1], 1], friction: 0.8 });
  pieces.push({ e, kind });
}

const S = { level: 0, shots: 0, score: 0, state: 'aim' as 'aim' | 'flying' | 'settle' | 'between', t: 0, over: false };
const sfx = (k: string, v = 0.4) => app.audio?.synth(k, { volume: v });
function loadLevel(i: number) {
  for (const p of pieces) w.destroy(p.e);
  pieces = [];
  for (const [k, x, y, r] of LEVELS[i]) addPiece(k, x, y + 0.02, r);
  S.level = i; S.shots = SHOTS[i]; S.state = 'aim'; S.t = 0;
  resetBall();
  shell.message(`Level ${i + 1}: ${LEVELS[i].filter((p) => p[0] === 'orb').length} orbs, ${S.shots} shots`, 2.2);
}
function resetBall() {
  if (w.has(ball, RigidBody)) { w.remove(ball, RigidBody); w.remove(ball, Collider); }
  const t = w.get(ball, Transform)!; t.position[0] = LAUNCH.x; t.position[1] = LAUNCH.y; t.rotation[2] = 0;
  S.state = 'aim';
}
function fire(vx: number, vy: number) {
  if (S.state !== 'aim' || S.shots <= 0) return;
  w.add(ball, RigidBody, { type: 'dynamic', plane2d: true, mass: 2.2, ccd: true, linearDamping: 0.02 });
  w.add(ball, Collider, { shape: 'sphere', radius: 0.34, friction: 0.4, restitution: 0.35 });
  pending = { x: vx, y: vy, z: 0 }; // the body is made on the next physics step
  S.shots--; S.state = 'flying'; S.t = 0;
  sfx('zap', 0.4);
}
let pending: { x: number; y: number; z: number } | null = null;
// an orb counts as toppled once it is down on the floor (or out of the hall); toppled orbs dim
const standing = (p: Piece) => { const q = w.get(p.e, Transform)!.position; return q[1] > FLOOR + 0.6 && Math.abs(q[0] - 20) < 14; };
const orbsLeft = () => pieces.filter((p) => p.kind === 'orb' && standing(p)).length;
function dimFallen() {
  for (const p of pieces) if (p.kind === 'orb' && !standing(p)) { const sp = w.get(p.e, Sprite); if (sp && sp.opacity > 0.4) { sp.opacity = 0.35; sp.glow = 0; } }
}

// aiming: drag back from the ball
let drag: THREE.Vector2 | null = null;
const toWorld = (cx: number, cy: number) => { const r = app.renderer.canvas.getBoundingClientRect(); return Z.screenToWorld2D(app.camera2d.camera, ((cx - r.left) / r.width) * 2 - 1, -((cy - r.top) / r.height) * 2 + 1); };
const pull = (): THREE.Vector2 | null => { if (!drag) return null; const v = LAUNCH.clone().sub(drag); const l = Math.min(4, v.length()); return l < 0.3 ? null : v.setLength(l * 5.2); };
const canvas = app.renderer.canvas;
canvas.addEventListener('pointerdown', (e) => { if (shell.state === 'playing' && S.state === 'aim') { drag = toWorld(e.clientX, e.clientY); canvas.setPointerCapture(e.pointerId); } });
canvas.addEventListener('pointermove', (e) => { if (drag) drag = toWorld(e.clientX, e.clientY); });
canvas.addEventListener('pointerup', () => { const v = pull(); drag = null; if (v && shell.state === 'playing') fire(v.x, v.y); });
window.addEventListener('keydown', (e) => { if (e.code === 'KeyR' && shell.state === 'playing') loadLevel(S.level); });

app.onFrame.add((dt) => {
  shell.hud([['level', `${S.level + 1}/${LEVELS.length}`], ['shots', '●'.repeat(Math.max(0, S.shots)) || '0'], ['orbs', String(orbsLeft())], ['score', String(S.score)]]);
  if (shell.state !== 'playing' || S.over || dt === 0) { for (const d of dots) w.setEnabled(d, false); return; }
  S.t += dt;
  dimFallen();
  if (pending && app.physics!.body(ball)) { app.physics!.setVelocity(ball, pending); pending = null; }
  // the aim line: where the ball would go (no drag shown: simple ballistic dots)
  const v = S.state === 'aim' ? pull() : null;
  dots.forEach((d, i) => {
    w.setEnabled(d, !!v);
    if (!v) return;
    const t = (i + 1) * 0.07, p = w.get(d, Transform)!.position;
    p[0] = LAUNCH.x + v.x * t; p[1] = LAUNCH.y + v.y * t - 0.5 * 14 * t * t;
  });
  if (S.state === 'flying') {
    const p = w.get(ball, Transform)!.position;
    const vel = app.physics!.body(ball) ? app.physics!.velocity(ball) : new THREE.Vector3();
    if (S.t > 8 || p[1] < FLOOR - 6 || p[0] > 40 || (S.t > 1 && vel.length() < 0.25)) { S.state = 'settle'; S.t = 0; }
  } else if (S.state === 'settle' && S.t > 1.2) {
    if (orbsLeft() === 0) {
      S.score += 1000 + S.shots * 500;
      sfx('win', 0.5);
      if (S.level + 1 < LEVELS.length) { S.state = 'between'; S.t = 0; shell.message(`Cleared! +${1000 + S.shots * 500}`, 2); }
      else { S.over = true; shell.over(true, S.score, 'Every tower toppled.'); }
    } else if (S.shots <= 0) { S.over = true; sfx('lose', 0.5); shell.over(false, S.score, `Level ${S.level + 1}: ${orbsLeft()} orb(s) still standing.`); }
    else resetBall();
  } else if (S.state === 'between' && S.t > 2.2) loadLevel(S.level + 1);
  if (BOT && S.state === 'aim' && S.t > 1) botShot();
});

// the bot: aim at the highest standing orb with a lob that would reach it (sweeps power on misses)
let botTry = 0;
function botShot() {
  const orb = pieces.filter((p) => p.kind === 'orb' && standing(p)).sort((a, b) => w.get(b.e, Transform)!.position[1] - w.get(a.e, Transform)!.position[1])[0];
  if (!orb) return;
  const [tx, ty] = w.get(orb.e, Transform)!.position;
  const dx = tx - LAUNCH.x, dy = ty - LAUNCH.y - 0.3, a = (40 + (botTry % 3) * 6) * (Math.PI / 180);
  const g = 14, c = Math.cos(a), s = Math.sin(a);
  const sp = Math.sqrt((g * dx * dx) / (2 * c * c * Math.max(0.5, dx * Math.tan(a) - dy)));
  const pw = [1.04, 1.0, 1.1][Math.floor(botTry / 3) % 3];
  botTry++;
  fire(c * sp * pw, s * sp * pw);
}

function reset() { S.score = 0; S.over = false; botTry = 0; loadLevel(0); }
await app.assets.preload(['proc:tiles-castle', 'proc:sprite-ball', 'proc:sprite-crate', 'proc:sprite-plank', 'proc:sprite-gem', 'proc:sprite-spark']);
app.frame(performance.now());
await app.prewarm();
shell.onPause = (on) => (app.timeScale = on ? 0 : 1);
shell.onRestart = () => reset();
shell.onStart = () => { app.audio?.unlock(); reset(); };
app.resetClock();
app.start();
shell.menu();
(window as any).__zron = { ready: true, app, shell, state: S };
