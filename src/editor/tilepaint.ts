// The tile palette: shown while a Tilemap is selected. Pick a tile, then paint with a left drag in the view
// (the 2D view is easiest). Eraser paints empty cells. Resize keeps the tiles where they are.
import * as THREE from 'three';
import { h } from './panels';
import type { Editor } from './editor';
import { Tilemap, resizeTilemap } from '../engine/index';

export class TilePalette {
  readonly el = h('div', { class: 'tp' });
  private key = '';

  constructor(private ed: Editor) {
    for (const ev of ['select', 'scene', 'history', 'project', 'view']) ed.on(ev, () => this.draw());
  }

  private draw() {
    const e = this.ed.selection;
    const T = e ? this.ed.world.get(e, Tilemap) : undefined;
    this.el.classList.toggle('on', !!T);
    if (!T) { this.ed.paint.on = false; this.key = ''; return; }
    const key = `${e}|${T.tileset}|${T.tilesetGrid}|${this.ed.paint.on}|${this.ed.paint.tile}|${T.width}x${T.height}|${this.ed.view2d}`;
    if (key === this.key) return;
    this.key = key;
    const [cols, rows] = [Math.max(1, Math.round(T.tilesetGrid[0])), Math.max(1, Math.round(T.tilesetGrid[1]))];
    const pal = h('canvas', { class: 'tp-pal', width: cols * 32, height: rows * 32 }) as HTMLCanvasElement;
    const cx = pal.getContext('2d')!;
    cx.imageSmoothingEnabled = false;
    const mark = () => {
      const t = this.ed.paint.tile;
      if (t < 0) return;
      cx.strokeStyle = '#3dfa9a'; cx.lineWidth = 2;
      cx.strokeRect((t % cols) * 32 + 1, Math.floor(t / cols) * 32 + 1, 30, 30);
    };
    void this.ed.app.assets.load<THREE.Texture>(T.tileset, 'texture').then((tex) => {
      const img = tex.image as CanvasImageSource;
      cx.drawImage(img, 0, 0, pal.width, pal.height);
      mark();
    }).catch(() => {});
    pal.onclick = (ev) => {
      const r = pal.getBoundingClientRect();
      const c = Math.floor(((ev.clientX - r.left) / r.width) * cols), rr = Math.floor(((ev.clientY - r.top) / r.height) * rows);
      this.ed.paint.tile = rr * cols + c;
      this.ed.paint.on = true;
      this.draw();
    };
    const paint = h('button', { class: 'btn' + (this.ed.paint.on && this.ed.paint.tile >= 0 ? ' primary' : '') }, 'Paint');
    paint.onclick = () => { this.ed.paint.on = !(this.ed.paint.on && this.ed.paint.tile >= 0); if (this.ed.paint.tile < 0) this.ed.paint.tile = 0; this.draw(); };
    const erase = h('button', { class: 'btn' + (this.ed.paint.on && this.ed.paint.tile < 0 ? ' primary' : '') }, 'Erase');
    erase.onclick = () => { this.ed.paint.tile = -1; this.ed.paint.on = true; this.draw(); };
    const view = h('button', { class: 'btn' }, this.ed.view2d ? '3D view' : '2D view');
    view.onclick = () => this.ed.setView2D(!this.ed.view2d);
    const wIn = h('input', { class: 'txt', type: 'number', value: T.width, min: 1, max: 1024, style: 'width:64px' }) as HTMLInputElement;
    const hIn = h('input', { class: 'txt', type: 'number', value: T.height, min: 1, max: 1024, style: 'width:64px' }) as HTMLInputElement;
    for (const i of [wIn, hIn]) i.onkeydown = (ev) => ev.stopPropagation();
    const resize = h('button', { class: 'btn' }, 'Resize');
    resize.onclick = () => this.ed.change(() => resizeTilemap(T, Math.max(1, Math.min(1024, Number(wIn.value) || T.width)), Math.max(1, Math.min(1024, Number(hIn.value) || T.height))));
    this.el.replaceChildren(
      h('h3', {}, 'Tiles'),
      pal,
      h('div', { class: 'tg-row' }, paint, erase, view),
      h('div', { class: 'tg-row' }, 'Size', wIn, '×', hIn, resize),
      h('p', { class: 'tg-limits' }, 'Left drag paints in the view while Paint is on. Right drag pans, the wheel zooms. Ctrl+Z undoes a whole stroke.'),
    );
  }
}
