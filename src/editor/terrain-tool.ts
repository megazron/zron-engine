// The terrain tool: shown while a Terrain is selected. Sculpt (raise, lower, smooth, flatten, noise), paint splat
// layers, paint and erase foliage, cut holes, import and export heightmaps. Left drag in the view applies the brush;
// one stroke is one undo step.
import './tools-b.css';
import * as THREE from 'three';
import { h, toast } from './panels';
import type { Editor } from './editor';
import * as Z from '../engine/index';
import { download } from './project';

type ToolId = 'raise' | 'lower' | 'smooth' | 'flatten' | 'noise' | 'paint' | 'foliage' | 'unfoliage' | 'hole' | 'unhole';
const TOOLS: [ToolId, string, string][] = [
  ['raise', 'Raise', '<path d="M12 19V6M6 11l6-6 6 6"/><path d="M4 20h16"/>'],
  ['lower', 'Lower', '<path d="M12 5v13M6 13l6 6 6-6"/><path d="M4 4h16"/>'],
  ['smooth', 'Smooth', '<path d="M3 15c3-5 6-5 9 0s6 5 9 0"/>'],
  ['flatten', 'Flatten', '<path d="M3 13h18"/><path d="M6 17l3-4M15 13l3 4"/>'],
  ['noise', 'Noise', '<path d="M3 14l2-4 2 6 2-8 2 7 2-5 2 6 2-3 2 2 2-1"/>'],
  ['paint', 'Paint', '<path d="M4 20c4 0 6-2 6-5l8-9-3-3-9 8c-3 0-5 2-5 6 1 1 2 3 3 3z"/>'],
  ['foliage', 'Plant', '<path d="M12 21V10"/><path d="M12 10c-4 0-6-3-6-6 4 0 6 3 6 6zM12 13c4 0 6-3 6-6-4 0-6 3-6 6z"/>'],
  ['unfoliage', 'Clear', '<path d="M12 21V12"/><path d="M5 5l14 14M19 5 5 19"/>'],
  ['hole', 'Hole', '<ellipse cx="12" cy="13" rx="8" ry="4"/><path d="M8 13h8"/>'],
  ['unhole', 'Fill', '<ellipse cx="12" cy="13" rx="8" ry="4"/><path d="M12 9v8M8 13h8"/>'],
];
const svg = (p: string) => {
  const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('fill', 'none'); s.setAttribute('stroke', 'currentColor'); s.setAttribute('stroke-width', '1.6'); s.setAttribute('stroke-linecap', 'round'); s.setAttribute('stroke-linejoin', 'round');
  s.innerHTML = p;
  return s;
};

export class TerrainTool {
  readonly el = h('div', { class: 'zb', id: 'zron-terrain-tool' });
  tool: ToolId | null = null;
  radius = 12;
  strength = 0.5;
  falloff = 0.6;
  layer = 1;
  foliage = 0;
  private ring: THREE.LineLoop;
  private stroke: { e: Z.Entity; last: number; target?: number } | null = null;
  private key = '';
  private hover: THREE.Vector3 | null = null;

  constructor(private ed: Editor, private canvas: HTMLCanvasElement) {
    for (const ev of ['select', 'scene', 'project']) ed.on(ev, () => this.draw());
    const g = new THREE.BufferGeometry().setFromPoints(Array.from({ length: 64 }, () => new THREE.Vector3()));
    this.ring = new THREE.LineLoop(g, new THREE.LineBasicMaterial({ color: 0x3dfa9a, transparent: true, opacity: 0.9, depthTest: false }));
    this.ring.renderOrder = 999;
    this.ring.visible = false;
    this.ring.frustumCulled = false;
    canvas.addEventListener('pointerdown', (e) => this.down(e), true);
    canvas.addEventListener('pointermove', (e) => this.move(e));
    const up = () => this.up();
    canvas.addEventListener('pointerup', up);
    canvas.addEventListener('pointercancel', up);
    canvas.addEventListener('wheel', (e) => {
      if (!this.active() || !e.altKey) return;
      e.preventDefault();
      this.radius = Math.max(1, Math.min(200, this.radius * (e.deltaY > 0 ? 0.9 : 1.1)));
      this.key = ''; this.draw();
    }, { passive: false });
    setInterval(() => this.updateInfo(), 500);
  }

  private terrain(): Z.Entity | 0 {
    const e = this.ed.selection;
    return e && this.ed.world.has(e, Z.Terrain) ? e : 0;
  }
  private active() {
    return !this.ed.playing && !!this.terrain() && !!this.tool;
  }

  private pick(ev: PointerEvent): THREE.Vector3 | null {
    const r = this.canvas.getBoundingClientRect();
    const ray = new THREE.Raycaster();
    ray.setFromCamera(new THREE.Vector2(((ev.clientX - r.left) / r.width) * 2 - 1, -((ev.clientY - r.top) / r.height) * 2 + 1), this.ed.cam);
    const hit = this.ed.app.terrain.raycast(ray.ray);
    return hit && hit.entity === this.terrain() ? hit.point : null;
  }

  private down(ev: PointerEvent) {
    if (ev.button !== 0 || !this.active()) return;
    const p = this.pick(ev);
    if (!p) return;
    ev.stopImmediatePropagation();
    this.ed.orbit.enabled = false;
    this.ed.beginChange();
    const e = this.terrain() as Z.Entity;
    const t = this.ed.world.get(e, Z.Transform)!;
    this.stroke = { e, last: performance.now(), target: this.tool === 'flatten' ? p.y - t.position[1] : undefined };
    this.canvas.setPointerCapture(ev.pointerId);
    this.apply(p, 1 / 30);
  }

  private move(ev: PointerEvent) {
    if (!this.terrain() || !this.tool || this.ed.playing) { this.ring.visible = false; return; }
    const p = this.pick(ev);
    this.hover = p;
    this.updateRing();
    if (!this.stroke || !p) return;
    const now = performance.now();
    const dt = Math.min(0.1, (now - this.stroke.last) / 1000);
    this.stroke.last = now;
    this.apply(p, dt);
  }

  private up() {
    if (!this.stroke) return;
    const e = this.stroke.e;
    this.stroke = null;
    this.ed.orbit.enabled = true;
    this.ed.app.terrain.commit(e);
    this.ed.endChange();
    this.ed.emit('scene');
  }

  /** One brush application at world point p over dt seconds. */
  apply(p: THREE.Vector3, dt: number) {
    const e = (this.stroke?.e ?? this.terrain()) as Z.Entity;
    const data = this.ed.app.terrain.data(e);
    const t = this.ed.world.get(e, Z.Transform);
    const T = this.ed.world.get(e, Z.Terrain);
    if (!data || !t || !T) return;
    const b: Z.Brush = { x: p.x - t.position[0], z: p.z - t.position[2], radius: this.radius, strength: 0, falloff: this.falloff, target: this.stroke?.target, seed: T.seed };
    switch (this.tool) {
      case 'raise': case 'lower': case 'noise':
        b.strength = this.strength * dt * (this.tool === 'noise' ? 30 : 12);
        Z.sculpt(data, this.tool, b);
        break;
      case 'smooth': case 'flatten':
        b.strength = Math.min(1, this.strength * dt * 8);
        Z.sculpt(data, this.tool, b);
        break;
      case 'paint':
        b.strength = Math.min(1, this.strength * dt * 6);
        Z.paintSplat(data, this.layer, b);
        break;
      case 'foliage': {
        const L = (Array.isArray(T.foliage) ? T.foliage : [])[this.foliage] as Z.FoliageLayer | undefined;
        if (!L) return;
        b.strength = Math.min(1, this.strength * dt * 4);
        b.seed = Math.floor(performance.now());
        Z.paintFoliage(data, this.foliage, b, { density: L.density, minScale: L.minScale, maxScale: L.maxScale, maxSlope: L.maxSlope, spacing: L.kind === 'grass' || L.kind === 'flower' ? 0 : Math.sqrt(100 / Math.max(0.01, L.density)) * 0.5 });
        break;
      }
      case 'unfoliage': Z.eraseFoliage(data, this.foliage, b); break;
      case 'hole': Z.paintHoles(data, b, true); break;
      case 'unhole': Z.paintHoles(data, b, false); break;
    }
    this.ed.dirty = true;
  }

  private updateRing() {
    const e = this.terrain();
    const data = e ? this.ed.app.terrain.data(e) : undefined;
    const t = e ? this.ed.world.get(e, Z.Transform) : undefined;
    if (!this.hover || !data || !t || !this.tool) { this.ring.visible = false; return; }
    if (this.ring.parent !== this.ed.app.renderer.scene) this.ed.app.renderer.scene.add(this.ring);
    const pos = this.ring.geometry.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < 64; i++) {
      const a = (i / 64) * Math.PI * 2;
      const x = this.hover.x + Math.cos(a) * this.radius, z = this.hover.z + Math.sin(a) * this.radius;
      pos.setXYZ(i, x, data.heightAt(x - t.position[0], z - t.position[2]) + t.position[1] + 0.15, z);
    }
    pos.needsUpdate = true;
    this.ring.visible = true;
    (this.ring.material as THREE.LineBasicMaterial).color.set(this.tool === 'lower' || this.tool === 'hole' || this.tool === 'unfoliage' ? 0xff6b3d : 0x3dfa9a);
  }

  private updateInfo() {
    const e = this.terrain();
    const info = e ? this.ed.app.terrain.info(e) : null;
    const el = this.el.querySelector('.info');
    if (!info || !el) return;
    const T = this.ed.world.get(e as Z.Entity, Z.Terrain)!;
    const names = (Array.isArray(T.foliage) ? T.foliage : []).map((f: Z.FoliageLayer) => f.kind);
    el.textContent = `${info.res}x${info.res} heights  ${info.nodes} LOD patches (1 draw)\ncollider: ${info.collider}\n` +
      info.foliage.map((n, i) => `${names[i] ?? 'layer ' + i}: ${n}`).filter((s) => !s.endsWith(': 0')).join('  ');
  }

  private slider(label: string, min: number, max: number, step: number, get: () => number, set: (v: number) => void, fmt = (v: number) => v.toFixed(2)) {
    const o = h('output', {}, fmt(get()));
    const i = h('input', { type: 'range', min, max, step, value: get() }) as HTMLInputElement;
    i.oninput = () => { set(Number(i.value)); o.textContent = fmt(Number(i.value)); };
    return h('label', { class: 'sl' }, label, i, o);
  }

  draw() {
    const e = this.terrain();
    this.el.classList.toggle('on', !!e && !this.ed.playing);
    if (!e) { this.ring.visible = false; return; }
    const T = this.ed.world.get(e, Z.Terrain)!;
    const layers: Z.TerrainLayer[] = Array.isArray(T.layers) ? T.layers : [];
    const fol: Z.FoliageLayer[] = Array.isArray(T.foliage) ? T.foliage : [];
    const key = `${e}|${this.tool}|${this.layer}|${this.foliage}|${JSON.stringify(layers)}|${JSON.stringify(fol)}|${this.radius.toFixed(1)}`;
    if (key === this.key) return;
    this.key = key;
    const grid = h('div', { class: 'grid' });
    for (const [id, label, path] of TOOLS) {
      const b = h('button', { class: 'tool' + (this.tool === id ? ' on' : ''), title: label }, svg(path), label);
      b.onclick = () => { this.tool = this.tool === id ? null : id; this.key = ''; this.draw(); };
      b.onmousedown = (ev) => ev.preventDefault();
      grid.append(b);
    }
    const parts: (Node | string)[] = [h('h3', {}, 'Terrain', h('span', { class: 'grow' }), h('small', {}, `${T.size} m`)), grid,
      this.slider('Radius', 1, 120, 0.5, () => this.radius, (v) => { this.radius = v; }, (v) => v.toFixed(1) + ' m'),
      this.slider('Strength', 0.02, 1, 0.01, () => this.strength, (v) => { this.strength = v; }),
      this.slider('Softness', 0, 1, 0.01, () => this.falloff, (v) => { this.falloff = v; })];
    if (this.tool === 'paint') {
      const chips = h('div', { class: 'chips' });
      layers.forEach((l, i) => {
        const c = h('div', { class: 'chip' + (i === this.layer ? ' on' : ''), title: `${l.pattern}${l.triplanar ? ', triplanar' : ''}` }, h('i', { style: `background:linear-gradient(135deg,${l.color},${l.color2 ?? l.color})` }), l.name ?? l.pattern);
        c.onclick = () => { this.layer = i; this.key = ''; this.draw(); };
        chips.append(c);
      });
      const L = layers[this.layer];
      parts.push(h('h4', {}, 'Layers'), chips);
      if (L) {
        const col = h('input', { type: 'color', value: L.color }) as HTMLInputElement;
        const col2 = h('input', { type: 'color', value: L.color2 ?? L.color }) as HTMLInputElement;
        const tri = h('input', { type: 'checkbox' }) as HTMLInputElement;
        tri.checked = !!L.triplanar;
        const pat = h('select', {}, ...Z.LAYER_PATTERNS.map((p) => h('option', { value: p, selected: p === L.pattern ? 'selected' : undefined }, p))) as HTMLSelectElement;
        const edit = (fn: (l: Z.TerrainLayer) => void) => this.ed.change(() => { const ls = JSON.parse(JSON.stringify(layers)); fn(ls[this.layer]); T.layers = ls; });
        col.onchange = () => edit((l) => { l.color = col.value; });
        col2.onchange = () => edit((l) => { l.color2 = col2.value; });
        tri.onchange = () => edit((l) => { l.triplanar = tri.checked; });
        pat.onchange = () => edit((l) => { l.pattern = pat.value; });
        parts.push(h('div', { class: 'row' }, pat, col, col2, h('label', {}, tri, ' triplanar')),
          this.slider('Tiling', 0.2, 10, 0.1, () => L.tiling, () => {}, (v) => v.toFixed(1)));
        const tl = parts[parts.length - 1] as HTMLElement;
        (tl.querySelector('input') as HTMLInputElement).onchange = (ev) => edit((l) => { l.tiling = Number((ev.target as HTMLInputElement).value); });
      }
      const add = h('button', { class: 'btn' }, '+ Layer');
      add.onclick = () => { if (layers.length >= Z.MAX_LAYERS) return toast('8 layers is the limit'); this.ed.change(() => { T.layers = [...layers, { name: 'Layer ' + (layers.length + 1), pattern: 'gravel', color: '#77706a', color2: '#9a938a', tiling: 2 }]; }); };
      const auto = h('button', { class: 'btn' }, 'Auto paint by slope');
      auto.onclick = () => this.autoPaint(e);
      parts.push(h('div', { class: 'row' }, add, auto));
    }
    if (this.tool === 'foliage' || this.tool === 'unfoliage') {
      const chips = h('div', { class: 'chips' });
      fol.forEach((f, i) => {
        const c = h('div', { class: 'chip' + (i === this.foliage ? ' on' : '') }, h('i', { style: `background:${f.color || (f.kind === 'rock' ? '#8a8578' : '#4f8a3e')}` }), f.kind);
        c.onclick = () => { this.foliage = i; this.key = ''; this.draw(); };
        chips.append(c);
      });
      parts.push(h('h4', {}, 'Foliage'), chips);
      const F = fol[this.foliage];
      if (F) {
        const edit = (fn: (f: Z.FoliageLayer) => void) => this.ed.change(() => { const fs = JSON.parse(JSON.stringify(fol)); fn(fs[this.foliage]); T.foliage = fs; });
        const sl = this.slider('Density', 0.05, F.kind === 'grass' ? 400 : 40, 0.05, () => F.density, () => {}, (v) => v.toFixed(2) + '/100m²');
        (sl.querySelector('input') as HTMLInputElement).onchange = (ev) => edit((f) => { f.density = Number((ev.target as HTMLInputElement).value); });
        const kind = h('select', {}, ...Z.FOLIAGE_KINDS.map((k) => h('option', { value: k, selected: k === F.kind ? 'selected' : undefined }, k))) as HTMLSelectElement;
        kind.onchange = () => edit((f) => { f.kind = kind.value; });
        const fill = h('button', { class: 'btn' }, 'Scatter over whole terrain');
        fill.onclick = () => this.scatterAll(e, this.foliage);
        const add = h('button', { class: 'btn' }, '+ Foliage layer');
        add.onclick = () => this.ed.change(() => { T.foliage = [...fol, { kind: 'bush', density: 1, minScale: 0.8, maxScale: 1.2, maxSlope: 35 }]; });
        parts.push(sl, h('div', { class: 'row' }, kind, fill), h('div', { class: 'row' }, add));
      }
    }
    // heightmaps
    const imp = h('button', { class: 'btn' }, 'Import heightmap');
    imp.onclick = () => this.importHeightmap(e);
    const ex1 = h('button', { class: 'btn' }, 'PNG 16-bit');
    ex1.onclick = () => this.exportHeightmap(e, 'png');
    const ex2 = h('button', { class: 'btn' }, 'RAW 16-bit');
    ex2.onclick = () => this.exportHeightmap(e, 'raw');
    parts.push(h('h4', {}, 'Heightmap'), h('div', { class: 'row' }, imp), h('div', { class: 'row' }, 'Export', ex1, ex2));
    parts.push(h('div', { class: 'info' }), h('p', { class: 'hint' }, 'Pick a tool, then left drag on the terrain. Alt + wheel changes the radius. Flatten levels to the height where the stroke started. Ctrl+Z undoes a whole stroke.'));
    this.el.replaceChildren(...parts);
    this.updateInfo();
  }

  autoPaint(e: Z.Entity) {
    const data = this.ed.app.terrain.data(e);
    const T = this.ed.world.get(e, Z.Terrain);
    if (!data || !T) return;
    this.ed.beginChange();
    const [lo, hi] = data.minMax();
    const span = hi - lo || 1;
    Z.autoSplat(data, [{ layer: 0 }, { layer: 2, maxHeight: lo + span * 0.08 }, { layer: 5, minSlope: 22, maxSlope: 34 }, { layer: 1, minSlope: 34 }, { layer: 4, minHeight: lo + span * 0.82 }].filter((r) => r.layer < (Array.isArray(T.layers) ? T.layers.length : 1)));
    this.ed.app.terrain.commit(e);
    this.ed.endChange();
    this.ed.emit('scene');
  }

  scatterAll(e: Z.Entity, layer: number) {
    const data = this.ed.app.terrain.data(e);
    const T = this.ed.world.get(e, Z.Terrain);
    const L = T && (Array.isArray(T.foliage) ? T.foliage : [])[layer] as Z.FoliageLayer;
    if (!data || !L) return;
    this.ed.beginChange();
    const step = 20;
    let n = 0;
    for (let z = -data.size / 2 + step / 2; z < data.size / 2; z += step)
      for (let x = -data.size / 2 + step / 2; x < data.size / 2; x += step)
        n += Z.paintFoliage(data, layer, { x, z, radius: step * 0.71, strength: 1, falloff: 0, seed: (x * 31 + z * 17) | 0 }, { density: L.density, minScale: L.minScale, maxScale: L.maxScale, maxSlope: L.maxSlope });
    this.ed.app.terrain.commit(e);
    this.ed.endChange();
    this.ed.emit('scene');
    toast(`Scattered ${n} ${L.kind}`);
  }

  importHeightmap(e: Z.Entity) {
    const inp = h('input', { type: 'file', accept: '.png,.raw,.r16,.bin' }) as HTMLInputElement;
    inp.onchange = async () => {
      const f = inp.files?.[0];
      const data = this.ed.app.terrain.data(e);
      const T = this.ed.world.get(e, Z.Terrain);
      if (!f || !data || !T) return;
      try {
        this.ed.beginChange();
        await Z.importHeightmap(data, new Uint8Array(await f.arrayBuffer()), T.height);
        this.ed.app.terrain.commit(e);
        this.ed.endChange();
        this.ed.emit('scene');
        toast(`Imported ${f.name} (${T.height} m tall; change "start height" and import again to rescale)`);
      } catch (err) {
        this.ed.endChange();
        toast('Import failed: ' + (err as Error).message);
      }
    };
    inp.click();
  }

  exportHeightmap(e: Z.Entity, format: 'png' | 'raw') {
    const data = this.ed.app.terrain.data(e);
    if (!data) return;
    const r = Z.exportHeightmap(data, format);
    const name = `${this.ed.world.name(e).replace(/[^\w-]+/g, '_')}_${data.res}_${r.min.toFixed(2)}m_to_${r.max.toFixed(2)}m.${format === 'png' ? 'png' : 'raw'}`;
    download(new Blob([r.bytes as BlobPart], { type: format === 'png' ? 'image/png' : 'application/octet-stream' }), name);
  }
}
