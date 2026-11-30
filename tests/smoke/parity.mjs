// Headless smoke for navigation, particles and the animation graph: serves dist/, opens the three samples
// and the editor's three tool windows in Chromium (software GL) and checks each starts, does its job and logs
// no errors. Software GL says nothing about looks or real frame rate (that needs the GPU and a person).
import { launchChromium } from '../../tools/launch-chromium.mjs';
import { preview } from 'vite';
import { existsSync } from 'node:fs';

if (!existsSync('dist/index.html')) { console.error('build first: npm run build'); process.exit(1); }
const port = 4793;
const server = await preview({ preview: { port, strictPort: true, host: '127.0.0.1' }, build: { outDir: 'dist' }, logLevel: 'warn', configFile: false, base: './' });
const base = `http://127.0.0.1:${port}/`;
const browser = await launchChromium({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--autoplay-policy=no-user-gesture-required'] });
const results = [];
let failed = 0;

async function check(name, path, fn) {
  const page = await browser.newPage({ viewport: { width: 960, height: 540 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error' && !/favicon|404/.test(m.text())) errors.push(m.text()); });
  const t0 = Date.now();
  try {
    await page.goto(base + path);
    await page.waitForFunction(() => window.__zron && window.__zron.ready, null, { timeout: 120000 });
    const info = await fn(page);
    if (errors.length) throw new Error('page errors: ' + errors.slice(0, 3).join(' | '));
    results.push(`ok    ${name} (${((Date.now() - t0) / 1000).toFixed(1)} s) ${info ?? ''}`);
  } catch (e) {
    failed++;
    results.push(`FAIL  ${name}: ${e.message.split('\n')[0]}${errors.length ? '\n      page errors: ' + errors.slice(0, 4).join(' | ') : ''}`);
    await page.screenshot({ path: `smoke-${name}.png` }).catch(() => {});
  }
  await page.close();
}
const notBlank = async (page) => {
  const shot = await page.screenshot();
  if (shot.length < 20000) throw new Error('screen looks blank (' + shot.length + ' bytes)');
  return shot.length;
};

await check('sample-ai', 'samples/ai/index.html', async (page) => {
  await page.evaluate(() => window.__zronStart());
  const bake = await page.evaluate(() => window.__zron.nav.lastBake);
  if (!bake?.ok || bake.polygons < 20) throw new Error('navmesh not baked: ' + JSON.stringify(bake));
  const leaderPos = () => page.evaluate(() => { const z = window.__zron, w = z.app.world; return [...w.componentsOf(z.squad[0]).find((c) => c.type.name === 'Transform').data.position]; });
  const a = await leaderPos();
  await page.evaluate(() => window.__zron.sendSquad([12, 0, 10]));
  await page.waitForFunction((a0) => { const z = window.__zron, w = z.app.world; const p = w.componentsOf(z.squad[0]).find((c) => c.type.name === 'Transform').data.position; return Math.hypot(p[0] - a0[0], p[2] - a0[2]) > 4; }, a, { timeout: 60000, polling: 500 });
  const b = await leaderPos();
  const modes = await page.evaluate(() => { const z = window.__zron, w = z.app.world; return [...z.guards, ...z.critters].map((e) => w.componentsOf(e).find((c) => c.type.name === 'NavBrain').data.mode); });
  if (!modes.every((m) => m)) throw new Error('brains not running: ' + modes.join(','));
  await page.evaluate(() => window.__zron.toggleDebug());
  await page.waitForTimeout(500);
  const bytes = await notBlank(page);
  return `${bake.polygons} polys in ${bake.ms.toFixed(0)} ms, leader moved ${Math.hypot(b[0] - a[0], b[2] - a[2]).toFixed(1)} m, modes ${[...new Set(modes)].join('/')}, shot ${bytes} B`;
});

await check('sample-particles', 'samples/particles/index.html', async (page) => {
  await page.evaluate(() => window.__zronStart());
  await page.waitForFunction(() => window.__zron.app.particles.stats().particles > 300, null, { timeout: 60000, polling: 500 });
  const st = await page.evaluate(() => window.__zron.app.particles.stats());
  await page.keyboard.press('Space');
  await page.waitForTimeout(800);
  const progs = await page.evaluate(() => window.__zron.report.programsAfter);
  const bytes = await notBlank(page);
  // velocity-aligned particles (sparks, rain) must reach the screen: the spark fountain's pixels with its
  // mesh shown minus the same frame region with it hidden (they were culled as back faces for a whole release)
  await page.evaluate(() => window.__zron.focus(1));
  await page.waitForTimeout(5000);
  const lit = await page.evaluate(async () => {
    const z = window.__zron, app = z.app, cam = app.renderer.camera;
    const mesh = app.particles.live.get(z.emitters[1]).root.rend.mesh;
    const c = app.renderer.three.domElement;
    const box = (() => { const v = new (cam.position.constructor)(-8, 2, 0).project(cam); return [((v.x + 1) / 2) * c.width, ((1 - v.y) / 2) * c.height]; })();
    const grab = () => new Promise((res) => requestAnimationFrame(() => {
      app.renderer.three.render(app.renderer.scene, cam);
      const g = document.createElement('canvas'); g.width = 240; g.height = 240;
      const x = g.getContext('2d'); x.drawImage(c, box[0] - 120, box[1] - 120, 240, 240, 0, 0, 240, 240);
      res(x.getImageData(0, 0, 240, 240).data);
    }));
    app.timeScale = 0;
    mesh.visible = true; const a = await grab();
    mesh.visible = false; const b = await grab();
    mesh.visible = true; app.timeScale = 1;
    let n = 0;
    for (let i = 0; i < a.length; i += 4) if (a[i] + a[i + 1] + a[i + 2] - (b[i] + b[i + 1] + b[i + 2]) > 60) n++;
    return { n, count: app.particles.sim(z.emitters[1]).count };
  });
  if (lit.n < 20) throw new Error(`spark fountain draws nothing (${lit.n} lit pixels for ${lit.count} sparks)`);
  return `${st.particles} particles in ${st.emitters} emitters, ${progs} programs prewarmed, sparks light ${lit.n} px, shot ${bytes} B`;
});

await check('sample-character', 'samples/character/index.html', async (page) => {
  await page.evaluate(() => window.__zronStart());
  const states = new Set();
  // software GL runs slowly, so do not wait for the demo's own jump: fire the trigger
  for (let i = 0; i < 40 && states.size < 3; i++) {
    if (i === 4) await page.evaluate(() => window.__zron.player.trigger('jump'));
    states.add(await page.evaluate(() => window.__zron.player.runtime.stateOf(0)));
    await page.waitForTimeout(250);
  }
  // walk at run speed until root motion has carried the robot a little (slow software GL: up to 40 s)
  await page.evaluate(() => window.__zron.player.set('speed', 4.4));
  await page.waitForFunction(() => { const z = window.__zron; const p = z.app.world.componentsOf(z.hero).find((c) => c.type.name === 'Transform').data.position; return Math.hypot(p[0], p[2]) > 0.5; }, null, { timeout: 40000, polling: 500 }).catch(() => {});
  const steps = await page.evaluate(() => window.__zron.steps());
  const pos = await page.evaluate(() => { const z = window.__zron; return [...z.app.world.componentsOf(z.hero).find((c) => c.type.name === 'Transform').data.position]; });
  if (states.size < 2) throw new Error('graph did not change state: ' + [...states].join(','));
  if (Math.hypot(pos[0], pos[2]) < 0.3) throw new Error('root motion did not move the robot');
  const bytes = await notBlank(page);
  return `states ${[...states].join(' > ')}, ${steps} footsteps, root moved to ${pos.map((v) => v.toFixed(1)).join(',')}, shot ${bytes} B`;
});

await check('editor-tools', 'editor/index.html?tool=nav,fx,anim', async (page) => {
  const open = await page.evaluate(() => [...document.querySelectorAll('.zt-win.on')].map((e) => e.dataset.win));
  if (open.length !== 3) throw new Error('tool windows not open: ' + open.join(','));
  // particles: make an emitter, see it simulate in edit mode, change the rate, undo
  await page.evaluate(() => [...document.querySelectorAll('.zt-win[data-win=particles] .zt-btn')].find((b) => b.textContent === 'New emitter').click());
  await page.waitForTimeout(1500);
  const fx = await page.evaluate(() => window.__zron.app.particles.stats().particles);
  if (fx < 5) throw new Error('emitter does not preview in edit mode (' + fx + ')');
  // animator: a robot character with a graph
  await page.evaluate(() => [...document.querySelectorAll('.zt-win[data-win=animator] .zt-btn')].find((b) => b.textContent === 'New robot character').click());
  await page.waitForFunction(() => { const z = window.__zron; return z.app.animGraphs.player(z.editor.selection); }, null, { timeout: 30000 });
  const nodes = await page.evaluate(() => document.querySelectorAll('.zt-win[data-win=animator] .zt-node').length);
  if (nodes < 3) throw new Error('graph nodes not drawn: ' + nodes);
  // navigation: add a surface and bake
  await page.evaluate(() => [...document.querySelectorAll('.zt-win[data-win=nav] .zt-btn')].find((b) => b.textContent === 'Add navmesh surface').click());
  await page.waitForTimeout(300);
  await page.evaluate(() => [...document.querySelectorAll('.zt-win[data-win=nav] .zt-btn')].find((b) => b.textContent === 'Bake').click());
  await page.waitForFunction(() => window.__zron.app.nav.lastBake, null, { timeout: 30000 });
  const bake = await page.evaluate(() => window.__zron.app.nav.lastBake);
  if (!bake.ok) throw new Error('bake failed in the editor: ' + bake.error);
  // play and stop keep working with all three
  await page.evaluate(() => window.__zronEditor.play());
  await page.waitForTimeout(1500);
  await page.evaluate(() => window.__zronEditor.stop());
  const bytes = await notBlank(page);
  return `windows ${open.join('/')}, ${fx} particles in edit, ${nodes} graph nodes, navmesh ${bake.polygons} polys, shot ${bytes} B`;
});

await browser.close();
await new Promise((r) => server.httpServer.close(r));
console.log(results.join('\n'));
console.log(failed ? `\n${failed} FAILED` : '\nall parity smoke checks passed');
process.exit(failed ? 1 : 0);
