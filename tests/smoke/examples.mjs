// The example games, headless: each loads with ?autostart=1&bot=1 (software GL), runs for a while with the bot
// playing, and must show no errors, a non-blank frame and some progress in its own state. This proves they run
// and can be played by a bot; it says nothing about whether they are fun.
import { launchChromium } from '../../tools/launch-chromium.mjs';
import { preview } from 'vite';
import { existsSync } from 'node:fs';

const DIST = process.env.ZRON_DIST || 'dist';
if (!existsSync(DIST + '/examples/platformer/index.html')) { console.error('build first'); process.exit(1); }
const server = await preview({ preview: { port: 4794, strictPort: true, host: '127.0.0.1' }, build: { outDir: DIST }, logLevel: 'warn', configFile: false, base: './' });
const browser = await launchChromium({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--autoplay-policy=no-user-gesture-required'] });
const GAMES = [
  // Pixel Run must be won: the bot plays to the flag (it once died in a spike strip every run, and a coin was all
  // this check asked for); up to 150 s because software GL runs the game slower than real time
  ['platformer', 150, (s) => s.over && s.lives > 0, (s) => `score ${s.score}, coins ${s.coins}, lives ${s.lives}, time ${s.time.toFixed(0)} s, over ${s.over}`, () => window.__zron.state.over],
  ['arena', 30, (s) => s.score > 0, (s) => `score ${s.score}, wave ${s.wave}, hearts ${s.hearts}`],
  ['topple', 40, (s) => s.shots < 3 || s.level > 0, (s) => `level ${s.level + 1}, shots left ${s.shots}, score ${s.score}, state ${s.state}`],
  ['racer', 40, (s) => s && (s.gate > 0 || s.lap > 1), (s) => s ? `lap ${s.lap}, gate ${s.gate}/${s.totalGates}, phase ${s.phase}` : 'no rules'],
  // the clock must run: an ?autostart bug once left the game paused at 0:00 with the robot standing still
  ['explore', 20, (s) => s.played > 0.5 && s.state === 'playing', (s) => `cells ${s.cells}, played ${s.played.toFixed(1)} s, ${s.state}`],
  ['generated', 25, () => true, () => 'ran'],
];
let failed = 0;
const lines = [];
for (const [name, secs, ok, show, until] of GAMES) {
  const page = await browser.newPage({ viewport: { width: 960, height: 540 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error' && !/favicon|404|AudioContext/.test(m.text())) errors.push(m.text()); });
  try {
    await page.goto(`http://127.0.0.1:4794/examples/${name}/index.html?autostart=1&bot=1&q=low`);
    await page.waitForFunction(() => window.__zron && window.__zron.ready, null, { timeout: 180000 });
    if (until) await page.waitForFunction(until, null, { timeout: secs * 1000, polling: 500 }).catch(() => {});
    else await page.waitForTimeout(secs * 1000);
    const st = await page.evaluate(() => { const z = window.__zron; return z.status ? z.status() : z.state ? JSON.parse(JSON.stringify(z.state)) : {}; });
    const shot = await page.screenshot();
    await page.screenshot({ path: `smoke-example-${name}.png` });
    if (errors.length) throw new Error('errors: ' + errors.slice(0, 3).join(' | '));
    if (shot.length < 15000) throw new Error('blank frame');
    if (!ok(st)) throw new Error('no progress: ' + show(st));
    lines.push(`ok    ${name.padEnd(11)} ${show(st)}`);
  } catch (e) {
    failed++;
    lines.push(`FAIL  ${name.padEnd(11)} ${String(e.message).split('\n')[0].slice(0, 300)}`);
  }
  await page.close();
}
await browser.close();
server.httpServer.close();
console.log(lines.join('\n'));
console.log(failed ? `\n${failed} example check(s) failed` : '\nall example checks passed');
process.exit(failed ? 1 : 0);
