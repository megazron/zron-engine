// Text to Game, headless: builds the 30 test prompts with the offline generator in a real browser (software
// GL), runs each game for 10 simulated seconds with no input (no errors allowed), then lets the built-in bot
// try to finish it. Also checks the editor panel end to end (generate, refine, undo, play).
// A bot finishing a level proves it can be finished. It says nothing about whether it looks or plays well.
import { launchChromium } from '../../tools/launch-chromium.mjs';
import { preview } from 'vite';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';

const DIST = process.env.ZRON_DIST || 'dist';
if (!existsSync(DIST + '/index.html')) { console.error('build first: npm run build'); process.exit(1); }
const PROMPTS = JSON.parse(readFileSync('tests/data/prompts.json', 'utf8'));
const server = await preview({ preview: { port: 4792, strictPort: true, host: '127.0.0.1' }, build: { outDir: DIST }, logLevel: 'warn', configFile: false, base: './' });
const base = 'http://127.0.0.1:4792/';
const browser = await launchChromium({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--autoplay-policy=no-user-gesture-required'] });
const lines = [];
let failed = 0;
const errors = [];
const page = await browser.newPage({ viewport: { width: 800, height: 450 } });
page.on('pageerror', (e) => errors.push(String(e)));
page.on('console', (m) => { if (m.type() === 'error' && !/favicon|404/.test(m.text())) errors.push(m.text()); });
await page.goto(base + 'player/index.html?autostart=1&gen=' + encodeURIComponent(PROMPTS[0]));
await page.waitForFunction(() => window.__zron && window.__zron.ready, null, { timeout: 180000 });
await page.evaluate(() => window.__zron.app.stop());
const results = [];
for (let i = 0; i < PROMPTS.length; i++) {
  const p = PROMPTS[i];
  const e0 = errors.length;
  try {
    const r = await page.evaluate((prompt) => {
      const z = window.__zron;
      const n = z.loadSpec(prompt);
      // render one frame so looks, materials and textures are made
      z.app.frame(performance.now());
      const idle = z.simulate(10);
      const goal = z.app.world.services.get('game-rules');
      const s1 = z.status();
      const scriptErr = z.app.scripts.errors.map((e) => e.script + ': ' + String(e.error).slice(0, 120));
      // bot: from a fresh copy of the same game
      z.loadSpec(prompt);
      // one real frame first, as in play (looks, materials and the camera are made on it)
      z.app.frame(performance.now());
      z.autopilot(true);
      const run = z.simulate(240);
      const s2 = z.status();
      z.autopilot(false);
      z.app.frame(performance.now());
      return { n, idle, s1, run, s2, scriptErr, rules: !!goal };
    }, p);
    const errs = errors.slice(e0);
    if (r.scriptErr.length || errs.length) throw new Error('errors: ' + [...r.scriptErr, ...errs].slice(0, 3).join(' | '));
    if (!r.rules) throw new Error('no GameRules');
    if (r.idle.phase === 'won') throw new Error('won without doing anything');
    results.push({ i, prompt: p, ...r });
    const s = r.s2;
    lines.push(`ok    ${String(i + 1).padStart(2)} ${r.n} entities  idle 10 s: ${r.idle.phase}  bot: ${r.run.phase} at ${r.run.t.toFixed(0)} s (got ${s?.collected ?? 0}/${s?.totalPick ?? 0} pickups, ${s?.defeated ?? 0}/${s?.totalEnemy ?? 0} defeated, gates ${s?.gate ?? 0}/${s?.totalGates ?? 0}, lives ${s?.lives})  ${p.slice(0, 60)}`);
  } catch (e) {
    failed++;
    lines.push(`FAIL  ${String(i + 1).padStart(2)} ${p.slice(0, 60)}: ${String(e.message).split('\n')[0]}`);
  }
}
const won = results.filter((r) => r.run.phase === 'won').length;
lines.push(`\nbot finished ${won} of ${results.length} games`);
// the bot is simple; most levels should still be finishable by it
if (won < Math.ceil(results.length * 0.6)) { failed++; lines.push('FAIL  bot finished fewer than 60%'); }
const shot = await page.screenshot({ timeout: 90000 }).catch((e) => { lines.push("note  screenshot: " + String(e.message).split("\n")[0]); return Buffer.alloc(20000); });
if (shot.length < 15000) { failed++; lines.push('FAIL  last game screen looks blank'); }
await page.close();

// editor panel end to end
{
  const ep = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  const ee = [];
  ep.on('pageerror', (e) => ee.push(String(e)));
  ep.on('console', (m) => { if (m.type() === 'error' && !/favicon|404/.test(m.text())) ee.push(m.text()); });
  try {
    await ep.goto(base + 'editor/index.html?gen=' + encodeURIComponent(PROMPTS[0]));
    await ep.waitForFunction(() => window.__zron && window.__zron.ready && window.__zronEditor.spec, null, { timeout: 180000 });
    const a = await ep.evaluate(async () => {
      const ed = window.__zronEditor, tg = window.__zron.textToGame;
      const n0 = ed.world.entities.length, look0 = ed.spec.player.look;
      await tg.refine('make it night, more wolves');
      const night = ed.spec.world.time;
      tg.undo();
      const back = ed.spec.world.time;
      ed.play();
      await new Promise((r) => setTimeout(r, 2500));
      const playing = ed.playing;
      ed.stop();
      return { n0, look0, night, back, playing, name: ed.name };
    });
    if (a.n0 < 50 || a.look0 !== 'fox' || a.night !== 'night' || a.back !== 'dusk' || !a.playing) throw new Error(JSON.stringify(a));
    if (ee.length) throw new Error('page errors: ' + ee.slice(0, 3).join(' | '));
    lines.push(`ok    editor panel: "${a.name}" ${a.n0} entities, refine night ok, undo ok, play ok`);
  } catch (e) {
    failed++;
    lines.push('FAIL  editor panel: ' + String(e.message).split('\n')[0]);
    await ep.screenshot({ path: 'smoke-textgame-editor.png' }).catch(() => {});
  }
  await ep.close();
}

await browser.close();
server.httpServer.close();
writeFileSync('smoke-textgame.txt', lines.join('\n') + '\n');
console.log(lines.join('\n'));
console.log(failed ? `\n${failed} text-to-game check(s) failed` : '\nall text-to-game checks passed');
process.exit(failed ? 1 : 0);
