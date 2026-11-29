// Developer diagnosis (CI: workflow "diag"): steps the text-to-game bot through chosen prompts (PICK=indexes) and logs every half second.
// bot diagnosis: logs what the bot does in a few collect games (runs against ~/zron-engine/dist)
const { preview } = await import('vite');

const { launchChromium } = await import('../launch-chromium.mjs');
const P = JSON.parse((await import('node:fs')).readFileSync('tests/data/prompts.json', 'utf8'));
const pick = (process.env.PICK || '2,21').split(',').map(Number);
const server = await preview({ preview: { port: 4793, strictPort: true, host: '127.0.0.1' }, build: { outDir: process.env.DIST || 'dist' }, logLevel: 'warn', configFile: false, base: './' });
const browser = await launchChromium({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 640, height: 360 } });
page.on('pageerror', (e) => console.log('pageerror', String(e).slice(0, 200)));
await page.goto('http://127.0.0.1:4793/player/index.html?autostart=1&gen=' + encodeURIComponent(P[0]));
await page.waitForFunction(() => window.__zron && window.__zron.ready, null, { timeout: 180000 });
await page.evaluate(() => window.__zron.app.stop());
for (const i of pick) {
  const out = await page.evaluate((prompt) => {
    const z = window.__zron, lines = [];
    // the smoke test's order: idle run first, then a fresh copy for the bot
    z.loadSpec(prompt); z.app.frame(performance.now()); z.simulate(10);
    z.loadSpec(prompt); z.app.frame(performance.now()); z.autopilot(true);
    const g = z.app.world.services.get('game');
    const W = z.app.world;
    for (const e of W.entities) {
      const cs = W.componentsOf(e); const tf = cs.find((c) => c.type.name === 'Transform')?.data; const col = cs.find((c) => c.type.name === 'Collider')?.data; const sc = cs.find((c) => c.type.name === 'Script')?.data;
      if (!tf || (!col && !sc)) continue;
      const wp = tf.position; if (wp[0] < 10 || wp[0] > 34) continue;
      lines.push(`E ${W.name(e)} pos ${wp.map((v) => v.toFixed(1))} scale ${tf.scale.map((v) => v.toFixed(1))} col ${col ? col.shape + ' ' + (col.size || []).map((v) => v.toFixed(1)) : '-'} script ${sc ? sc.name + ' ' + JSON.stringify(sc.props).slice(0, 90) : '-'}`);
    }
    for (let k = 0; k < 60; k++) {
      const r = z.simulate(0.5);
      const s = z.status();
      const p = s?.player; const o = g.objectives[0];
      const en = g.threats.map((t) => [t.x.toFixed(1), t.y.toFixed(1)].join(',')).join(' ');
      lines.push(`thr ${en} haz ${g.hazards.map((t) => [t.x.toFixed(1), t.y.toFixed(1)].join(',')).join(' ')} | ` + `${(k * 0.5 + 0.5).toString().padStart(3)}s ${r.phase} pos ${p ? p.map((v) => v.toFixed(1)).join(',') : '-'} obj ${o ? [o.x, o.y, o.z].map((v) => v.toFixed(1)).join(',') : '-'} d ${o && p ? Math.hypot(o.x - p[0], o.z - p[2]).toFixed(1) : '-'} got ${s?.collected}/${s?.totalPick} def ${s?.defeated}/${s?.totalEnemy} lives ${s?.lives} threats ${g.threats.length} nObj ${g.objectives.length} playing ${g.playing} auto ${g.autopilot} player ${!!g.player} spd ${g.speedMul}`);
      if (r.phase === 'won' || r.phase === 'lost') break;
    }
    return lines;
  }, P[i]);
  console.log(`\n#${i + 1} ${P[i]}\n` + out.join('\n'));
}
await browser.close(); server.httpServer.close();
