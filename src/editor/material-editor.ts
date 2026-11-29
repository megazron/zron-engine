// The material editor: a node graph over the viewport. Left: the library (starter presets and the scene's own
// materials). Middle: the graph (drag from an output dot to an input dot to connect; right click or Space adds a
// node; Delete removes the selected node; drag the background to pan, wheel to zoom). Right: live preview and the
// exposed parameters (when the selection uses this material, parameter edits become that instance's overrides).
import './tools-b.css';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { h, toast } from './panels';
import type { Editor } from './editor';
import * as Z from '../engine/index';

const CAT_COLOR: Record<string, string> = { Input: '#2bb8ff', Texture: '#ffc23d', Math: '#8a96a8', Vector: '#9b7bea', Noise: '#ff6b3d', UV: '#3ddcfa', Surface: '#e86aa0', Color: '#f2d04a', Output: '#3dfa9a' };

export class MaterialEditor {
  readonly el = h('div', { class: 'zme', id: 'zron-material-editor' });
  private libEl = h('div', { class: 'lib' });
  private canvasEl = h('div', { class: 'canvas' });
  private worldEl = h('div', { class: 'world' });
  private wires = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  private side = h('div', { class: 'side' });
  private pv = h('canvas', { class: 'pv', width: 600, height: 600 }) as HTMLCanvasElement;
  private errEl = h('div', { class: 'errs' });
  private paramsEl = h('div', { class: 'params' });
  private titleEl = h('span', {}, '');
  name = 'Hologram';
  graph: Z.MaterialGraph = JSON.parse(JSON.stringify(Z.MATERIAL_PRESETS.Hologram));
  private sel: string | null = null;
  private pan = { x: 40, y: 40, k: 0.85 };
  private pr: THREE.WebGLRenderer | null = null;
  private pscene = new THREE.Scene();
  private pcam = new THREE.PerspectiveCamera(35, 1, 0.1, 50);
  private pmesh: THREE.Mesh;
  private pmat: THREE.Material | null = null;
  private compiled: Z.CompiledGraph | null = null;
  private raf = 0;
  private dirtyT = 0;
  private open = false;
  private dragLink: { from: string; out: string; path: SVGPathElement } | null = null;

  constructor(private ed: Editor) {
    this.wires.classList.add('wires');
    this.canvasEl.append(this.worldEl, this.wires);
    const shapes: [string, () => THREE.BufferGeometry][] = [['Sphere', () => new THREE.SphereGeometry(1, 96, 64)], ['Cube', () => new THREE.BoxGeometry(1.4, 1.4, 1.4, 8, 8, 8)], ['Plane', () => new THREE.PlaneGeometry(2.4, 2.4, 96, 96).rotateX(-Math.PI / 2.6)], ['Knot', () => new THREE.TorusKnotGeometry(0.7, 0.25, 220, 32)]];
    this.pmesh = new THREE.Mesh(shapes[0][1](), new THREE.MeshStandardMaterial());
    const pvbar = h('div', { class: 'pvbar' }, ...shapes.map(([n, make]) => {
      const b = h('button', { class: 'btn' }, n);
      b.onclick = () => { this.pmesh.geometry.dispose(); this.pmesh.geometry = make(); };
      return b;
    }));
    const apply = h('button', { class: 'btn primary' }, 'Apply to selection');
    apply.onclick = () => this.applyToSelection();
    this.side.append(this.pv, pvbar, h('div', { class: 'pvbar' }, apply), h('h4', {}, 'Parameters'), this.paramsEl, h('h4', {}, 'Compile'), this.errEl);
    const close = h('button', { class: 'btn' }, 'Close');
    close.onclick = () => this.toggle(false);
    const addN = h('button', { class: 'btn' }, '+ Node');
    addN.onclick = (ev) => this.palette(ev.clientX, ev.clientY + 20);
    const glsl = h('button', { class: 'btn' }, 'Copy GLSL');
    glsl.onclick = () => { if (this.compiled) void navigator.clipboard?.writeText(`// vertex\n${this.compiled.vertexBody}\n// fragment\n${this.compiled.fragmentBody}`).then(() => toast('GLSL copied')); };
    const exp = h('button', { class: 'btn' }, 'Export');
    exp.onclick = () => { const b = new Blob([JSON.stringify(this.graph, null, 1)], { type: 'application/json' }); const a = h('a', { href: URL.createObjectURL(b), download: this.name.replace(/[^\w-]+/g, '_') + '.zmat.json' }) as HTMLAnchorElement; a.click(); };
    this.el.append(h('div', { class: 'bar' }, h('b', {}, 'Materials'), this.titleEl, h('span', { class: 'grow' }), addN, glsl, exp, close), this.libEl, this.canvasEl, this.side);
    this.setupCanvas();
    this.pscene.add(this.pmesh);
    const sun = new THREE.DirectionalLight(0xffffff, 2.6);
    sun.position.set(2, 3, 2);
    this.pscene.add(sun, new THREE.HemisphereLight(0xbfd8ff, 0x302820, 0.6));
    this.pcam.position.set(0, 0.6, 4.2);
    this.pcam.lookAt(0, 0, 0);
    ed.on('select', () => { if (this.open) this.renderParams(); });
  }

  toggle(on = !this.open) {
    this.open = on;
    this.el.classList.toggle('on', on);
    if (on) {
      if (!this.pr) {
        this.pr = new THREE.WebGLRenderer({ canvas: this.pv, antialias: true, alpha: false });
        this.pr.toneMapping = THREE.AgXToneMapping;
        this.pr.setPixelRatio(1);
        const pm = new THREE.PMREMGenerator(this.pr);
        this.pscene.environment = pm.fromScene(new RoomEnvironment(), 0.04).texture;
        this.pscene.background = new THREE.Color('#050807');
      }
      // start with the selection's material, if it has one
      const e = this.ed.selection;
      const G = e ? this.ed.world.get(e, Z.GraphMaterial) : undefined;
      if (G && G.material !== this.name) this.load(G.material);
      this.renderLib();
      this.renderGraph();
      this.recompile();
      const loop = () => { this.raf = requestAnimationFrame(loop); this.frame(); };
      cancelAnimationFrame(this.raf);
      loop();
    } else cancelAnimationFrame(this.raf);
  }

  private frame() {
    if (!this.pr) return;
    const r = this.pv.getBoundingClientRect();
    const w = Math.max(64, Math.round(r.width)), hh = Math.max(64, Math.round(r.height));
    if (this.pv.width !== w || this.pv.height !== hh) this.pr.setSize(w, hh, false);
    this.pmesh.rotation.y += 0.006;
    Z.materialGlobals.zTime.value = performance.now() / 1000;
    this.pr.render(this.pscene, this.pcam);
    if (this.dirtyT && performance.now() > this.dirtyT) { this.dirtyT = 0; this.recompile(); }
  }

  // ---------------- library ----------------
  private libraryEntity(create: boolean): Z.Entity | 0 {
    for (const e of this.ed.world.query([Z.MaterialLibrary])) return e;
    if (!create) return 0;
    let made: Z.Entity = 0;
    this.ed.change(() => { made = this.ed.world.create('Materials'); this.ed.world.add(made, Z.MaterialLibrary); });
    return made;
  }
  private sceneGraphs(): Record<string, Z.MaterialGraph> {
    const e = this.libraryEntity(false);
    return e ? ((this.ed.world.get(e, Z.MaterialLibrary)!.graphs as Record<string, Z.MaterialGraph>) ?? {}) : {};
  }

  load(name: string) {
    const g = this.sceneGraphs()[name] ?? Z.MATERIAL_PRESETS[name];
    if (!g) return;
    this.name = name;
    this.graph = JSON.parse(JSON.stringify(g));
    this.sel = null;
    this.renderLib();
    this.renderGraph();
    this.recompile();
  }

  private renderLib() {
    const scene = this.sceneGraphs();
    const item = (n: string, tag: string) => {
      const it = h('div', { class: 'it' + (n === this.name ? ' on' : '') }, n, h('small', {}, tag));
      it.onclick = () => this.load(n);
      return it;
    };
    const nw = h('button', { class: 'btn' }, 'New');
    nw.onclick = () => { let n = 'Material', i = 1; while (scene[n] || Z.MATERIAL_PRESETS[n]) n = 'Material ' + ++i; this.graph = Z.defaultGraph(); this.name = n; this.save(); this.load(n); };
    const dup = h('button', { class: 'btn' }, 'Duplicate');
    dup.onclick = () => { let n = this.name + ' copy'; while (scene[n]) n += '+'; this.name = n; this.save(); this.load(n); };
    const del = h('button', { class: 'btn' }, 'Delete');
    del.onclick = () => {
      const e = this.libraryEntity(false);
      if (!e || !scene[this.name]) return toast('Starter materials cannot be deleted (only your edits of them)');
      this.ed.change(() => { const L = this.ed.world.get(e, Z.MaterialLibrary)!; const gs = { ...(L.graphs as any) }; delete gs[this.name]; L.graphs = gs; });
      this.load(Z.MATERIAL_PRESETS[this.name] ? this.name : 'Hologram');
    };
    this.libEl.replaceChildren(
      h('div', { class: 'row', style: 'display:flex;gap:4px;flex-wrap:wrap' }, nw, dup, del),
      h('h4', {}, 'This scene'),
      ...Object.keys(scene).map((n) => item(n, Z.MATERIAL_PRESETS[n] ? 'edited' : '')),
      h('h4', {}, 'Starter library'),
      ...Z.MATERIAL_PRESET_NAMES.filter((n) => !scene[n]).map((n) => item(n, 'starter')),
    );
    this.titleEl.textContent = this.name + (scene[this.name] ? '' : '  (starter: edits save a copy into this scene)');
  }

  /** Writes the graph into the scene's MaterialLibrary (one undo step). */
  private save() {
    const e = this.libraryEntity(true);
    this.ed.change(() => {
      const L = this.ed.world.get(e as Z.Entity, Z.MaterialLibrary)!;
      L.graphs = { ...(L.graphs as any), [this.name]: JSON.parse(JSON.stringify(this.graph)) };
    });
  }

  private edited(structural = true) {
    this.save();
    if (structural) this.renderGraph();
    else this.drawWires();
    this.dirtyT = performance.now() + 120;
    this.renderLib();
  }

  private recompile() {
    this.compiled = Z.compileGraph(this.graph);
    this.pmat?.dispose();
    this.pmat = Z.createGraphMaterial(this.compiled, { params: this.instanceParams() ?? undefined });
    this.pmesh.material = this.pmat;
    this.errEl.textContent = this.compiled.errors.length ? this.compiled.errors.join('\n') : `ok: ${this.compiled.output} material, ${Object.keys(this.compiled.uniforms).length} uniforms, program ${this.compiled.key}`;
    this.errEl.style.color = this.compiled.errors.length ? '#ff9b7d' : '#8fe8bd';
    this.renderParams();
  }

  private instanceEntity(): Z.Entity | 0 {
    const e = this.ed.selection;
    const G = e ? this.ed.world.get(e, Z.GraphMaterial) : undefined;
    return G && G.material === this.name ? e : 0;
  }
  private instanceParams(): Record<string, unknown> | null {
    const e = this.instanceEntity();
    return e ? (this.ed.world.get(e, Z.GraphMaterial)!.params as Record<string, unknown>) : null;
  }

  private renderParams() {
    const c = this.compiled;
    if (!c) return;
    const inst = this.instanceEntity();
    const over = this.instanceParams() ?? {};
    const rows: Node[] = [h('div', { style: 'color:var(--dim);padding:0 0 4px' }, inst ? `Editing the overrides of "${this.ed.world.name(inst)}" (an instance).` : 'Editing the defaults. Select an entity using this material to override per instance.')];
    for (const p of c.params) {
      const cur = over[p.name] ?? p.value;
      let input: HTMLInputElement;
      if (p.kind === 'color') input = h('input', { type: 'color', value: String(cur) }) as HTMLInputElement;
      else if (p.kind === 'float') input = h('input', { type: 'range', min: p.min ?? 0, max: p.max ?? 1, step: ((p.max ?? 1) - (p.min ?? 0)) / 200, value: Number(cur) }) as HTMLInputElement;
      else input = h('input', { class: 'txt', value: Array.isArray(cur) ? cur.join(', ') : String(cur) }) as HTMLInputElement;
      input.onkeydown = (ev) => ev.stopPropagation();
      const read = () => (p.kind === 'float' ? Number(input.value) : p.kind === 'color' ? input.value : input.value.split(/[ ,]+/).map(Number));
      input.oninput = () => { if (this.pmat) Z.setMaterialParams(this.pmat, { [p.name]: read() }); };
      input.onchange = () => {
        const v = read();
        if (inst) this.ed.change(() => { const G = this.ed.world.get(inst, Z.GraphMaterial)!; G.params = { ...(G.params as any), [p.name]: v }; });
        else {
          const n = this.graph.nodes.find((q) => q.type === 'param' && String(q.params?.name) === p.name);
          if (n) { n.params = { ...n.params, value: v }; this.edited(true); }
        }
      };
      const reset = inst && over[p.name] !== undefined ? h('button', { class: 'btn', title: 'Back to the default' }, '↺') : null;
      if (reset) reset.onclick = () => this.ed.change(() => { const G = this.ed.world.get(inst, Z.GraphMaterial)!; const q = { ...(G.params as any) }; delete q[p.name]; G.params = q; this.recompile(); });
      rows.push(h('label', {}, p.name, h('div', { style: 'display:flex;gap:4px' }, input, reset)));
    }
    if (!c.params.length) rows.push(h('div', { style: 'color:var(--dim)' }, 'No Parameter nodes in this graph.'));
    this.paramsEl.replaceChildren(...rows);
  }

  applyToSelection() {
    const sel: Z.Entity[] = this.ed.selected.size ? [...this.ed.selected] : this.ed.selection ? [this.ed.selection] : [];
    const targets = sel.filter((e: Z.Entity) => this.ed.world.has(e, Z.MeshRenderer));
    if (!targets.length) return toast('Select something with a Mesh Renderer first');
    if (Z.MATERIAL_PRESETS[this.name] === undefined && !this.sceneGraphs()[this.name]) this.save();
    this.ed.change(() => {
      for (const e of targets) {
        const G = this.ed.world.get(e, Z.GraphMaterial);
        if (G) G.material = this.name;
        else this.ed.world.add(e, Z.GraphMaterial, { material: this.name, params: {} });
      }
    });
    toast(`${this.name} on ${targets.length} object(s)`);
  }

  // ---------------- graph view ----------------
  private setupCanvas() {
    let drag: { mode: 'pan' | 'node'; sx: number; sy: number; ox: number; oy: number; id?: string } | null = null;
    this.canvasEl.addEventListener('pointerdown', (ev) => {
      const t = ev.target as HTMLElement;
      if (t.closest('.pal')) return;
      this.el.querySelector('.pal')?.remove();
      const nh = t.closest('.nh') as HTMLElement | null;
      if (nh && ev.button === 0) {
        const id = nh.dataset.id!;
        const n = this.graph.nodes.find((q) => q.id === id)!;
        this.select(id);
        drag = { mode: 'node', sx: ev.clientX, sy: ev.clientY, ox: n.x ?? 0, oy: n.y ?? 0, id };
      } else if (!t.closest('.node')) {
        if (ev.button === 2) return;
        this.select(null);
        drag = { mode: 'pan', sx: ev.clientX, sy: ev.clientY, ox: this.pan.x, oy: this.pan.y };
      } else return;
      this.canvasEl.setPointerCapture(ev.pointerId);
    });
    this.canvasEl.addEventListener('pointermove', (ev) => {
      if (this.dragLink) { this.updateDragLink(ev); return; }
      if (!drag) return;
      const dx = ev.clientX - drag.sx, dy = ev.clientY - drag.sy;
      if (drag.mode === 'pan') { this.pan.x = drag.ox + dx; this.pan.y = drag.oy + dy; this.applyPan(); }
      else {
        const n = this.graph.nodes.find((q) => q.id === drag!.id)!;
        n.x = Math.round(drag.ox + dx / this.pan.k); n.y = Math.round(drag.oy + dy / this.pan.k);
        const el = this.worldEl.querySelector(`[data-node="${n.id}"]`) as HTMLElement;
        el.style.left = n.x + 'px'; el.style.top = n.y + 'px';
        this.drawWires();
      }
    });
    this.canvasEl.addEventListener('pointerup', (ev) => {
      if (this.dragLink) { this.endDragLink(ev); return; }
      if (drag?.mode === 'node' && (ev.clientX !== drag.sx || ev.clientY !== drag.sy)) this.save();
      drag = null;
    });
    this.canvasEl.addEventListener('wheel', (ev) => {
      ev.preventDefault();
      const r = this.canvasEl.getBoundingClientRect();
      const mx = ev.clientX - r.left, my = ev.clientY - r.top;
      const k = Math.max(0.3, Math.min(2, this.pan.k * (ev.deltaY > 0 ? 0.9 : 1.1)));
      this.pan.x = mx - ((mx - this.pan.x) / this.pan.k) * k;
      this.pan.y = my - ((my - this.pan.y) / this.pan.k) * k;
      this.pan.k = k;
      this.applyPan();
    }, { passive: false });
    this.canvasEl.addEventListener('contextmenu', (ev) => { ev.preventDefault(); this.palette(ev.clientX, ev.clientY); });
    window.addEventListener('keydown', (ev) => {
      if (!this.open || (ev.target as HTMLElement).closest('input,textarea,select')) return;
      if (ev.code === 'Delete' || ev.code === 'Backspace') {
        // while the graph is open, Delete belongs to the graph: never let it fall through and delete the scene selection
        ev.preventDefault(); ev.stopPropagation();
        if (!this.sel) return;
        const def = Z.NODE_BY_TYPE.get(this.graph.nodes.find((n) => n.id === this.sel)?.type ?? '');
        if (def?.category === 'Output') return toast('The output node stays');
        this.graph.nodes = this.graph.nodes.filter((n) => n.id !== this.sel);
        this.graph.links = this.graph.links.filter((l) => l.from !== this.sel && l.to !== this.sel);
        this.sel = null;
        this.edited();
      } else if (ev.code === 'Space') {
        ev.preventDefault(); ev.stopPropagation();
        const r = this.canvasEl.getBoundingClientRect();
        this.palette(r.left + r.width / 2 - 100, r.top + 60);
      } else if (ev.code === 'Escape') { ev.stopPropagation(); this.toggle(false); }
    }, true);
  }

  private applyPan() {
    this.worldEl.style.transform = `translate(${this.pan.x}px, ${this.pan.y}px) scale(${this.pan.k})`;
    this.drawWires();
  }

  private select(id: string | null) {
    this.sel = id;
    for (const el of this.worldEl.querySelectorAll('.node')) el.classList.toggle('sel', (el as HTMLElement).dataset.node === id);
  }

  palette(x: number, y: number) {
    this.el.querySelector('.pal')?.remove();
    const r = this.canvasEl.getBoundingClientRect();
    const pal = h('div', { class: 'pal', style: `left:${Math.min(x - r.left, r.width - 240)}px;top:${Math.min(y - r.top, r.height - 350)}px` });
    const q = h('input', { placeholder: 'Search nodes' }) as HTMLInputElement;
    const list = h('div', {});
    const at = { x: (x - r.left - this.pan.x) / this.pan.k, y: (y - r.top - this.pan.y) / this.pan.k };
    const fill = () => {
      const s = q.value.toLowerCase();
      list.replaceChildren(...Z.NODE_DEFS.filter((d) => d.category !== 'Output' || !this.graph.nodes.some((n) => Z.NODE_BY_TYPE.get(n.type)?.category === 'Output'))
        .filter((d) => !s || d.label.toLowerCase().includes(s) || d.category.toLowerCase().includes(s) || d.type.toLowerCase().includes(s))
        .map((d, i) => {
          const it = h('div', { class: 'pi' + (i === 0 && s ? ' on' : ''), title: d.help ?? '' }, d.label, h('small', {}, d.category));
          it.onclick = () => this.addNode(d.type, at.x, at.y);
          return it;
        }));
    };
    q.oninput = fill;
    q.onkeydown = (ev) => {
      ev.stopPropagation();
      if (ev.key === 'Enter') (list.firstElementChild as HTMLElement | null)?.click();
      if (ev.key === 'Escape') pal.remove();
    };
    fill();
    pal.append(q, list);
    this.canvasEl.append(pal);
    q.focus();
  }

  addNode(type: string, x = 100, y = 100) {
    let i = 1;
    while (this.graph.nodes.some((n) => n.id === type + i)) i++;
    const id = type + i;
    this.graph.nodes.push({ id, type, x: Math.round(x), y: Math.round(y) });
    this.el.querySelector('.pal')?.remove();
    this.sel = id;
    this.edited();
    return id;
  }

  connect(from: string, out: string, to: string, inp: string) {
    if (from === to) return;
    this.graph.links = this.graph.links.filter((l) => !(l.to === to && l.in === inp));
    this.graph.links.push({ from, out, to, in: inp });
    this.edited();
  }

  private renderGraph() {
    this.worldEl.textContent = '';
    for (const n of this.graph.nodes) {
      const def = Z.NODE_BY_TYPE.get(n.type);
      if (!def) continue;
      const linkedIn = new Set(this.graph.links.filter((l) => l.to === n.id).map((l) => l.in));
      const ins = h('div', { class: 'ins' }, ...def.inputs.map((p) => {
        const dot = h('span', { class: 'dot' + (linkedIn.has(p.name) ? ' linked' : ''), 'data-in': p.name, 'data-id': n.id });
        dot.onpointerdown = (ev) => {
          ev.stopPropagation();
          // pull an existing link off this input and carry it
          const l = this.graph.links.find((q) => q.to === n.id && q.in === p.name);
          if (l) { this.graph.links = this.graph.links.filter((q) => q !== l); this.startDragLink(l.from, l.out, ev); this.edited(); }
        };
        let val: Node | null = null;
        const isNum = !linkedIn.has(p.name) && (p.type === 'float' || (p.type === 'auto' && typeof p.default === 'number'));
        if (isNum) {
          const cur = n.inputs?.[p.name] ?? (typeof p.default === 'number' ? p.default : 0);
          const inp = h('input', { value: String(cur) }) as HTMLInputElement;
          inp.onkeydown = (ev) => ev.stopPropagation();
          inp.onpointerdown = (ev) => ev.stopPropagation();
          inp.onchange = () => { n.inputs = { ...(n.inputs ?? {}), [p.name]: Number(inp.value) || 0 }; this.edited(false); };
          val = inp;
        }
        return h('div', { class: 'pin' }, dot, p.name, val);
      }));
      const outs = h('div', { class: 'outs' }, ...def.outputs.map((o) => {
        const dot = h('span', { class: 'dot', 'data-out': o.name, 'data-id': n.id });
        dot.onpointerdown = (ev) => { ev.stopPropagation(); this.startDragLink(n.id, o.name, ev); };
        return h('div', { class: 'pin' }, o.name, dot);
      }));
      const params = (def.params ?? []).map((p) => this.paramEditor(n, p));
      const el = h('div', { class: 'node' + (n.id === this.sel ? ' sel' : ''), 'data-node': n.id, style: `left:${n.x ?? 0}px;top:${n.y ?? 0}px` },
        h('div', { class: 'nh', 'data-id': n.id, title: def.help ?? def.type }, h('i', { style: `background:${CAT_COLOR[def.category]}` }), def.label),
        h('div', { class: 'ports' }, ins, outs),
        params.length ? h('div', { class: 'np' }, ...params) : null);
      this.worldEl.append(el);
    }
    this.applyPan();
  }

  private paramEditor(n: Z.GraphNode, p: Z.ParamDef): HTMLElement {
    const cur = n.params?.[p.name] ?? p.default;
    const set = (v: unknown) => { n.params = { ...(n.params ?? {}), [p.name]: v }; this.edited(p.kind === 'enum' || p.kind === 'ramp'); };
    let input: HTMLElement;
    const stop = (el: HTMLElement) => { el.onkeydown = (ev) => ev.stopPropagation(); el.onpointerdown = (ev) => ev.stopPropagation(); return el; };
    switch (p.kind) {
      case 'color': { const i = h('input', { type: 'color', value: String(cur) }) as HTMLInputElement; i.onchange = () => set(i.value); input = i; break; }
      case 'number': { const i = h('input', { value: String(cur) }) as HTMLInputElement; i.onchange = () => set(Number(i.value) || 0); input = i; break; }
      case 'boolean': { const i = h('input', { type: 'checkbox' }) as HTMLInputElement; i.checked = !!cur; i.onchange = () => set(i.checked); input = i; break; }
      case 'enum': { const s = h('select', {}, ...(p.options ?? []).map((o) => h('option', { value: o, selected: o === cur ? 'selected' : undefined }, o))) as HTMLSelectElement; s.onchange = () => set(s.value); input = s; break; }
      case 'ramp': {
        const stops = (Array.isArray(cur) ? cur : []) as [number, string][];
        const wrap = h('div', { style: 'display:flex;gap:2px;flex-wrap:wrap' });
        stops.forEach((s, i) => {
          const c = h('input', { type: 'color', value: s[1], title: `stop at ${s[0]}` }) as HTMLInputElement;
          c.onchange = () => { const q = stops.map((x) => [...x]); q[i][1] = c.value; set(q); };
          wrap.append(c);
        });
        const at = h('input', { value: stops.map((s) => s[0]).join(' '), title: 'stop positions (0..1)', style: 'width:100%' }) as HTMLInputElement;
        at.onchange = () => { const pos = at.value.split(/[ ,]+/).map(Number); set(pos.map((x, i) => [x, stops[i]?.[1] ?? '#ffffff'])); };
        wrap.append(at);
        input = wrap;
        break;
      }
      default: {
        const v = Array.isArray(cur) ? (cur as number[]).join(', ') : String(cur);
        const i = h('input', { value: v }) as HTMLInputElement;
        i.onchange = () => set(p.kind === 'vec2' || p.kind === 'vec3' ? i.value.split(/[ ,]+/).map(Number) : i.value);
        input = i;
      }
    }
    return h('label', {}, p.name, stop(input));
  }

  private portPos(sel: string): { x: number; y: number } | null {
    const el = this.worldEl.querySelector(sel) as HTMLElement | null;
    if (!el) return null;
    const r = el.getBoundingClientRect(), c = this.canvasEl.getBoundingClientRect();
    return { x: r.left + r.width / 2 - c.left, y: r.top + r.height / 2 - c.top };
  }

  private curve(a: { x: number; y: number }, b: { x: number; y: number }) {
    const dx = Math.max(40, Math.abs(b.x - a.x) * 0.5);
    return `M${a.x},${a.y} C${a.x + dx},${a.y} ${b.x - dx},${b.y} ${b.x},${b.y}`;
  }

  private drawWires() {
    const paths: string[] = [];
    for (const l of this.graph.links) {
      const a = this.portPos(`.dot[data-id="${l.from}"][data-out="${l.out}"]`);
      const b = this.portPos(`.dot[data-id="${l.to}"][data-in="${l.in}"]`);
      if (a && b) paths.push(`<path d="${this.curve(a, b)}" stroke="#3dfa9a" stroke-opacity=".75" stroke-width="2" fill="none"/>`);
    }
    this.wires.innerHTML = paths.join('');
    if (this.dragLink) this.wires.append(this.dragLink.path);
  }

  private startDragLink(from: string, out: string, ev: PointerEvent) {
    const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    path.setAttribute('stroke', '#ffc23d'); path.setAttribute('stroke-width', '2'); path.setAttribute('fill', 'none');
    this.dragLink = { from, out, path };
    this.wires.append(path);
    this.canvasEl.setPointerCapture(ev.pointerId);
    this.updateDragLink(ev);
  }
  private updateDragLink(ev: PointerEvent) {
    const d = this.dragLink!;
    const a = this.portPos(`.dot[data-id="${d.from}"][data-out="${d.out}"]`);
    const c = this.canvasEl.getBoundingClientRect();
    if (a) d.path.setAttribute('d', this.curve(a, { x: ev.clientX - c.left, y: ev.clientY - c.top }));
  }
  private endDragLink(ev: PointerEvent) {
    const d = this.dragLink!;
    this.dragLink = null;
    d.path.remove();
    // find an input dot under the pointer (pointer capture hides it from ev.target)
    for (const dot of this.worldEl.querySelectorAll('.dot[data-in]')) {
      const r = (dot as HTMLElement).getBoundingClientRect();
      if (ev.clientX >= r.left - 8 && ev.clientX <= r.right + 8 && ev.clientY >= r.top - 8 && ev.clientY <= r.bottom + 8) {
        this.connect(d.from, d.out, (dot as HTMLElement).dataset.id!, (dot as HTMLElement).dataset.in!);
        return;
      }
    }
    this.drawWires();
  }
}
