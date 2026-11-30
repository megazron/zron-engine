import * as Z from '../engine/index';
import { Transform, MeshRenderer, Light, Camera, Script, allComponentTypes, getScript, scriptNames, type Entity, type FieldSpec } from '../engine/index';
import type { Editor } from './editor';
import { icon } from './icons';

export const h = <K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Record<string, any> = {}, ...kids: (Node | string | null | undefined | false)[]) => {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'class') el.className = v;
    else if (k.startsWith('on')) (el as any)[k.toLowerCase()] = v;
    else if (k === 'style') el.style.cssText = v;
    else if (v !== undefined && v !== false) el.setAttribute(k, String(v));
  }
  for (const c of kids) if (c !== null && c !== undefined && c !== false) el.append(c as any);
  return el;
};

export function menu(x: number, y: number, items: ({ label: string; run: () => void; icon?: string } | string)[]) {
  document.querySelector('.menu')?.remove();
  const m = h('div', { class: 'menu', style: `left:${x}px;top:${y}px` });
  for (const it of items) {
    if (typeof it === 'string') m.append(h('div', { class: 'mh' }, it));
    else {
      const row = h('div', { class: 'mi', onclick: () => { m.remove(); it.run(); } });
      if (it.icon) row.append(icon(it.icon));
      row.append(it.label);
      m.append(row);
    }
  }
  document.body.append(m);
  const r = m.getBoundingClientRect();
  if (r.bottom > innerHeight) m.style.top = Math.max(4, innerHeight - r.height - 4) + 'px';
  if (r.right > innerWidth) m.style.left = Math.max(4, innerWidth - r.width - 4) + 'px';
  setTimeout(() => window.addEventListener('pointerdown', function off(e) {
    if (!m.contains(e.target as Node)) { m.remove(); window.removeEventListener('pointerdown', off); }
  }), 0);
}

export function toast(msg: string) {
  const t = h('div', { class: 'toast' }, msg);
  document.body.append(t);
  setTimeout(() => { t.style.opacity = '0'; setTimeout(() => t.remove(), 300); }, 2200);
}

export const ADD_ITEMS = (ed: Editor) => [
  'Shapes',
  { label: 'Cube', icon: 'cube', run: () => ed.addEntity('box') },
  { label: 'Sphere', icon: 'sphere', run: () => ed.addEntity('sphere') },
  { label: 'Capsule', icon: 'sphere', run: () => ed.addEntity('capsule') },
  { label: 'Cylinder', icon: 'cube', run: () => ed.addEntity('cylinder') },
  { label: 'Plane', icon: 'plane', run: () => ed.addEntity('plane') },
  'Scene',
  { label: 'Empty', icon: 'empty', run: () => ed.addEntity('empty') },
  { label: 'Point light', icon: 'light', run: () => ed.addEntity('light') },
  { label: 'Spot light', icon: 'light', run: () => ed.addEntity('spot') },
  { label: 'Sun (directional)', icon: 'light', run: () => ed.addEntity('sun') },
  { label: 'Camera', icon: 'camera', run: () => ed.addEntity('camera') },
  { label: 'Player (third person)', icon: 'player', run: () => ed.addEntity('player') },
  'World',
  { label: 'Terrain', icon: 'plane', run: () => addTerrain(ed) },
  '2D',
  { label: 'Sprite', icon: 'plane', run: () => ed.addEntity('sprite') },
  { label: 'Tilemap', icon: 'plane', run: () => ed.addEntity('tilemap') },
  { label: '2D player (platformer)', icon: 'player', run: () => ed.addEntity('player2d') },
  { label: '2D camera', icon: 'camera', run: () => ed.addEntity('camera2d') },
  { label: '2D physics box', icon: 'cube', run: () => ed.addEntity('box2d') },
];

function addTerrain(ed: Editor) {
  let e = 0 as Entity;
  ed.change(() => {
    e = ed.world.create('Terrain');
    ed.world.add(e, Transform, { position: [0, 0, 0] });
    ed.world.add(e, Z.Terrain);
    ed.select(e);
  });
  // New terrain starts as hills up to 30 m tall. Once it is built, sink it so its surface at the scene origin is at
  // y = 0: a level that is already there (and its player) then stands on the ground instead of under it.
  const t0 = performance.now();
  const sink = () => {
    const h = ed.app.terrain.data(e) ? ed.app.terrain.heightAt(0, 0) : null;
    if (h === null) { if (performance.now() - t0 < 5000) requestAnimationFrame(sink); return; }
    const t = ed.world.get(e, Transform);
    if (!t || Math.abs(h) < 0.01) return;
    t.position[1] -= h;
    ed.world.changed(e, Transform);
  };
  requestAnimationFrame(sink);
}

// ---------------- hierarchy ----------------
export class Hierarchy {
  readonly el = h('div', { class: 'tree' });
  private collapsed = new Set<Entity>();
  private renaming: Entity | 0 = 0;
  private dragging: Entity | 0 = 0;

  constructor(private ed: Editor) {
    for (const ev of ['scene', 'select', 'project', 'play']) ed.on(ev, () => this.render());
    this.el.addEventListener('dragover', (e) => e.preventDefault());
    this.el.addEventListener('drop', (e) => {
      if (e.target === this.el && this.dragging) {
        const d = this.dragging;
        ed.change(() => ed.world.setParent(d, 0));
      }
    });
  }

  render() {
    const w = this.ed.world;
    this.el.textContent = '';
    if (!w.roots().length) {
      this.el.append(h('div', { class: 'empty' }, 'Empty scene. Use + Add, or drag a shape from Assets into the viewport.'));
      return;
    }
    const row = (e: Entity, depth: number) => {
      const kids = w.children(e);
      const open = !this.collapsed.has(e);
      const kind = w.has(e, Light) ? 'light' : w.has(e, Camera) ? 'camera' : w.has(e, Script) && w.get(e, Script)!.name === 'ThirdPerson' ? 'player' : w.has(e, MeshRenderer) ? (w.get(e, MeshRenderer)!.shape === 'model' ? 'model' : 'cube') : 'empty';
      const r = h('div', {
        class: 'row' + (this.ed.selection === e ? ' sel' : this.ed.selected.has(e) ? ' sel2' : '') + (w.isEnabled(e) ? '' : ' off'),
        style: `padding-left:${6 + depth * 14}px`,
        draggable: 'true',
        'data-e': e,
      });
      const tw = h('span', { class: 'tw' }, kids.length ? (open ? '▾' : '▸') : '');
      tw.onclick = (ev) => { ev.stopPropagation(); open ? this.collapsed.add(e) : this.collapsed.delete(e); this.render(); };
      r.append(tw, icon(kind, 'ic'));
      if (this.renaming === e) {
        const inp = h('input', { value: w.name(e) }) as HTMLInputElement;
        const done = (ok: boolean) => {
          if (!this.renaming) return;
          this.renaming = 0;
          if (ok && inp.value.trim() && inp.value !== w.name(e)) this.ed.change(() => w.rename(e, inp.value.trim()));
          else this.render();
        };
        inp.onkeydown = (k) => { if (k.key === 'Enter') done(true); if (k.key === 'Escape') done(false); k.stopPropagation(); };
        inp.onblur = () => done(true);
        r.append(inp);
        setTimeout(() => { inp.focus(); inp.select(); });
      } else r.append(h('span', { class: 'nm' }, w.name(e)));
      if (w.prefabOf(e)) r.append(h('span', { class: 'pf' }, 'prefab'));
      r.onclick = (ev: MouseEvent) => this.ed.select(e, ev.shiftKey || ev.ctrlKey || ev.metaKey);
      r.ondblclick = () => { this.renaming = e; this.render(); };
      r.oncontextmenu = (ev) => {
        ev.preventDefault();
        this.ed.select(e);
        menu(ev.clientX, ev.clientY, [
          { label: 'Rename', run: () => { this.renaming = e; this.render(); } },
          { label: 'Duplicate', run: () => this.ed.duplicate() },
          { label: w.selfEnabled(e) ? 'Disable' : 'Enable', run: () => this.ed.change(() => w.setEnabled(e, !w.selfEnabled(e))) },
          { label: 'Unparent', run: () => this.ed.change(() => w.setParent(e, 0)) },
          { label: 'Save as prefab', run: () => { Z.registerPrefab(Z.makePrefab(w, e)); this.ed.emit('assets'); toast(`Prefab "${w.name(e)}" saved to Assets`); } },
          { label: 'Delete', run: () => this.ed.remove() },
        ]);
      };
      r.ondragstart = (ev) => { this.dragging = e; ev.dataTransfer!.setData('text/zron-entity', String(e)); };
      r.ondragover = (ev) => { ev.preventDefault(); r.classList.add('dropin'); };
      r.ondragleave = () => r.classList.remove('dropin');
      r.ondrop = (ev) => {
        ev.preventDefault();
        ev.stopPropagation();
        r.classList.remove('dropin');
        const d = this.dragging;
        this.dragging = 0;
        if (d && d !== e) this.ed.change(() => w.setParent(d, e));
      };
      this.el.append(r);
      if (open) for (const c of kids) row(c, depth + 1);
    };
    for (const e of w.roots()) row(e, 0);
  }
}

// ---------------- inspector ----------------
export class Inspector {
  readonly el = h('div', { class: 'insp' });
  private closed = new Set<string>();

  constructor(private ed: Editor) {
    for (const ev of ['select', 'scene', 'project', 'play']) ed.on(ev, () => this.render());
    ed.on('transform', () => this.refreshTransform());
  }

  private numInput(get: () => number, set: (v: number) => void, spec: Partial<FieldSpec> = {}, axis = '') {
    const inp = h('input', { class: 'num ' + axis, value: fmt(get()) }) as HTMLInputElement;
    const step = spec.step ?? (spec.kind === 'int' ? 1 : 0.1);
    const clampV = (v: number) => Math.min(spec.max ?? Infinity, Math.max(spec.min ?? -Infinity, spec.kind === 'int' ? Math.round(v) : v));
    let sx = 0, sv = 0, moved = false, drag = false;
    inp.onpointerdown = (e) => {
      if (document.activeElement === inp) return;
      e.preventDefault();
      drag = true; moved = false; sx = e.clientX; sv = get();
      inp.setPointerCapture(e.pointerId);
      this.ed.beginChange();
    };
    inp.onpointermove = (e) => {
      if (!drag) return;
      const dx = e.clientX - sx;
      if (Math.abs(dx) > 2) moved = true;
      if (!moved) return;
      const v = clampV(sv + Math.round(dx / 3) * step * (e.shiftKey ? 10 : 1));
      set(Math.round(v * 1000) / 1000);
      inp.value = fmt(get());
    };
    inp.onpointerup = () => {
      if (!drag) return;
      drag = false;
      this.ed.endChange();
      if (!moved) { inp.focus(); inp.select(); }
    };
    inp.onkeydown = (e) => { e.stopPropagation(); if (e.key === 'Enter') inp.blur(); };
    inp.onchange = () => {
      const v = Number(inp.value);
      if (Number.isFinite(v)) this.ed.change(() => set(clampV(v)));
      inp.value = fmt(get());
    };
    (inp as any).refresh = () => { if (document.activeElement !== inp) inp.value = fmt(get()); };
    return inp;
  }

  private field(type: Z.ComponentType, e: Entity, key: string, spec: FieldSpec, data: any) {
    const w = this.ed.world;
    const commit = () => w.changed(e, type);
    const ch = (fn: () => void) => this.ed.change(() => { fn(); commit(); });
    switch (spec.kind) {
      case 'number':
      case 'int':
        return this.numInput(() => data[key], (v) => { data[key] = v; commit(); }, spec);
      case 'vec2':
      case 'vec3':
      case 'quat': {
        const n = spec.kind === 'vec2' ? 2 : spec.kind === 'vec3' ? 3 : 4;
        const box = h('div', { class: spec.kind === 'vec2' ? 'v2' : 'v3' });
        for (let i = 0; i < n; i++) box.append(this.numInput(() => data[key][i], (v) => { data[key][i] = v; commit(); }, spec, ['x', 'y', 'z', ''][i]));
        return box;
      }
      case 'boolean': {
        const c = h('input', { type: 'checkbox' }) as HTMLInputElement;
        c.checked = !!data[key];
        c.onchange = () => ch(() => (data[key] = c.checked));
        return c;
      }
      case 'color': {
        const c = h('input', { type: 'color', value: data[key] }) as HTMLInputElement;
        c.onfocus = () => this.ed.beginChange();
        c.oninput = () => { data[key] = c.value; commit(); };
        c.onchange = () => this.ed.endChange();
        return c;
      }
      case 'enum': {
        const s = h('select', { class: 'sel' }) as HTMLSelectElement;
        for (const o of spec.options ?? []) s.append(h('option', { value: o, selected: data[key] === o }, o));
        s.onchange = () => ch(() => (data[key] = s.value));
        return s;
      }
      case 'json': {
        const t = h('textarea', { class: 'json', spellcheck: 'false' }) as HTMLTextAreaElement;
        t.value = JSON.stringify(data[key], null, 1);
        t.onkeydown = (e) => e.stopPropagation();
        t.onchange = () => {
          try { const v = JSON.parse(t.value || 'null'); t.classList.remove('bad'); ch(() => (data[key] = v)); }
          catch { t.classList.add('bad'); }
        };
        return t;
      }
      case 'asset': {
        const s = h('select', { class: 'sel' }) as HTMLSelectElement;
        s.append(h('option', { value: '' }, '(none)'));
        const want = key === 'model' ? /\.(glb|gltf)$/i : key === 'map' ? /\.(png|jpe?g|webp|ktx2)$/i : key === 'clip' ? /\.(mp3|ogg|wav|m4a)$/i : /./;
        const opts = new Set(this.ed.assets.filter((a) => want.test(a.name)).map((a) => a.url));
        if (data[key]) opts.add(data[key]);
        for (const o of opts) s.append(h('option', { value: o, selected: data[key] === o }, o.replace(/^assets\//, '')));
        s.onchange = () => ch(() => (data[key] = s.value));
        return s;
      }
      default: {
        if (type === Script && key === 'name') {
          const s = h('select', { class: 'sel' }) as HTMLSelectElement;
          s.append(h('option', { value: '' }, '(none)'));
          for (const n of scriptNames()) s.append(h('option', { value: n, selected: data[key] === n }, n));
          s.onchange = () => ch(() => { data.name = s.value; data.props = {}; });
          return s;
        }
        const t = h('input', { class: 'txt', value: data[key] ?? '' }) as HTMLInputElement;
        t.onkeydown = (e) => e.stopPropagation();
        t.onchange = () => ch(() => (data[key] = t.value));
        return t;
      }
    }
  }

  private refreshTransform() {
    this.el.querySelectorAll<HTMLInputElement>('.comp[data-c=Transform] .num').forEach((i) => (i as any).refresh?.());
  }

  render() {
    const ed = this.ed, w = ed.world, e = ed.selection;
    this.el.textContent = '';
    if (!e || !w.exists(e)) {
      this.renderSceneSettings();
      return;
    }
    const nameIn = h('input', { class: 'txt', value: w.name(e) }) as HTMLInputElement;
    nameIn.onkeydown = (k) => k.stopPropagation();
    nameIn.onchange = () => ed.change(() => w.rename(e, nameIn.value));
    const en = h('input', { type: 'checkbox' }) as HTMLInputElement;
    en.checked = w.selfEnabled(e);
    en.onchange = () => ed.change(() => w.setEnabled(e, en.checked));
    const tags = h('input', { class: 'txt', value: w.tags(e).join(', '), placeholder: 'tags, comma separated' }) as HTMLInputElement;
    tags.onkeydown = (k) => k.stopPropagation();
    tags.onchange = () => ed.change(() => {
      for (const t of w.tags(e)) w.untag(e, t);
      for (const t of tags.value.split(',').map((s) => s.trim()).filter(Boolean)) w.tag(e, t);
    });
    this.el.append(h('div', { class: 'ent' }, en, nameIn, h('span', { style: 'color:var(--muted)' }, 'tags'), tags));
    for (const { type, data } of w.componentsOf(e)) {
      const box = h('div', { class: 'comp' + (this.closed.has(type.name) ? ' closed' : ''), 'data-c': type.name });
      const x = h('button', { class: 'x', title: 'Remove component' }, '✕');
      x.onclick = (ev) => { ev.stopPropagation(); ed.change(() => w.remove(e, type)); };
      const head = h('header', {}, h('span', { style: 'color:var(--dim)' }, this.closed.has(type.name) ? '▸' : '▾'), type.name, h('span', { class: 'grow' }), x);
      head.onclick = () => { this.closed.has(type.name) ? this.closed.delete(type.name) : this.closed.add(type.name); this.render(); };
      const fields = h('div', { class: 'fields' });
      for (const [k, spec] of Object.entries(type.schema)) {
        if (spec.hidden) continue;
        if (type === Script && k === 'props') continue;
        fields.append(h('label', { title: spec.label ?? k }, spec.label ?? k), this.field(type, e, k, spec, data));
      }
      // script props come from the script's declaration
      if (type === Script) {
        const def = getScript(data.name);
        if (data.name && !def) fields.append(h('label', {}, ''), h('span', { style: 'color:var(--amber)' }, 'script not found in this project'));
        for (const [k, spec] of Object.entries(def?.props ?? {})) {
          if (!(k in data.props)) data.props[k] = JSON.parse(JSON.stringify((spec as FieldSpec).default));
          fields.append(h('label', {}, (spec as FieldSpec).label ?? k), this.field(type, e, k, spec as FieldSpec, data.props));
        }
      }
      box.append(head, fields);
      this.el.append(box);
    }
    const add = h('button', { class: 'btn addc' }, icon('plus'), 'Add component');
    add.onclick = (ev) => {
      const have = new Set(w.componentsOf(e).map((c) => c.type.name));
      const types = allComponentTypes().filter((t) => !have.has(t.name));
      const cats = [...new Set(types.map((t) => t.category))];
      const items: any[] = [];
      for (const c of cats) {
        items.push(c);
        for (const t of types.filter((t) => t.category === c)) items.push({ label: t.name, run: () => ed.change(() => { w.add(e, t); }) });
      }
      const r = (ev.target as HTMLElement).getBoundingClientRect();
      menu(r.left, r.bottom + 4, items);
    };
    this.el.append(add);
  }

  /** With nothing selected the inspector edits the scene's render settings. */
  private renderSceneSettings() {
    const s = this.ed.app.renderer.settings as any;
    const apply = () => this.ed.app.renderer.apply();
    this.el.append(h('div', { class: 'section-title' }, 'Scene: rendering'));
    const f = h('div', { class: 'fields' });
    const row = (label: string, el: HTMLElement) => f.append(h('label', {}, label), el);
    const sel = (obj: any, key: string, opts: string[]) => {
      const el = h('select', { class: 'sel' }) as HTMLSelectElement;
      for (const o of opts) el.append(h('option', { value: o, selected: obj[key] === o }, o));
      el.onchange = () => this.ed.change(() => { obj[key] = el.value; apply(); });
      return el;
    };
    const num = (obj: any, key: string, spec: Partial<FieldSpec> = {}) => this.numInput(() => obj[key], (v) => { obj[key] = v; apply(); }, { step: 0.05, ...spec });
    const chk = (obj: any, key: string) => {
      const c = h('input', { type: 'checkbox' }) as HTMLInputElement;
      c.checked = !!obj[key];
      c.onchange = () => this.ed.change(() => { obj[key] = c.checked; apply(); });
      return c;
    };
    const col = (obj: any, key: string) => {
      const c = h('input', { type: 'color', value: obj[key] }) as HTMLInputElement;
      c.onchange = () => this.ed.change(() => { obj[key] = c.value; apply(); });
      return c;
    };
    row('tonemapping', sel(s, 'toneMapping', ['agx', 'aces', 'neutral', 'none']));
    row('exposure', num(s, 'exposure', { min: 0 }));
    row('environment', sel(s, 'environment', ['sky', 'room']));
    row('env intensity', num(s, 'envIntensity', { min: 0 }));
    row('shadows', chk(s, 'shadows'));
    row('bloom', chk(s.bloom, 'enabled'));
    row('bloom strength', num(s.bloom, 'strength', { min: 0 }));
    row('bloom threshold', num(s.bloom, 'threshold', { min: 0 }));
    row('ambient occlusion', chk(s.ao, 'enabled'));
    row('contrast', num(s.grade, 'contrast', { min: 0, step: 0.01 }));
    row('saturation', num(s.grade, 'saturation', { min: 0, step: 0.01 }));
    row('temperature', num(s.grade, 'temperature', { step: 0.05 }));
    row('vignette', num(s.grade, 'vignette', { min: 0, step: 0.02 }));
    row('fog', chk(s.fog, 'enabled'));
    row('fog colour', col(s.fog, 'color'));
    row('fog far', num(s.fog, 'far', { min: 1, step: 1 }));
    this.el.append(f);
    this.el.append(h('div', { class: 'empty' }, 'Select an entity to edit its components. Shortcuts: W move, E rotate, R scale, F focus, Ctrl+D duplicate, Del delete, Ctrl+Z / Ctrl+Y undo and redo, Ctrl+P play.'));
  }
}

function fmt(v: number) {
  if (v === undefined || v === null || Number.isNaN(v)) return '0';
  return String(Math.round(v * 1000) / 1000);
}

// ---------------- console ----------------
export class Console {
  readonly el = h('div', { class: 'console' });
  add(kind: string, msg: string) {
    const t = new Date().toTimeString().slice(0, 8);
    this.el.append(h('div', { class: kind }, `${t}  ${msg}`));
    while (this.el.childElementCount > 300) this.el.firstElementChild!.remove();
    this.el.scrollTop = this.el.scrollHeight;
  }
}

// ---------------- scripts ----------------
export const SCRIPT_TEMPLATE = (name: string) => `// Runs in the editor and in builds. Edit and press Ctrl+S: running instances hot-reload and keep their state.
zron.defineScript('${name}', {
  props: {
    speed: { kind: 'number', default: 2 },
  },
  start(ctx) {
    ctx.state.t = 0;
  },
  update(ctx, dt) {
    ctx.state.t += dt;
    ctx.transform.position[1] = 1 + Math.sin(ctx.state.t * ctx.props.speed) * 0.5;
  },
});
`;

export class ScriptPanel {
  readonly el = h('div', { class: 'code' });
  private list = h('div', { class: 'list' });
  private area = h('textarea', { spellcheck: 'false', placeholder: 'Pick or create a script' }) as HTMLTextAreaElement;
  current = '';

  constructor(private ed: Editor) {
    this.el.append(this.list, this.area);
    ed.on('project', () => { this.current = Object.keys(ed.scripts)[0] ?? ''; this.render(); });
    this.area.onkeydown = (e) => {
      e.stopPropagation();
      if (e.key === 's' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); this.save(); }
      if (e.key === 'Tab') { e.preventDefault(); document.execCommand('insertText', false, '  '); }
    };
    this.render();
  }

  save() {
    if (!this.current) return;
    this.ed.scripts[this.current] = this.area.value;
    this.ed.runScripts(this.current);
    this.ed.dirty = true;
    this.ed.emit('select');
  }

  render() {
    this.list.textContent = '';
    const add = h('button', { class: 'btn', style: 'margin:8px;width:calc(100% - 16px);justify-content:center' }, icon('plus'), 'New script');
    add.onclick = () => {
      let n = 'MyScript', i = 2;
      while (this.ed.scripts[n] || getScript(n)) n = `MyScript${i++}`;
      this.ed.scripts[n] = SCRIPT_TEMPLATE(n);
      this.ed.runScripts(n);
      this.current = n;
      this.render();
    };
    this.list.append(add);
    for (const n of Object.keys(this.ed.scripts)) {
      const r = h('div', { class: 'row' + (n === this.current ? ' sel' : ''), style: 'padding-left:10px' }, icon('script', 'ic'), h('span', { class: 'nm' }, n));
      r.onclick = () => { this.current = n; this.render(); };
      this.list.append(r);
    }
    this.list.append(h('div', { class: 'section-title' }, 'Built in'));
    for (const n of scriptNames().filter((n) => !(n in this.ed.scripts))) this.list.append(h('div', { class: 'row off', style: 'padding-left:10px' }, icon('script', 'ic'), h('span', { class: 'nm' }, n)));
    this.area.value = this.current ? this.ed.scripts[this.current] ?? '' : '';
    this.area.disabled = !this.current;
  }
}
