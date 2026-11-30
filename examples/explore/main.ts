// Example: Courtyard Lights, the courtyard sample made into a finished game: title menu, pause, a running
// timer, a best-times table and a restart, on top of the same level (third-person robot, pushable crates
// and barrels, a fountain you can hear, six energy cells, a gate that opens, a beacon to reach).
import * as THREE from 'three';
import * as Z from '../../src/engine/index';
import { Transform, MeshRenderer, Light, type Entity } from '../../src/engine/index';
import { block, light, script, sound, stoneTiles, grass, planks, panels } from '../../samples/shared/build';

const shell = new Z.GameShell({
  id: 'courtyard-lights', title: 'Courtyard Lights', tagline: 'Find the six energy cells, open the gate, reach the beacon.', accent: '#3dfa9a',
  lowerIsBetter: true, format: (sec) => Z.formatTime(sec),
  how: '<p><kbd>WASD</kbd> move &nbsp; <b>Mouse</b> look (click the game first) &nbsp; <kbd>Shift</kbd> run &nbsp; <kbd>Space</kbd> jump</p><p>Six energy cells are hidden around the courtyard; crates and barrels can be pushed. With all six the north gate opens: walk through it to the beacon. Fastest time wins.</p><p>Gamepad and touch work too. <kbd>Esc</kbd> pauses.</p>',
});
// the courtyard code below talks to a small HUD; this maps it onto the shell
const hud = {
  title: '', counter: '', onStart: () => {},
  progress(r: number, _label: string) { shell.progress(r); },
  setTitle(t: string) { this.title = t; },
  setCounter(html: string) { this.counter = html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim(); },
  message(t: string, sub = '', secs = 2.6) { if (t) shell.message(sub ? `${t}: ${sub}` : t, secs || 3); },
  hint(_t: string) {},
  ready() { shell.onStart = () => this.onStart(); shell.menu(); },
};

const quality = new URLSearchParams(location.search).get('q') ?? 'high';
const low = quality === 'low';
const app = await Z.createApp({
  canvas: document.getElementById('game') as HTMLCanvasElement,
  libPath: '../../zron-libs/',
  render: {
    toneMapping: 'agx',
    exposure: 1.05,
    environment: 'sky',
    envIntensity: 0.9,
    sky: { sun: [215, 24], zenith: '#3f6fb5', horizon: '#f2d6b0', ground: '#5a4c3d', sunColor: '#ffe0b0', sunIntensity: 60 },
    bloom: { enabled: true, strength: 0.45, radius: 0.55, threshold: 0.95 },
    msaa: low ? 0 : 4,
    pixelRatio: low ? 0.75 : 1,
    ao: { enabled: quality === 'high', radius: 0.6, intensity: 0.9 },
    grade: { contrast: 1.06, saturation: 1.08, temperature: 0.25, tint: 0, vignette: 0.28, lift: 0.01 },
    fog: { enabled: true, color: '#d9c7ad', near: 45, far: 140 },
    shadowMapSize: quality === 'high' ? 4096 : low ? 1024 : 2048,
  },
});
Z.registerBuiltinScripts();
const w = app.world;
hud.progress(0.15, 'Building the courtyard');

// ---------------- textures ----------------
const STONE = stoneTiles('#a49784');
const WALL = stoneTiles('#b8ab95', 8);
const GRASS = grass();
const WOOD = planks();
const METAL = panels('#606a78');

// ---------------- light ----------------
const sunDir = Z.sunDirection({ sun: [215, 24] });
const sun = light(w, 'Sun', [0, 0, 0], { type: 'directional', color: '#ffe2bd', intensity: 3.4, castShadow: true, shadowSize: 46 });
light(w, 'Sky fill', [0, 10, 0], { type: 'hemisphere', color: '#9fc0ff', groundColor: '#6b5640', intensity: 0.55 });
// aim the sun entity along the sky's sun direction (it shines along its local -Z)
{
  const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, -1), sunDir.clone().negate());
  const e = new THREE.Euler().setFromQuaternion(q);
  w.get(sun, Transform)!.rotation = [e.x, e.y, e.z].map(THREE.MathUtils.radToDeg) as any;
}

// ---------------- ground ----------------
block(w, 'Paving', [0, -0.1, 0], [36, 0.2, 36], { map: STONE, uv: [9, 9], rough: 0.85, color: '#ffffff' });
block(w, 'Lawn outside', [0, -0.25, 0], [140, 0.2, 140], { map: GRASS, uv: [30, 30], rough: 1, color: '#c7d6b0', shadow: false });

// ---------------- walls with gate ----------------
const wallH = 4.2, half = 18;
const wall = (name: string, pos: [number, number, number], size: [number, number, number]) =>
  block(w, name, pos, size, { map: WALL, uv: [Math.max(size[0], size[2]) / 3, size[1] / 3], color: '#ffffff', rough: 0.9 });
wall('Wall south', [0, wallH / 2, half], [36.8, wallH, 0.8]);
wall('Wall east', [half, wallH / 2, 0], [0.8, wallH, 36]);
wall('Wall west', [-half, wallH / 2, 0], [0.8, wallH, 36]);
wall('Wall north L', [-10.5, wallH / 2, -half], [15.8, wallH, 0.8]);
wall('Wall north R', [10.5, wallH / 2, -half], [15.8, wallH, 0.8]);
wall('Gate lintel', [0, wallH - 0.5, -half], [5.2, 1, 0.8]);
for (const x of [-2.9, 2.9]) block(w, 'Gate post', [x, wallH / 2 + 0.3, -half], [1, wallH + 0.6, 1.2], { map: WALL, color: '#e8dcc8', rough: 0.9 });
// coping on top of the walls
for (const [p, s] of [[[0, wallH + 0.1, half], [37.4, 0.2, 1.2]], [[half, wallH + 0.1, 0], [1.2, 0.2, 37.4]], [[-half, wallH + 0.1, 0], [1.2, 0.2, 37.4]], [[0, wallH + 0.1, -half], [37.4, 0.2, 1.2]]] as const)
  block(w, 'Coping', p as any, s as any, { color: '#d9cdb8', rough: 0.6, collider: false });
const gate = block(w, 'Gate', [0, 1.6, -half], [4.6, 3.2, 0.3], { map: METAL, color: '#c9a36a', metal: 0.85, rough: 0.35, body: 'kinematic' });
script(w, gate, 'Mover', { offset: [0, 3.4, 0], period: 2.4, active: false, once: true });

// ---------------- colonnade ----------------
for (let i = 0; i < 7; i++) {
  for (const side of [-1, 1]) {
    const x = side * 13.5, z = -12 + i * 4;
    block(w, 'Column', [x, 2, z], [0.8, 4, 0.8], { shape: 'cylinder', color: '#e6dccb', rough: 0.55 });
    block(w, 'Column base', [x, 0.15, z], [1.1, 0.3, 1.1], { color: '#cfc3ae', collider: false });
    block(w, 'Column cap', [x, 3.9, z], [1.1, 0.25, 1.1], { color: '#cfc3ae', collider: false });
  }
}
for (const side of [-1, 1]) block(w, 'Arcade beam', [side * 13.5, 4.15, 0], [1.2, 0.35, 25.2], { color: '#d9cdb8', rough: 0.6, collider: false });

// ---------------- fountain ----------------
const fountain = w.create('Fountain');
w.add(fountain, Transform, { position: [0, 0, 0] });
for (let i = 0; i < 16; i++) {
  const a = (i / 16) * Math.PI * 2;
  block(w, 'Basin', [Math.cos(a) * 3.3, 0.35, Math.sin(a) * 3.3], [1.4, 0.7, 0.45], { rot: [0, -THREE.MathUtils.radToDeg(a) + 90, 0], color: '#d8ccb6', rough: 0.6, parent: fountain });
}
block(w, 'Water', [0, 0.5, 0], [6.5, 0.12, 6.5], { shape: 'cylinder', color: '#2a6f86', rough: 0.04, metal: 0.1, collider: false, shadow: false, parent: fountain });
block(w, 'Pillar', [0, 1.1, 0], [0.7, 2.2, 0.7], { shape: 'cylinder', color: '#e2d6c2', rough: 0.5 });
block(w, 'Bowl', [0, 2.25, 0], [2.2, 0.3, 2.2], { shape: 'cylinder', color: '#e2d6c2', rough: 0.5 });
const core = block(w, 'Fountain core', [0, 3.0, 0], [0.7, 0.7, 0.7], { shape: 'sphere', color: '#06140e', emissive: '#3dfa9a', glow: 7, collider: false, shadow: false });
script(w, core, 'Bob', { height: 0.12, speed: 0.6 });
const ring = block(w, 'Fountain ring', [0, 3.0, 0], [1.7, 1.7, 1.7], { shape: 'torus', color: '#1a1d24', metal: 1, rough: 0.25, collider: false });
script(w, ring, 'Spin', { speed: [20, 50, 0] });
light(w, 'Fountain glow', [0, 3.2, 0], { type: 'point', color: '#3dfa9a', intensity: 10, range: 9 });
sound(w, 'Fountain water', [0, 1, 0], 'water', 0.9, 'ambience', 2.5);
sound(w, 'Fountain hum', [0, 3, 0], 'hum', 0.12, 'ambience', 1.5);

// ---------------- gardens and trees ----------------
const tree = (x: number, z: number, s = 1) => {
  block(w, 'Tree trunk', [x, 1.2 * s, z], [0.35 * s, 2.4 * s, 0.35 * s], { shape: 'cylinder', color: '#6b4a32', rough: 0.95 });
  block(w, 'Tree crown', [x, 3.1 * s, z], [2.4 * s, 2.6 * s, 2.4 * s], { shape: 'sphere', color: '#4f7a3a', rough: 0.9, collider: false });
  block(w, 'Tree crown top', [x + 0.3, 3.9 * s, z - 0.2], [1.6 * s, 1.6 * s, 1.6 * s], { shape: 'sphere', color: '#5e8d44', rough: 0.9, collider: false });
};
for (const [x, z] of [[-8, -8], [8, -8], [-8, 8], [8, 8]] as const) {
  block(w, 'Planter', [x, 0.3, z], [3.2, 0.6, 3.2], { map: WALL, color: '#d6cab4', rough: 0.85 });
  block(w, 'Soil', [x, 0.62, z], [2.8, 0.05, 2.8], { map: GRASS, color: '#9fb486', rough: 1, collider: false });
  tree(x, z, 1.05);
}

// ---------------- lamps ----------------
for (const [x, z] of [[-11, -15], [11, -15], [-6, 12.2], [11, 15], [-15.5, 0], [15.5, 0]] as const) {
  block(w, 'Lamp post', [x, 1.4, z], [0.16, 2.8, 0.16], { shape: 'cylinder', color: '#1c1f26', metal: 0.8, rough: 0.4 });
  block(w, 'Lamp', [x, 2.95, z], [0.42, 0.42, 0.42], { shape: 'sphere', color: '#000', emissive: '#ffc47a', glow: 9, collider: false, shadow: false });
  light(w, 'Lamp light', [x, 2.95, z], { type: 'point', color: '#ffc47a', intensity: 7, range: 7 });
}

// ---------------- props: crates, barrels, benches, balls ----------------
const crate = (x: number, y: number, z: number, s = 0.9, r = 0) =>
  block(w, 'Crate', [x, y, z], [s, s, s], { rot: [0, r, 0], map: WOOD, color: '#ffffff', rough: 0.8, body: 'dynamic', mass: 3 });
crate(5, 0.45, 4); crate(5.95, 0.45, 4.1, 0.9, 12); crate(5.4, 1.35, 4.05, 0.9, 30);
crate(-6, 0.45, -3, 0.9, 20); crate(-6.2, 0.45, -4.1, 0.9, 5);
crate(10, 0.6, -10, 1.2, 45); crate(-10.5, 0.45, 11, 0.9, 10); crate(-11.3, 0.45, 11.6, 0.9, 40);
for (const [x, z] of [[11.5, 6], [12, 7], [11.2, 7.3], [-12, -6]] as const)
  block(w, 'Barrel', [x, 0.55, z], [0.75, 1.1, 0.75], { shape: 'cylinder', color: '#7c4a2c', rough: 0.6, metal: 0.2, body: 'dynamic', mass: 2 });
for (const [x, z, r] of [[-4.5, 7.5, 0], [4.5, 7.5, 0], [-4.5, -7.5, 0], [4.5, -7.5, 0]] as const) {
  block(w, 'Bench seat', [x, 0.5, z], [2.2, 0.12, 0.6], { rot: [0, r, 0], map: WOOD, color: '#d9b48c', rough: 0.7 });
  for (const dx of [-0.85, 0.85]) block(w, 'Bench leg', [x + dx, 0.22, z], [0.12, 0.44, 0.5], { color: '#2a2d33', metal: 0.7, collider: false });
}
for (const [x, z, c] of [[2, 10, '#e04f3f'], [-2.5, 11, '#2bb8ff'], [7, -3, '#ffc23d']] as const)
  block(w, 'Ball', [x, 0.4, z], [0.8, 0.8, 0.8], { shape: 'sphere', color: c, rough: 0.35, body: 'dynamic', mass: 0.6, restitution: 0.55 });
// steps up to a raised terrace in the south-west corner (0.3 m each, so the character walks up them)
// they climb towards the west, from x = -4.8 up to the terrace edge at x = -9
for (let i = 0; i < 7; i++) {
  const top = 0.3 * (i + 1);
  block(w, 'Step', [-9 + 0.6 * (7 - i) - 0.3, top / 2, 15.5], [0.6, top, 3.8], { map: WALL, color: '#e0d4c0', rough: 0.85 });
}
block(w, 'Terrace', [-12, 1.05, 15.5], [6, 2.1, 4.2], { map: WALL, color: '#e0d4c0', rough: 0.85 });

// a guide robot on a plinth: loaded as a real glTF (samples/assets/robot.glb), skinned, playing its idle clip
const ROBOT_GLB = '../../samples-assets/robot.glb';
block(w, 'Plinth', [9, 0.4, 12.5], [1.6, 0.8, 1.6], { map: WALL, color: '#e8dcc8', rough: 0.8 });
const guide = w.create('Guide robot');
w.add(guide, Transform, { position: [9, 0.8, 12.5], rotation: [0, -150, 0], scale: [1.1, 1.1, 1.1] });
w.add(guide, MeshRenderer, { shape: 'model', model: ROBOT_GLB });
w.add(guide, Z.Animator, { clip: 'idle', speed: 0.8 });

// ---------------- energy cells ----------------
// on the terrace, behind the north-east planter, by the fountain, two far corners, above a bench (jump for it)
const CELLS: [number, number, number][] = [[-12, 2.9, 16], [12, 1.1, -12], [0, 1.25, 5.2], [-15.5, 1.1, -15], [15.5, 1.1, 14], [4.5, 1.65, -7.5]];
const cells: Entity[] = [];
const CELL_MAT = new THREE.MeshStandardMaterial({ color: '#04120a', emissive: '#3dfa9a', emissiveIntensity: 3.5 });
Z.registerWarmMaterial(CELL_MAT);
for (const p of CELLS) {
  const c = block(w, 'Energy cell', p, [0.45, 0.7, 0.45], { shape: 'capsule', color: '#04120a', emissive: '#3dfa9a', glow: 3.5, collider: false, shadow: false });
  script(w, c, 'Pickup', { value: 1 });
  light(w, 'Cell light', [0, 0, 0], { type: 'point', color: '#3dfa9a', intensity: 2.5, range: 3, parent: c });
  cells.push(c);
}

// beacon behind the gate
block(w, 'Beacon', [0, 1.2, -22], [1, 2.4, 1], { shape: 'cylinder', color: '#1a1d24', metal: 0.9, rough: 0.3 });
const beaconTop = block(w, 'Beacon light', [0, 2.8, -22], [0.9, 0.9, 0.9], { shape: 'sphere', color: '#000', emissive: '#2bb8ff', glow: 1, collider: false });

// its light exists from the start at zero intensity: adding a light mid-game would recompile every lit material
const beaconGlow = light(w, 'Beacon glow', [0, 3, -22], { type: 'point', color: '#2bb8ff', intensity: 0, range: 10 });

// ---------------- player ----------------
const player = w.create('Player');
w.add(player, Transform, { position: [0, 0.05, 12], rotation: [0, 180, 0] });
script(w, player, 'ThirdPerson', { glow: '#3dfa9a' });

// ---------------- game logic ----------------
const save = new Z.SaveSystem<{ best: number | null }>('zron-courtyard', 1);
const best = (await save.load('best'))?.data.best ?? null;
let got = 0, t0 = 0, done = false, played = 0, lastT = 0;
const fmt = (s: number) => `${Math.floor(s / 60)}:${(s % 60).toFixed(1).padStart(4, '0')}`;
const counter = () => hud.setCounter(`${got} / ${CELLS.length}<small>energy cells</small>`);
counter();
hud.setTitle('Find the energy cells');
const taken = new Set<Entity>();
w.on('pickup', (ev: any) => {
  if (ev?.entity) taken.add(ev.entity);
  got++;
  counter();
  if (got < CELLS.length) hud.message(`Cell ${got} of ${CELLS.length}`, '', 1.6);
  else {
    const gs = app.scripts.instance(gate);
    if (gs) gs.props.active = true;
    app.audio?.synth('door', { at: new THREE.Vector3(0, 2, -18), volume: 0.8 });
    hud.message('The north gate is opening', 'Walk through to the beacon', 3.5);
    hud.setTitle('Reach the beacon beyond the north gate');
    const m = w.get(beaconTop, MeshRenderer)!;
    m.emissiveIntensity = 12;
    w.get(beaconGlow, Light)!.intensity = 14;
  }
});
const BOT = new URLSearchParams(location.search).has('bot');
app.onFrame.add(() => {
  // ?bot=1: the built-in bot walks to the cells, nearest first, then through the gate to the beacon
  if (BOT && shell.state === 'playing') {
    const g = Z.gameState(w), me = w.get(player, Transform)!.position;
    g.autopilot = true;
    const left = cells.filter((c) => !taken.has(c)).map((c) => new THREE.Vector3(...w.get(c, Transform)!.position));
    left.sort((a, b) => a.distanceToSquared(new THREE.Vector3(...me)) - b.distanceToSquared(new THREE.Vector3(...me)));
    // the terrace cell is reached by the steps: walk to their foot, line up, then climb west along them
    const next = left[0];
    if (next && next.y > 2.5 && me[1] < 1.9) {
      const lined = Math.abs(me[2] - 15.5) < 1.3 && me[0] < -3.0;
      left.unshift(lined ? new THREE.Vector3(-10.5, 2.1, 15.5) : new THREE.Vector3(-3.6, 0, 15.5));
    }
    g.objectives = left.length ? left : [new THREE.Vector3(0, 1, -24)];
  }
  // keep the sun's shadow box on the player so a single map stays sharp
  const pt = w.get(player, Transform)!.position;
  const s = w.get(sun, Transform)!;
  const back = sunDir.clone().multiplyScalar(30);
  s.position = [pt[0] + back.x, pt[1] + back.y, pt[2] + back.z];
  if (shell.state === 'playing') { played += app.world.time - lastT; shell.hud([['cells', hud.counter.split(' ').slice(0, 3).join(' ')], ['time', Z.formatTime(played)]]); }
  lastT = app.world.time;
  if (!done && got === CELLS.length && pt[2] < -20.5) {
    done = true;
    const secs = played;
    shell.over(true, secs, 'Courtyard complete.');
    const newBest = best === null || secs < best;
    if (newBest) void save.save('best', { best: secs });
    app.audio?.synth('win', { volume: 0.5 });
    hud.message('Courtyard complete', `${fmt(secs)}${newBest ? '  (new best, saved)' : `  (best ${fmt(best!)})`}`, 0);
    hud.setTitle('Complete. Press R to play again');
  }
  if (app.input.pressed('reset') && done) location.reload();
});

// ---------------- preload, prewarm and start ----------------
await app.assets.preload([ROBOT_GLB], (p) => hud.progress(0.3 + p.ratio * 0.2, 'Loading models'));
hud.progress(0.55, 'Compiling shaders');
const report = await app.prewarm([CELL_MAT]);
hud.progress(1, `Ready (${report.programsAfter} shader programs in ${report.ms.toFixed(0)} ms)`);
Z.addTouchControls(app.input, document.getElementById('stage')!);
hud.hint(best !== null ? `Best time ${fmt(best)}` : 'Collect all six cells');
app.start();
app.timeScale = 0;
shell.onPause = (on) => { app.timeScale = on ? 0 : 1; if (on) document.exitPointerLock?.(); };
shell.onRestart = () => location.reload();
hud.onStart = () => {
  app.timeScale = 1;
  played = 0;
  t0 = performance.now();
  app.audio?.unlock();
  (app.renderer.canvas as HTMLCanvasElement).requestPointerLock?.()?.catch?.(() => {});
};
// ready() last: with ?autostart=1 the shell starts at once, and it must find onStart already set (it used to run the
// empty default, so time stayed at 0 and the robot never moved in the recordings)
hud.ready();
(window as any).__zron = { ready: true, app, player, pos: () => [...w.get(player, Transform)!.position], cells: () => got, status: () => ({ cells: got, played, state: shell.state }), report, light: w.get(sun, Light) };
