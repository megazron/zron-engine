// The standalone player that editor builds ship: loads project.json, runs its scripts, plays the scene.
import * as THREE from 'three';
import * as Z from '../engine/index';

const bar = document.querySelector<HTMLElement>('#load .bar i')!;
const label = document.querySelector<HTMLElement>('#load small')!;

(async () => {
  const url = new URLSearchParams(location.search).get('project') ?? 'project.json';
  const project = await (await fetch(url)).json();
  bar.style.width = '20%';
  const app = await Z.createApp({ canvas: document.getElementById('game') as HTMLCanvasElement, libPath: 'zron-libs/' });
  const base: string = project.assetBase ?? '';
  app.assets.resolve = (u) => (u.startsWith('assets/') ? base + u : u);
  Z.registerBuiltinScripts();
  for (const [name, code] of Object.entries<string>(project.scripts ?? {})) {
    try { new Function('zron', 'THREE', code)(Z, THREE); } catch (e) { console.error('script', name, e); }
  }
  app.loadScene(project.scene);
  // models first, so prewarm sees their materials
  const models = new Set<string>();
  for (const e of project.scene.entities) { const m = e.components.MeshRenderer; if (m?.shape === 'model' && m.model) models.add(m.model); }
  await app.assets.preload([...models], (p) => { bar.style.width = 20 + p.ratio * 60 + '%'; label.textContent = 'Loading ' + p.url; });
  label.textContent = 'Compiling shaders';
  await new Promise((r) => setTimeout(r, 50));
  await app.prewarm();
  bar.style.width = '100%';
  Z.addTouchControls(app.input, document.getElementById('stage')!);
  app.start();
  const load = document.getElementById('load')!;
  load.style.opacity = '0';
  setTimeout(() => load.remove(), 450);
  (window as any).__zron = { ready: true, app };
})().catch((e) => {
  label.textContent = 'Failed to start: ' + e.message;
  console.error(e);
});
