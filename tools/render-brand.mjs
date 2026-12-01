// The PNGs in brand/png (mark sizes, lockups, og.png, social preview, avatar) are drawn from the same geometry as the
// SVGs by the mark tool that made the v2 mark (code-drawn, see brand/concepts). This script only re-renders the mark
// sizes from the SVGs with headless Chromium, if you change them by hand.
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
// a contact sheet so the sizes can be judged side by side, on dark and light
await shot(`<div style="display:flex;gap:30px;padding:30px;background:#07090f;align-items:flex-end">${[16, 24, 32, 64, 128].map((s) => svg(s <= 32 ? 'favicon.svg' : 'mark.svg').replace('<svg ', `<svg style="width:${s}px;height:${s}px" `)).join('')}</div>
  <div style="display:flex;gap:30px;padding:30px;background:#f3f5f8;align-items:flex-end">${[16, 24, 32, 64, 128].map((s) => svg(s <= 32 ? 'favicon.svg' : 'mark.svg').replace('<svg ', `<svg style="width:${s}px;height:${s}px" `)).join('')}</div>
  <div style="padding:30px;background:#07090f">${svg('logo-dark.svg').replace('<svg ', '<svg style="width:600px;height:auto" ')}</div>
  <div style="padding:30px;background:#f3f5f8">${svg('logo-light.svg').replace('<svg ', '<svg style="width:600px;height:auto" ')}</div>
`, 700, 760, 'sheet.png', false);
await b.close();
console.log('brand pngs in', out);
