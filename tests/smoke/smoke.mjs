// Headless smoke test: serves the built site (dist/), opens both samples, the editor and the home page in
// Chromium (software GL), and checks each one starts, renders, takes input and logs no errors.
// It proves the pages work; it says nothing about how they look or feel (that needs a real GPU and a person).
import { launchChromium } from '../../tools/launch-chromium.mjs';
import { preview } from 'vite';
import { existsSync } from 'node:fs';

if (!existsSync('dist/index.html')) { console.error('build first: npm run build'); process.exit(1); }
const server = await preview({ preview: { port: 4791, strictPort: true, host: '127.0.0.1' }, build: { outDir: 'dist' }, logLevel: 'warn', configFile: false, base: './' });
const base = 'http://127.0.0.1:4791/';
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

const holdKey = async (page, key, ms) => {
  await page.mouse.click(5, 5); await page.keyboard.down(key); await page.waitForTimeout(ms); await page.keyboard.up(key); };
const playerPos = (page) => page.evaluate(() => window.__zron.pos());
const notBlank = async (page) => {
  const shot = await page.screenshot();
  // crude: a blank canvas compresses to almost nothing
  if (shot.length < 20000) throw new Error('screen looks blank (' + shot.length + ' bytes)');
  return shot.length;
};

for (const s of ['courtyard', 'vault']) {
  await check(s, `samples/${s}/index.html`, async (page) => {
    await page.evaluate(() => window.__zronStart());
    const a = await playerPos(page);
    await page.mouse.click(5, 5);
    await page.keyboard.down('w');
    await page.waitForTimeout(1200);
    const mid = await page.evaluate(() => [window.__zron.app.input.isDown('KeyW'), window.__zron.app.input.axis('moveY')]);
    await page.waitForTimeout(1300);
    await page.keyboard.up('w');
    if (!mid[0]) console.log('  note: KeyW not seen by Input while held', JSON.stringify(mid));
    await page.keyboard.press('Space');
    await page.waitForTimeout(800);
    const b = await playerPos(page);
    const moved = Math.hypot(b[0] - a[0], b[2] - a[2]);
    if (moved < 0.5) {
      const dbg = await page.evaluate(() => { const z = window.__zron, a = z.app, tp = a.scripts.instance(z.player)?.state.tp; return JSON.stringify({ ts: a.timeScale, frame: a.perf.frame, run: a.running, errs: a.scripts.errors.map((e) => String(e.error).slice(0, 160)), tp: tp ? { speed: tp.speed, grounded: tp.body.grounded, pos: tp.body.position, vel: tp.body.velocity } : null, axis: a.input.axis('moveY'), held: a.input.isDown('KeyW') }); });
      throw new Error(`player did not move (${moved.toFixed(2)} m) ${dbg}`);
    }
    const frames = await page.evaluate(() => window.__zron.app.perf.frame);
    if (frames < 20) throw new Error('too few frames ' + frames);
    const progs = await page.evaluate(() => window.__zron.report.programsAfter);
    const bytes = await notBlank(page);
    return `moved ${moved.toFixed(1)} m, ${frames} frames, ${progs} programs prewarmed, shot ${bytes} B`;
  });
}

await check('editor', 'editor/index.html', async (page) => {
  const n0 = await page.evaluate(() => window.__zron.app.world.entities.length);
  if (n0 < 5) throw new Error('starter scene missing');
  await page.evaluate(() => window.__zronEditor.addEntity('box'));
  await page.evaluate(() => window.__zronEditor.undo());
  const n1 = await page.evaluate(() => window.__zron.app.world.entities.length);
  if (n1 !== n0) throw new Error(`undo did not restore (${n0} -> ${n1})`);
  await page.evaluate(() => window.__zronEditor.play());
  await page.waitForTimeout(1500);
  const playing = await page.evaluate(() => window.__zronEditor.playing);
  await page.evaluate(() => window.__zronEditor.stop());
  if (!playing) throw new Error('play mode did not start');
  // one-click build: the zip must contain the player and the project
  const size = await page.evaluate(async () => {
    const ed = window.__zronEditor;
    const zip = await window.__zronBuild(ed, () => {});
    return zip.size;
  });
  if (size < 200000) throw new Error('build zip too small: ' + size);
  await notBlank(page);
  return `${n0} entities, undo ok, play ok, build zip ${(size / 1024).toFixed(0)} KB`;
});

await check('site', 'index.html', async (page) => {
  await page.waitForTimeout(1500);
  const n = await page.evaluate(() => window.__zron.app.world.entities.length);
  return `hero running with ${n} entities`;
});

await browser.close();
server.httpServer.close();
console.log(results.join('\n'));
console.log(failed ? `\n${failed} smoke check(s) failed` : '\nall smoke checks passed');
process.exit(failed ? 1 : 0);
