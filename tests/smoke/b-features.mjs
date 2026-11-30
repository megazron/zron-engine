// Headless smoke for terrain, the material editor and LODs/instancing: opens the three samples and the editor tools
// in Chromium (software GL), and checks they start, compile their shaders without errors, render and respond.
// It proves the pages work; how they look and how fast they run needs a real GPU and a person (see docs/lod.md).
import { launchChromium } from '../../tools/launch-chromium.mjs';
import { preview } from 'vite';
import { existsSync } from 'node:fs';

if (!existsSync('dist/index.html')) { console.error('build first: npm run build'); process.exit(1); }
const server = await preview({ preview: { port: 4793, strictPort: true, host: '127.0.0.1' }, build: { outDir: 'dist' }, logLevel: 'warn', configFile: false, base: './' });
const base = 'http://127.0.0.1:4793/';
const browser = await launchChromium({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--autoplay-policy=no-user-gesture-required'] });
const results = [];
let failed = 0;

async function check(name, path, fn) {
  const page = await browser.newPage({ viewport: { width: 960, height: 540 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => {
    if (m.type() !== 'error' || /favicon|404/.test(m.text())) return;
    // shader logs are long: keep the compiler's ERROR lines, which say what is wrong
    const t = m.text(), lines = t.split('\n').filter((l) => /ERROR:/.test(l));
    errors.push(lines.length ? lines.slice(0, 4).join(' / ').slice(0, 600) : t.slice(0, 400));
  });
  page.on('pageerror', (e) => { if (e.stack) errors.push(String(e.stack).split('\n').slice(0, 3).join(' <- ').slice(0, 400)); });
  const t0 = Date.now();
  try {
    await page.goto(base + path);
    await page.waitForFunction(() => window.__zron && window.__zron.ready, null, { timeout: 180000 });
    const info = await fn(page);
    if (errors.length) throw new Error('page errors: ' + errors.slice(0, 3).join(' | '));
    results.push(`ok    ${name} (${((Date.now() - t0) / 1000).toFixed(1)} s) ${info ?? ''}`);
  } catch (e) {
    failed++;
    results.push(`FAIL  ${name}: ${e.message.split('\n')[0]}${errors.length ? '\n      page errors: ' + errors.slice(0, 4).join(' | ') : ''}`);
    await page.screenshot({ path: `smoke-b-${name}.png` }).catch(() => {});
  }
  await page.close();
}
const notBlank = async (page) => {
  const shot = await page.screenshot({ timeout: 90000 });
  if (shot.length < 20000) throw new Error('screen looks blank (' + shot.length + ' bytes)');
  return shot.length;
};

await check('terrain', 'samples/terrain/index.html?q=low', async (page) => {
  await page.evaluate(() => window.__zronStart());
  await page.waitForTimeout(1500);
  const a = await page.evaluate(() => window.__zron.pos());
  const g0 = await page.evaluate(([x, z]) => window.__zron.ground(x, z), [a[0], a[2]]);
  if (Math.abs(a[1] - g0) > 1.5) throw new Error(`player not standing on the terrain (y ${a[1].toFixed(2)}, ground ${g0.toFixed(2)})`);
  await page.mouse.click(5, 5);
  await page.keyboard.down('w');
  await page.waitForFunction((a0) => { const p = window.__zron.pos(); return Math.hypot(p[0] - a0[0], p[2] - a0[2]) > 1.5; }, a, { timeout: 40000, polling: 250 }).catch(() => {});
  await page.keyboard.up('w');
  await page.waitForTimeout(600);
  const b = await page.evaluate(() => window.__zron.pos());
  const moved = Math.hypot(b[0] - a[0], b[2] - a[2]);
  if (moved < 1) {
    const dbg = await page.evaluate(() => { const z = window.__zron, a = z.app, tp = a.scripts.instance(z.player)?.state.tp; return JSON.stringify({ ts: a.timeScale, frame: a.perf.frame, run: a.running, errs: a.scripts.errors.map((e) => String(e.error).slice(0, 160)), tp: tp ? { speed: tp.speed, grounded: tp.body.grounded, pos: tp.body.position, vel: tp.body.velocity } : null, held: a.input.isDown('KeyW') }); });
    throw new Error(`player did not walk (${moved.toFixed(2)} m) ${dbg}`);
  }
  const g1 = await page.evaluate(([x, z]) => window.__zron.ground(x, z), [b[0], b[2]]);
  if (Math.abs(b[1] - g1) > 1.5) throw new Error(`player left the ground after walking (y ${b[1].toFixed(2)}, ground ${g1.toFixed(2)})`);
  const info = await page.evaluate(() => window.__zron.info());
  if (!info.terrain || info.terrain.nodes < 4) throw new Error('terrain drew too few LOD patches: ' + JSON.stringify(info.terrain));
  if (info.terrain.collider === 'none') throw new Error('no terrain collider');
  const planted = info.terrain.foliage.reduce((x, y) => x + y, 0);
  if (planted < 5000) throw new Error('too little foliage: ' + planted);
  if (!info.lod.fields || !info.lod.draws) throw new Error('foliage fields not drawing: ' + JSON.stringify(info.lod));
  await notBlank(page);
  return `walked ${moved.toFixed(1)} m on a ${info.terrain.collider}, ${info.terrain.nodes} patches, ${planted} foliage in ${info.lod.fields} fields, ${info.lod.draws} draws`;
});

await check('materials', 'samples/materials/index.html?q=low', async (page) => {
  await page.waitForTimeout(2500);
  const errs = await page.evaluate(() => window.__zron.errors());
  if (errs.length) throw new Error('graph errors: ' + JSON.stringify(errs));
  const progs = await page.evaluate(() => window.__zron.app.renderer.three.info.programs.length);
  await page.evaluate(() => window.__zron.visit(3));
  await page.waitForTimeout(1500);
  await notBlank(page);
  return `${progs} shader programs, no graph errors`;
});

await check('stress', 'samples/stress/index.html?q=low&n=20000', async (page) => {
  await page.waitForTimeout(4000);
  const s = await page.evaluate(() => window.__zron.bench());
  const fol = await page.evaluate(() => window.__zron.foliage());
  const total = fol.reduce((x, y) => x + y, 0);
  if (total < 19000) throw new Error('planted ' + total);
  if (s.lod.instances < 19000 + 600) throw new Error('instances in fields: ' + s.lod.instances);
  if (s.lod.batches !== 1) throw new Error('crates not batched into one batch: ' + s.lod.batches);
  if (s.lod.visibleCells >= s.lod.cells) throw new Error('no cell was culled');
  if (s.lod.groups !== 24) throw new Error('boulder LOD groups: ' + s.lod.groups);
  await page.evaluate(() => window.__zron.occlusion(true));
  // software GL on a busy runner can take several seconds to draw the first occlusion frame
  let occ = { tests: 0, tris: 0 };
  for (let i = 0; i < 20 && !(occ.tests && occ.tris); i++) {
    await page.waitForTimeout(500);
    occ = await page.evaluate(() => ({ tests: window.__zron.app.lod.occlusion.tests, tris: window.__zron.app.lod.occlusion.occluderTriangles }));
  }
  if (!occ.tests || !occ.tris) throw new Error('occlusion did not run: ' + JSON.stringify(occ));
  await notBlank(page);
  return `${s.lod.instances} instances, cells ${s.lod.visibleCells}/${s.lod.cells}, ${s.calls} draws, occlusion ${occ.tests} tests (software GL, so no fps claim)`;
});

await check('editor-tools', 'editor/index.html', async (page) => {
  // at 1280 x 720 (a common laptop window) every toolbar button, Build last, must be on screen
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.waitForTimeout(300);
  const right = await page.evaluate(() => document.querySelector('button[title^="Build a static"]').getBoundingClientRect().right);
  if (right > 1280) throw new Error(`toolbar runs off the screen at 1280 px: Build ends at ${right.toFixed(0)} px`);
  await page.setViewportSize({ width: 960, height: 540 });
  // use the editor's own Add menu path instead of reaching into modules
  await page.click('.top .btn:has-text("Add")');
  await page.click('.menu .mi:has-text("Terrain")');
  await page.waitForTimeout(1500);
  const r = await page.evaluate(async () => {
    const ed = window.__zronEditor, T = window.__zronTools, app = window.__zron.app;
    const e = ed.selection;
    const data = app.terrain.data(e);
    if (!data) throw new Error('terrain not built after Add > Terrain');
    if (!document.querySelector('#zron-terrain-tool.on')) throw new Error('terrain tool panel not shown');
    // a new terrain is sunk so its surface at the origin is at y = 0 (the level already there stands on it)
    const wy = app.terrain.heightAt(0, 0);
    if (wy === null || Math.abs(wy) > 0.05) throw new Error('new terrain surface at the origin is at ' + wy + ' m, not 0');
    const h0 = data.heightAt(0, 0);
    T.terrainTool.tool = 'raise';
    ed.beginChange();
    for (let i = 0; i < 20; i++) T.terrainTool.apply({ x: 0, y: h0, z: 0 }, 0.05);
    app.terrain.commit(e);
    ed.endChange();
    const h1 = data.heightAt(0, 0);
    if (!(h1 > h0 + 0.5)) throw new Error(`raise did nothing (${h0} -> ${h1})`);
    ed.undo();
    await new Promise((r) => setTimeout(r, 300));
    const h2 = app.terrain.data(ed.selection || e)?.heightAt(0, 0);
    if (Math.abs(h2 - h0) > 0.01) throw new Error(`undo did not restore the stroke (${h0} -> ${h2})`);
    T.terrainTool.tool = 'paint'; T.terrainTool.draw();
    T.terrainTool.tool = 'foliage'; T.terrainTool.foliage = 0; T.terrainTool.draw();
    // material editor: open, load lava, add a node and connect it, apply to a new cube
    T.matEd.toggle(true);
    T.matEd.load('Lava');
    const id = T.matEd.addNode('fresnel', 900, 400);
    T.matEd.connect(id, 'out', 'out', 'metallic');
    await new Promise((r) => setTimeout(r, 400));
    const errs = document.querySelector('.zme .errs').textContent;
    if (!/^ok/.test(errs)) throw new Error('material editor compile: ' + errs);
    const cube = ed.addEntity('box');
    ed.select(cube);
    T.matEd.applyToSelection();
    T.matEd.toggle(false);
    // a slow runner may need a few frames before the synced mesh has the graph material
    let mat = null;
    for (let i = 0; i < 25 && !mat?.userData?.zGraph; i++) { await new Promise((r) => setTimeout(r, 200)); mat = app.sync.object(cube).children.find((c) => c.isMesh)?.material; }
    if (!mat?.userData?.zGraph) throw new Error('graph material not on the cube');
    // LOD panel: generate LODs on a sphere (a box has 12 triangles: nothing to simplify)
    const ball = ed.addEntity('sphere');
    ed.select(ball);
    await new Promise((r) => setTimeout(r, 300));
    T.lodTool.toggle(true);
    const gen = [...document.querySelectorAll('#zron-lod-tool .btn')].find((b) => b.textContent === 'Generate LODs');
    if (!gen) throw new Error('LOD panel has no Generate LODs button');
    gen.click();
    // the simplifier loads its WASM on first use: give a slow runner up to 8 s
    let li = null;
    for (let i = 0; i < 40 && !(li && li.levels >= 3); i++) { await new Promise((r) => setTimeout(r, 200)); li = app.lod.info(ball); }
    if (!li || li.levels < 3 || !(li.triangles[1] < li.triangles[0])) throw new Error('LODs not generated: ' + JSON.stringify(li));
    return { h0, h1, errs, lod: li.triangles.join('/') };
  });
  await page.waitForTimeout(800);
  await notBlank(page);
  return `raise ${r.h0.toFixed(2)} -> ${r.h1.toFixed(2)} m and undo ok; material editor: ${r.errs.slice(0, 50)}; cube LODs ${r.lod} tris`;
});

console.log(results.join('\n'));
await browser.close();
await new Promise((r) => server.httpServer.close(r));
process.exit(failed ? 1 : 0);
