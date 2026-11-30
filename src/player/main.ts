// The standalone player that editor builds ship: loads project.json, runs its scripts, plays the scene.
// `?gen=<prompt>` builds a game from a text prompt with the offline generator instead (the site demo uses
// this); `?bot=1` lets the built-in bot play; `?autostart=1` skips the title card.
import * as THREE from 'three';
import * as Z from '../engine/index';

const bar = document.querySelector<HTMLElement>('#load .bar i')!;
const label = document.querySelector<HTMLElement>('#load small')!;
const params = new URLSearchParams(location.search);

async function loadProject(): Promise<any> {
  const gen = params.get('gen');
  if (gen !== null) return Z.textToGame(gen || 'a robot collects gems in a meadow').project;
  const url = params.get('project') ?? 'project.json';
  return (await fetch(url)).json();
}

(async () => {
  const project = await loadProject();
  bar.style.width = '20%';
  const app = await Z.createApp({ canvas: document.getElementById('game') as HTMLCanvasElement, libPath: 'zron-libs/' });
  const base: string = project.assetBase ?? '';
  app.assets.resolve = (u) => (u.startsWith('assets/') ? base + u : u);
  Z.registerBuiltinScripts();
  for (const [name, code] of Object.entries<string>(project.scripts ?? {})) {
    try { new Function('zron', 'THREE', code)(Z, THREE); } catch (e) { console.error('script', name, e); }
  }
  if (params.has('autostart') || params.has('bot')) app.world.services.set('game-autostart', true);
  if (project.name) document.title = project.name;
  app.loadScene(project.scene);
  // models first, so prewarm sees their materials
  const models = new Set<string>();
  for (const e of project.scene.entities) { const m = e.components.MeshRenderer; if (m?.shape === 'model' && m.model) models.add(m.model); }
  await app.assets.preload([...models], (p) => { bar.style.width = 20 + p.ratio * 60 + '%'; label.textContent = 'Loading ' + p.url; });
  label.textContent = 'Compiling shaders';
  await new Promise((r) => setTimeout(r, 50));
  // one frame so scripts start and looks exist, then compile everything that will be drawn
  app.frame(performance.now());
  await app.prewarm(Z.lookMaterials());
  bar.style.width = '100%';
  Z.addTouchControls(app.input, document.getElementById('stage')!, [{ name: 'jump', label: 'Jump' }, { name: 'attack', label: 'Zap' }]);
  if (params.has('bot')) Z.gameState(app.world).autopilot = true;
  app.resetClock();
  app.start();
  const load = document.getElementById('load')!;
  load.style.opacity = '0';
  setTimeout(() => load.remove(), 450);
  (window as any).__zron = { ready: true, app, project, ...testHooks(app) };
})().catch((e) => {
  label.textContent = 'Failed to start: ' + e.message;
  console.error(e);
});

/** Hooks the headless tests use: load another spec into the same page, and run the world fast without drawing. */
function testHooks(app: Z.App) {
  return {
    /** Replaces the running game with one built from a spec (or prompt). Returns the entity count. */
    loadSpec(specOrPrompt: unknown) {
      const p = typeof specOrPrompt === 'string' ? Z.textToGame(specOrPrompt).project : Z.buildProject(specOrPrompt);
      for (const e of app.world.roots()) app.world.destroy(e);
      app.world.services.set('game-autostart', true);
      app.loadScene(p.scene);
      return p.scene.entities.length;
    },
    /** The spec a prompt gives, with offline refinements applied in order (what the editor panel would make). */
    specOf(prompt: string, refines: string[] = []) {
      let spec = Z.generateOffline(prompt).spec;
      for (const r of refines) spec = Z.applyOps(spec, Z.refineOffline(spec, r).ops).spec;
      return spec;
    },
    /** Advances the simulation by `seconds` in fixed steps without rendering (fast even on software GL). */
    simulate(seconds: number, dt = 1 / 30) {
      const w = app.world;
      for (let t = 0; t < seconds; t += dt) {
        app.input.update();
        w.runPhase('fixed', dt);
        w.runPhase('start', dt);
        w.runPhase('update', dt);
        w.runPhase('late', dt);
        w.time += dt;
        w.frame++;
        app.input.endFrame();
        const r = (w.services.get('game-rules') as any)?.state;
        if (r && (r.phase === 'won' || r.phase === 'lost')) return { phase: r.phase, t };
      }
      const r = (w.services.get('game-rules') as any)?.state;
      return { phase: r?.phase ?? 'none', t: seconds };
    },
    status() {
      const r = (app.world.services.get('game-rules') as any)?.state;
      const g = Z.gameState(app.world);
      return r ? { phase: r.phase, time: r.time, score: r.score, lives: r.lives, collected: r.collected, totalPick: r.totalPick, defeated: r.defeated, totalEnemy: r.totalEnemy, gate: r.gate, totalGates: r.totalGates, unlocked: r.unlocked, objectives: g.objectives.length, player: g.player ? g.player.body.position.toArray() : null, errors: app.scripts.errors.length } : null;
    },
    autopilot(on = true) { Z.gameState(app.world).autopilot = on; },
  };
}
