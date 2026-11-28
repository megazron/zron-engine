// Renders the brand SVGs to PNGs (mark at several sizes, both logos, an Open Graph card) with headless Chromium.
import { launchChromium } from './launch-chromium.mjs';
import { readFileSync, mkdirSync } from 'node:fs';
import { join, dirname } from 'node:path';

const root = join(dirname(new URL(import.meta.url).pathname), '..');
const out = process.argv[2] ?? join(root, 'brand', 'png');
mkdirSync(out, { recursive: true });
const svg = (f) => readFileSync(join(root, 'brand', f), 'utf8');
const b = await launchChromium();
const page = await b.newPage();
async function shot(html, w, h, file, transparent = true) {
  await page.setViewportSize({ width: w, height: h });
  await page.setContent(`<html><body style="margin:0;background:${transparent ? 'transparent' : '#07090f'}">${html}</body></html>`);
  await page.screenshot({ path: join(out, file), omitBackground: transparent, clip: { x: 0, y: 0, width: w, height: h } });
}
for (const s of [16, 32, 48, 64, 128, 180, 256, 512, 1024]) {
  const src = s <= 48 ? 'favicon.svg' : 'mark.svg';
  await shot(svg(src).replace('<svg ', `<svg style="display:block;width:${s}px;height:${s}px" `), s, s, `mark-${s}.png`);
}
await shot(svg('logo-dark.svg').replace('<svg ', '<svg style="display:block;width:1216px;height:256px" '), 1216, 256, 'logo-dark-1216.png');
await shot(svg('logo-light.svg').replace('<svg ', '<svg style="display:block;width:1216px;height:256px" '), 1216, 256, 'logo-light-1216.png');
await shot(`<div style="width:1200px;height:630px;background:radial-gradient(ellipse at 70% 30%,#13243a,#07090f 70%);display:flex;flex-direction:column;justify-content:center;padding:0 90px;box-sizing:border-box;font-family:Segoe UI,system-ui,sans-serif">
  ${svg('logo-dark.svg').replace('<svg ', '<svg style="width:760px;height:auto" ')}
  <div style="color:#c3cdd8;font-size:34px;margin-top:34px">A browser-first 3D game engine and editor.</div>
  <div style="color:#3dfa9a;font:22px ui-monospace,Consolas,monospace;margin-top:18px">v0.1 · open source · MIT</div></div>`, 1200, 630, 'og.png', false);
// a contact sheet so the sizes can be judged side by side, on dark and light
await shot(`<div style="display:flex;gap:30px;padding:30px;background:#07090f;align-items:flex-end">${[16, 24, 32, 64, 128].map((s) => svg(s <= 32 ? 'favicon.svg' : 'mark.svg').replace('<svg ', `<svg style="width:${s}px;height:${s}px" `)).join('')}</div>
  <div style="display:flex;gap:30px;padding:30px;background:#f3f5f8;align-items:flex-end">${[16, 24, 32, 64, 128].map((s) => svg(s <= 32 ? 'favicon.svg' : 'mark.svg').replace('<svg ', `<svg style="width:${s}px;height:${s}px" `)).join('')}</div>
  <div style="padding:30px;background:#07090f">${svg('logo-dark.svg').replace('<svg ', '<svg style="width:600px;height:auto" ')}</div>
  <div style="padding:30px;background:#f3f5f8">${svg('logo-light.svg').replace('<svg ', '<svg style="width:600px;height:auto" ')}</div>
`, 700, 760, 'sheet.png', false);
await b.close();
console.log('brand pngs in', out);
