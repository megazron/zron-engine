// Developer diagnosis (CI: workflow "diag"): Pixel Run with ?bot=1 in the real engine; logs the hero, the bot's
// choice and the state every half second (game time), until the run ends or 150 s pass.
const { preview } = await import('vite');
const { launchChromium } = await import('../launch-chromium.mjs');
const server = await preview({ preview: { port: 4793, strictPort: true, host: '127.0.0.1' }, build: { outDir: process.env.DIST || 'dist' }, logLevel: 'warn', configFile: false, base: './' });
const browser = await launchChromium({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 640, height: 360 } });
page.on('pageerror', (e) => console.log('pageerror', String(e).slice(0, 200)));
await page.goto('http://127.0.0.1:4793/examples/platformer/index.html?autostart=1&bot=1&q=low');
await page.waitForFunction(() => window.__zron && window.__zron.ready, null, { timeout: 180000 });
let last = -1;
for (let k = 0; k < 600; k++) {
  await page.waitForTimeout(250);
  const s = await page.evaluate(() => { const z = window.__zron, b = z.app.scripts.instance(z.app.world.withTag('player')[0])?.state.p?.body; return { t: z.state.time, lives: z.state.lives, coins: z.state.coins, over: z.state.over, bot: z.bot && z.bot(), p: b ? [b.position.x, b.position.y, b.velocity.x, b.velocity.y, b.grounded] : null, shell: z.shell.state }; });
  if (s.t - last >= 0.5 || s.over) { last = s.t; console.log(`${s.t.toFixed(1)} ${s.shell} lives ${s.lives} coins ${s.coins} ${s.bot} p ${s.p ? s.p.map((v) => typeof v === 'number' ? v.toFixed(2) : v).join(' ') : '-'}`); }
  if (s.over || s.t > 150) break;
}
await browser.close(); server.httpServer.close();
