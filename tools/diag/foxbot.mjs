// Developer diagnosis (CI: workflow "diag"): the fox-and-wolves game from the recordings, played by the bot over
// several layout seeds, with every life lost logged (where the wolves were). Also an idle run (nobody playing).
const { preview } = await import('vite');
const { launchChromium } = await import('../launch-chromium.mjs');
const server = await preview({ preview: { port: 4793, strictPort: true, host: '127.0.0.1' }, build: { outDir: process.env.DIST || 'dist' }, logLevel: 'warn', configFile: false, base: './' });
const browser = await launchChromium({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 640, height: 360 } });
page.on('pageerror', (e) => console.log('pageerror', String(e).slice(0, 200)));
await page.goto('http://127.0.0.1:4793/player/index.html?autostart=1&gen=' + encodeURIComponent('a fox collects berries'));
await page.waitForFunction(() => window.__zron && window.__zron.ready, null, { timeout: 180000 });
await page.evaluate(() => window.__zron.app.stop());
const CASES = JSON.parse(process.env.CASES || '[["a third-person game where a fox collects glowing berries in a misty forest before nightfall, avoid wolves", ["make it night, more wolves"]], ["a fox collects 12 berries in a misty forest before sunset, avoid 3 wolves", ["make it sunny, with no mist"]], ["a fox collects 12 berries in a misty forest before sunset, avoid 3 wolves", ["make it night", "more wolves"]]]');
const SEEDS = (process.env.SEEDS || '1,2,3,4,5,6,7,8').split(',').map(Number);
for (const mode of (process.env.MODES || 'bot').split(','))
for (const [prompt, refines] of CASES) {
  const base = await page.evaluate(([p, r]) => window.__zron.specOf(p, r), [prompt, refines]);
  const groups = base.entities.map((e) => `${e.count} ${e.name} (${e.kind} ${e.behaviour ?? ''} ${e.speed ?? ''})`).join(', ');
  console.log(`\n== [${mode}] ${prompt} + ${JSON.stringify(refines)}\n   goal ${base.rules.goal} time ${base.rules.timeLimit} lives ${base.rules.lives} player ${base.player.controller} ${base.player.speed}; ${groups}`);
  let wins = 0;
  for (const seed of SEEDS) {
    const out = await page.evaluate(([spec, seed, bot]) => {
      const z = window.__zron, W = z.app.world;
      z.loadSpec({ ...spec, seed }); z.app.frame(performance.now()); z.autopilot(bot);
      const g = W.services.get('game');
      const lines = [];
      let lives = null, r = { phase: 'play' }, t = 0, minD = 99;
      for (let k = 0; k < 480 && r.phase !== 'won' && r.phase !== 'lost'; k++) {
        r = z.simulate(0.5); t += 0.5;
        const s = z.status();
        const p = s?.player;
        const ds = p ? g.threats.map((h) => Math.hypot(h.x - p[0], h.z - p[2])).sort((a, b) => a - b) : [];
        if (ds.length) minD = Math.min(minD, ds[0]);
        if (lives !== null && s.lives < lives) lines.push(`   lost a life at ${t.toFixed(1)} s, got ${s.collected}/${s.totalPick}, wolves within 3/6/10 m: ${ds.filter((d) => d < 3).length}/${ds.filter((d) => d < 6).length}/${ds.filter((d) => d < 10).length}, nearest ${ds.slice(0, 3).map((d) => d.toFixed(1)).join(',')}`);
        lives = s.lives;
      }
      const s = z.status();
      return { phase: r.phase, t, lives: s.lives, got: `${s.collected}/${s.totalPick}`, minD, lines };
    }, [base, seed, mode === 'bot']);
    if (out.phase === 'won') wins++;
    console.log(`  seed ${seed}: ${out.phase} at ${out.t.toFixed(0)} s, lives ${out.lives}, got ${out.got}, nearest wolf ever ${out.minD.toFixed(1)} m\n${out.lines.join('\n')}`);
  }
  console.log(`  ${mode} won ${wins} of ${SEEDS.length}`);
}
await browser.close(); server.httpServer.close();
