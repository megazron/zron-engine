// Developer diagnosis: why the terrain sample's player falls through the ground on CI (software GL).
const { preview } = await import('vite');
const { launchChromium } = await import('../launch-chromium.mjs');
const server = await preview({ preview: { port: 4793, strictPort: true, host: '127.0.0.1' }, build: { outDir: 'dist' }, logLevel: 'warn', configFile: false, base: './' });
const browser = await launchChromium({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 640, height: 360 } });
page.on('pageerror', (e) => console.log('pageerror', String(e).slice(0, 300)));
page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') console.log('console', m.type(), m.text().slice(0, 300)); });
await page.goto('http://127.0.0.1:4793/samples/terrain/index.html?q=low');
await page.waitForFunction(() => window.__zron && window.__zron.ready, null, { timeout: 180000 });
const probe = () => page.evaluate(() => {
  const z = window.__zron, a = z.app, ph = a.world.services.get('physics');
  const p = z.pos(); const T = window.THREE_ || null;
  const o = { x: p[0], y: p[1] + 5, z: p[2] };
  let hit = null;
  try { const V = a.renderer.camera.position.constructor; const h = ph.raycast(new V(o.x, o.y, o.z), new V(0, -1, 0), 200); hit = h ? { d: h.distance, ent: h.entity, y: o.y - h.distance } : null; } catch (e) { hit = String(e); }
  return JSON.stringify({ t: a.world.time, frame: a.perf.frame, pos: p, ground: z.ground(p[0], p[2]), info: a.terrain.info(z.terrain), colliders: ph.world.colliders.len(), hit });
});
console.log('ready', await probe());
await page.evaluate(() => window.__zronStart());
for (let i = 0; i < 8; i++) { await page.waitForTimeout(1500); console.log('t', i, await probe()); }
await browser.close(); server.httpServer.close();
