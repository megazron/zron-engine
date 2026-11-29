// Example: Neon Laps, a three-lap kart race at night. The level is a game spec (the same format Text to Game
// writes), built by the engine into a normal scene: track, gates, cones, boost pads, the kart and the rules.
// This page wraps it in the shared GameShell for the menu, pause and a best-times table.
import * as THREE from 'three';
import * as Z from '../../src/engine/index';

const params = new URLSearchParams(location.search);
const BOT = params.has('bot');
const LAPS = 3;
const shell = new Z.GameShell({
  id: 'neon-laps', title: 'Neon Laps', tagline: `${LAPS} laps through the city at night. Every gate, in order.`, accent: '#ff3dd0',
  lowerIsBetter: true, format: (s) => Z.formatTime(s),
  how: `<p><kbd>W</kbd>/<kbd>S</kbd> or arrows: drive and brake &nbsp; <kbd>A</kbd>/<kbd>D</kbd>: steer &nbsp; <kbd>Shift</kbd>: boost when you have one</p><p>Drive through the gates in order (the pulsing one is next), then over the finish line. ${LAPS} laps. Blue bolts on the road give a speed boost.</p><p>On a phone: the left half steers and drives.</p><p><kbd>Esc</kbd> pauses.</p>`,
});

const spec: Z.GameSpec = Z.validateSpec({
  format: 'zron-game-spec', version: 1, title: 'Neon Laps', seed: 4242, genre: 'race',
  world: { kind: 'track', size: 'large', biome: 'city', time: 'night', weather: 'clear', palette: 'neon', cycle: 'none' },
  player: { controller: 'vehicle', look: 'kart', name: 'Kart', color: '#ff3dd0', speed: 'fast', jump: false, attack: false },
  entities: [
    { name: 'Gates', kind: 'checkpoint', look: 'ring', count: 8, placement: 'path' },
    { name: 'Finish line', kind: 'goal', look: 'finish', count: 1, placement: 'path' },
    { name: 'Cones', kind: 'prop', look: 'cone', count: 24, placement: 'path' },
    { name: 'Boosts', kind: 'powerup', look: 'bolt', count: 5, effect: 'speed', placement: 'path' },
    { name: 'Towers', kind: 'prop', look: 'tower', count: 10, placement: 'edges' },
    { name: 'Lamps', kind: 'prop', look: 'lamp', count: 14, placement: 'edges' },
  ],
  rules: { goal: 'race', target: 0, thenReach: false, timeLimit: 0, lives: 3, checkpoints: true, laps: LAPS },
  ui: { title: 'Neon Laps', subtitle: '', hud: ['counter', 'timer', 'compass'], winText: 'Finished!', loseText: '' },
  audio: { music: 'upbeat', ambience: 'hum', sfx: 'arcade' },
  scripts: [],
}).spec;
const project = Z.buildProject(spec);
// the shell shows the menus; the rules only keep score
for (const e of project.scene.entities) if (e.components.Script?.name === 'GameRules') Object.assign((e.components.Script as any).props, { hostUi: true, intro: false });

const app = await Z.createApp({ canvas: document.getElementById('game') as HTMLCanvasElement, libPath: '../../zron-libs/' });
Z.registerBuiltinScripts();
shell.progress(0.3);
let loadedAt = 0;
function load() {
  for (const e of app.world.roots()) app.world.destroy(e);
  app.world.services.delete('game-autostart');
  app.loadScene(project.scene);
  // the gates glow; at night with full bloom they flared over the whole screen
  Object.assign(app.renderer.settings.bloom, { strength: 0.22, threshold: 0.96 });
  app.renderer.apply();
  app.frame(performance.now());
  loadedAt = performance.now();
}
load();
await app.prewarm(Z.lookMaterials());
shell.progress(0.9);
Z.addTouchControls(app.input, document.getElementById('stage')!, [{ name: 'sprint', label: 'Boost' }]);

const rules = () => app.world.services.get('game-rules') as { start(): void; state: any } | undefined;
app.world.services.set('restart', () => { load(); rules()?.start(); });
const g = () => Z.gameState(app.world);
app.world.on('game:won', (ev: any) => { shell.over(true, ev.time, `${LAPS} laps in ${Z.formatTime(ev.time)}`); });
shell.onStart = () => { app.audio?.unlock(); if (performance.now() - loadedAt > 500) load(); rules()?.start(); g().autopilot = BOT; };
shell.onRestart = () => load();
shell.onPause = (on) => { app.timeScale = on ? 0 : 1; };
app.resetClock();
app.start();
shell.menu();
(window as any).__zron = { ready: true, app, shell, spec, status: () => { const s = rules()?.state; return s ? { lap: s.lap, gate: s.gate, totalGates: s.totalGates, phase: s.phase, time: s.time } : null; } };
void THREE;
