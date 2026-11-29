import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { TransformControls } from 'three/examples/jsm/controls/TransformControls.js';
import * as Z from '../engine/index';
import { App, Transform, MeshRenderer, Light, Camera, Collider, RigidBody, Script, loadScene, serializeScene, type Entity, type SceneData } from '../engine/index';

export type Tool = 'translate' | 'rotate' | 'scale';

export interface ProjectAsset {
  name: string;
  type: string;
  size: number;
  url: string;
}

export interface Project {
  format: 'zron-project';
  version: number;
  /** Engine version that saved it. */
  engine?: string;
  scenes?: { name: string }[];
  name: string;
  scene: SceneData;
  scripts: Record<string, string>;
  /** The game spec the scene was built from (Text to Game projects only). */
  spec?: Z.GameSpec;
}

/**
 * The editor's model: one App whose world is the scene being edited, the selection, the undo stack,
 * play mode and the viewport (orbit camera, gizmo, picking, helpers).
 */
export class Editor {
  app!: App;
  selection: Entity | 0 = 0;
  tool: Tool = 'translate';
  space: 'local' | 'world' = 'world';
  playing = false;
  name = 'Untitled';
  scripts: Record<string, string> = {};
  /** Game spec of a Text to Game project. */
  spec: Z.GameSpec | undefined;
  assets: ProjectAsset[] = [];
  readonly listeners = new Map<string, Set<() => void>>();
  private undoStack: string[] = [];
  private redoStack: string[] = [];
  private playSnapshot: string | null = null;
  editCam!: THREE.PerspectiveCamera;
  /** The front-on orthographic camera of the 2D view. */
  editCam2d = new THREE.OrthographicCamera(-8, 8, 4.5, -4.5, 0.1, 1000);
  view2d = false;
  /** Tile painting on the selected Tilemap: the tile to paint (-1 erases), and whether painting is on. */
  paint = { on: false, tile: 0 };
  /** The camera the editor draws and picks with (3D or 2D view). */
  get cam(): THREE.PerspectiveCamera | THREE.OrthographicCamera { return this.view2d ? this.editCam2d : this.editCam; }
  orbit!: OrbitControls;
  gizmo!: TransformControls;
  private helpers = new THREE.Group();
  private grid!: THREE.GridHelper;
  private raf = 0;
  private pendingUndo: string | null = null;
  /** Called with log lines (info, warn, error) for the console panel. */
  log: (kind: 'i' | 'w' | 'e' | 'ok', msg: string) => void = () => {};
  dirty = false;

  async init(canvas: HTMLCanvasElement) {
    this.app = await Z.createApp({ canvas, render: { bloom: { enabled: true, strength: 0.3, radius: 0.5, threshold: 0.9 } } });
    Z.registerBuiltinScripts();
    const r = this.app.renderer;
    this.editCam = new THREE.PerspectiveCamera(55, 1, 0.05, 1000);
    this.editCam.position.set(7.5, 5.5, 9.5);
    r.setCamera(this.editCam);
    this.app.sync.useSceneCamera = false;
    this.orbit = new OrbitControls(this.editCam, canvas);
    this.orbit.enableDamping = true;
    this.orbit.dampingFactor = 0.12;
    this.orbit.target.set(0, 1, 0);
    this.gizmo = new TransformControls(this.editCam, canvas);
    this.gizmo.setSize(1.1);
    r.scene.add(this.gizmo.getHelper());
    this.gizmo.addEventListener('dragging-changed', (e: any) => {
      this.orbit.enabled = !e.value;
      if (e.value) this.beginChange();
      else { this.endChange(); this.groupStart = null; }
    });
    this.gizmo.addEventListener('objectChange', () => this.gizmoToTransform());
    this.grid = new THREE.GridHelper(60, 60, 0x2a3446, 0x161c27);
    (this.grid.material as THREE.Material).transparent = true;
    (this.grid.material as THREE.Material).opacity = 0.7;
    r.scene.add(this.grid, this.helpers);
    this.pickSetup(canvas);
    // tile painting: left drag on the selected tilemap paints, so the view does not pan meanwhile
    let painting = false;
    canvas.addEventListener('pointerdown', (e) => {
      if (this.playing || e.button !== 0 || !this.paint.on || !this.selection || !this.world.has(this.selection, Z.Tilemap)) return;
      painting = true;
      this.orbit.enabled = false;
      this.beginChange();
      this.paintAt(e.clientX, e.clientY, canvas);
      canvas.setPointerCapture(e.pointerId);
    });
    canvas.addEventListener('pointermove', (e) => { if (painting) this.paintAt(e.clientX, e.clientY, canvas); });
    const endPaint = () => { if (!painting) return; painting = false; this.orbit.enabled = true; this.endChange(); this.emit('scene'); };
    canvas.addEventListener('pointerup', endPaint);
    canvas.addEventListener('pointercancel', endPaint);
    Z.onScriptReload((n) => this.log('ok', `hot reloaded script ${n}`));
    const tick = () => {
      this.raf = requestAnimationFrame(tick);
      this.frame();
    };
    tick();
  }

  on(ev: string, fn: () => void) {
    let s = this.listeners.get(ev);
    if (!s) this.listeners.set(ev, (s = new Set()));
    s.add(fn);
  }
  emit(ev: string) {
    for (const f of this.listeners.get(ev) ?? []) f();
  }

  get world() {
    return this.app.world;
  }

  // ---------------- frame ----------------
  private last = performance.now();
  private frame() {
    const now = performance.now();
    if (this.playing) {
      this.app.frame(now);
    } else {
      const dt = Math.min(0.1, (now - this.last) / 1000);
      this.app.input.update();
      this.world.runPhase('late', dt);
      if (this.view2d) this.fit2d();
      this.orbit.update();
      this.updateHelpers();
      this.app.renderer.render();
      this.app.input.endFrame();
      this.app.perf.record(now - this.last, this.app.renderer.three.info as any);
      this.app.overlay.update();
    }
    this.last = now;
  }

  // ---------------- scene ----------------
  scene(): SceneData {
    return serializeScene(this.world, this.name, { render: this.app.renderer.settings });
  }

  /** Replaces the world with scene data (keeping ids so selection survives undo). */
  restore(json: string | SceneData, keepSelection = true) {
    const s: SceneData = typeof json === 'string' ? JSON.parse(json) : json;
    const sel = this.selection;
    for (const e of this.world.roots()) this.world.destroy(e);
    loadScene(this.world, s, { keepIds: true, onUnknown: (n) => this.log('w', `unknown component ${n} skipped`) });
    if (s.settings?.render) {
      Object.assign(this.app.renderer.settings, JSON.parse(JSON.stringify(s.settings.render)));
      this.app.renderer.apply();
    }
    this.select(keepSelection && this.world.exists(sel) ? sel : 0);
    this.world.runPhase('late', 0);
    this.emit('scene');
  }

  // ---------------- undo ----------------
  /** Records the state before a change. Call `endChange` after; nested calls fold into one step. */
  beginChange() {
    if (this.pendingUndo === null) this.pendingUndo = JSON.stringify(this.scene());
  }
  endChange() {
    if (this.pendingUndo === null) return;
    const now = JSON.stringify(this.scene());
    if (now !== this.pendingUndo) {
      this.undoStack.push(this.pendingUndo);
      if (this.undoStack.length > 200) this.undoStack.shift();
      // whole-scene snapshots get big with terrain data (a 513 terrain is about 1-3 MB each): keep under 48 M characters (about 96 MB in memory)
      let bytes = 0;
      for (const u of this.undoStack) bytes += u.length;
      while (bytes > 48e6 && this.undoStack.length > 1) bytes -= this.undoStack.shift()!.length;
      this.redoStack = [];
      this.dirty = true;
      this.emit('history');
    }
    this.pendingUndo = null;
  }
  /** Runs a change as one undo step. */
  change(fn: () => void) {
    if (this.playing) {
      fn();
      this.emit('scene');
      return;
    }
    this.beginChange();
    fn();
    this.endChange();
    this.emit('scene');
  }
  get canUndo() {
    return !this.playing && this.undoStack.length > 0;
  }
  get canRedo() {
    return !this.playing && this.redoStack.length > 0;
  }
  undo() {
    if (!this.canUndo) return;
    this.redoStack.push(JSON.stringify(this.scene()));
    this.restore(this.undoStack.pop()!);
    this.emit('history');
  }
  redo() {
    if (!this.canRedo) return;
    this.undoStack.push(JSON.stringify(this.scene()));
    this.restore(this.redoStack.pop()!);
    this.emit('history');
  }
  clearHistory() {
    this.undoStack = [];
    this.redoStack = [];
    this.emit('history');
  }

  // ---------------- selection + gizmo ----------------
  /** Selects a list; the first is the primary (the gizmo and the inspector follow it). */
  selectMany(list: Entity[]) {
    this.select(list[0] ?? 0);
    for (const e of list.slice(1)) this.selected.add(e);
    this.emit('select');
  }
  /** Every selected entity (the primary `selection` is one of them). Shift or Ctrl click adds and removes. */
  selected = new Set<Entity>();
  select(e: Entity | 0, additive = false) {
    if (additive && e) {
      if (this.selected.has(e) && this.selected.size > 1) { this.selected.delete(e); e = [...this.selected].pop()!; }
      else this.selected.add(e);
    } else { this.selected.clear(); if (e) this.selected.add(e); }
    this.selection = e;
    this.groupStart = null;
    this.attachGizmo();
    this.emit('select');
  }
  private attachGizmo() {
    const o = this.selection ? this.app.sync.object(this.selection) : undefined;
    if (o && !this.playing && this.world.has(this.selection, Transform)) {
      this.gizmo.attach(o);
      this.gizmo.setMode(this.tool);
      this.gizmo.setSpace(this.space);
    } else this.gizmo.detach();
  }
  setTool(t: Tool) {
    this.tool = t;
    this.gizmo.setMode(t);
    this.emit('tool');
  }
  toggleSpace() {
    this.space = this.space === 'world' ? 'local' : 'world';
    this.gizmo.setSpace(this.space);
    this.emit('tool');
  }
  /** Where every selected entity was when a gizmo drag began (multi-selection moves together). */
  private groupStart: Map<Entity, { p: THREE.Vector3; r: THREE.Euler; s: THREE.Vector3 }> | null = null;
  private gizmoToTransform() {
    const e = this.selection;
    const o = this.gizmo.object;
    if (!e || !o) return;
    const t = this.world.get(e, Transform);
    if (!t) return;
    if (this.selected.size > 1) {
      if (!this.groupStart) {
        this.groupStart = new Map();
        for (const x of this.selected) { const tx = this.world.get(x, Transform); if (tx) this.groupStart.set(x, { p: new THREE.Vector3(...tx.position), r: new THREE.Euler(...tx.rotation.map((v) => THREE.MathUtils.degToRad(v)) as [number, number, number]), s: new THREE.Vector3(...tx.scale) }); }
      }
      const s0 = this.groupStart.get(e)!;
      const dp = o.position.clone().sub(s0.p), dr = new THREE.Vector3(o.rotation.x - s0.r.x, o.rotation.y - s0.r.y, o.rotation.z - s0.r.z), ks = new THREE.Vector3(o.scale.x / (s0.s.x || 1), o.scale.y / (s0.s.y || 1), o.scale.z / (s0.s.z || 1));
      for (const [x, st] of this.groupStart) {
        if (x === e) continue;
        const tx = this.world.get(x, Transform);
        if (!tx) continue;
        tx.position = [st.p.x + dp.x, st.p.y + dp.y, st.p.z + dp.z].map(round) as any;
        tx.rotation = [st.r.x + dr.x, st.r.y + dr.y, st.r.z + dr.z].map((v) => round(THREE.MathUtils.radToDeg(v))) as any;
        tx.scale = [st.s.x * ks.x, st.s.y * ks.y, st.s.z * ks.z].map(round) as any;
        this.world.changed(x, Transform);
      }
    }
    t.position = [o.position.x, o.position.y, o.position.z].map(round) as any;
    t.rotation = [o.rotation.x, o.rotation.y, o.rotation.z].map((v) => round(THREE.MathUtils.radToDeg(v))) as any;
    t.scale = [o.scale.x, o.scale.y, o.scale.z].map(round) as any;
    this.world.changed(e, Transform);
    this.emit('transform');
  }
  focus() {
    const o = this.selection && this.app.sync.object(this.selection);
    if (!o) return;
    const box = new THREE.Box3().setFromObject(o);
    const c = box.isEmpty() ? o.getWorldPosition(new THREE.Vector3()) : box.getCenter(new THREE.Vector3());
    const size = box.isEmpty() ? 2 : Math.max(1, box.getSize(new THREE.Vector3()).length());
    if (this.view2d) { this.orbit.target.set(c.x, c.y, 0); this.editCam2d.position.set(c.x, c.y, 100); this.editCam2d.zoom = 8 / Math.max(2, size); this.editCam2d.updateProjectionMatrix(); return; }
    const dir = this.editCam.position.clone().sub(this.orbit.target).normalize();
    this.orbit.target.copy(c);
    this.editCam.position.copy(c.clone().add(dir.multiplyScalar(size * 1.6)));
  }

  /** Switches between the 3D view and a flat front-on 2D view (pan with right drag, zoom with the wheel). */
  setView2D(on: boolean) {
    if (on === this.view2d) return;
    this.view2d = on;
    const t = this.orbit.target;
    if (on) { this.editCam2d.position.set(t.x, t.y, 100); this.editCam2d.lookAt(t.x, t.y, 0); this.orbit.target.set(t.x, t.y, 0); }
    this.orbit.object = this.cam;
    this.orbit.enableRotate = !on;
    this.orbit.mouseButtons = on ? { LEFT: THREE.MOUSE.PAN, MIDDLE: THREE.MOUSE.DOLLY, RIGHT: THREE.MOUSE.PAN } : { LEFT: THREE.MOUSE.ROTATE, MIDDLE: THREE.MOUSE.DOLLY, RIGHT: THREE.MOUSE.PAN };
    (this.gizmo as any).camera = this.cam;
    this.grid.rotation.x = on ? Math.PI / 2 : 0;
    if (!this.playing) this.app.renderer.setCamera(this.cam);
    this.emit('view');
  }

  private fit2d() {
    const r = this.app.renderer, c = this.editCam2d;
    const aspect = r.width / Math.max(1, r.height), hh = 6;
    if (c.top !== hh || Math.abs(c.right - hh * aspect) > 1e-6) { c.left = -hh * aspect; c.right = hh * aspect; c.top = hh; c.bottom = -hh; c.updateProjectionMatrix(); }
  }

  /** Paints (or erases) one cell of the selected tilemap under a screen point. Returns true when it changed. */
  paintAt(clientX: number, clientY: number, canvas: HTMLCanvasElement): boolean {
    const e = this.selection;
    const T = e ? this.world.get(e, Z.Tilemap) : undefined;
    const tf = e ? this.world.get(e, Transform) : undefined;
    if (!T || !tf) return false;
    const r = canvas.getBoundingClientRect();
    const ray = new THREE.Raycaster();
    ray.setFromCamera(new THREE.Vector2(((clientX - r.left) / r.width) * 2 - 1, -((clientY - r.top) / r.height) * 2 + 1), this.cam);
    const hit = ray.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 0, 1), -tf.position[2]), new THREE.Vector3());
    if (!hit) return false;
    const cell = Z.tileAt(T, hit.x - tf.position[0], hit.y - tf.position[1]);
    if (!cell) return false;
    const i = cell[1] * T.width + cell[0];
    const data: number[] = Array.from({ length: T.width * T.height }, (_, k) => (Array.isArray(T.data) ? T.data[k] ?? -1 : -1));
    if (data[i] === this.paint.tile) return false;
    data[i] = this.paint.tile;
    T.data = data;
    this.dirty = true;
    return true;
  }

  private pickSetup(canvas: HTMLCanvasElement) {
    const ray = new THREE.Raycaster();
    let down = { x: 0, y: 0 };
    canvas.addEventListener('pointerdown', (e) => (down = { x: e.clientX, y: e.clientY }));
    canvas.addEventListener('pointerup', (e) => {
      if (this.playing || e.button !== 0 || (this.paint.on && this.selection && this.world.has(this.selection, Z.Tilemap))) return;
      if (Math.hypot(e.clientX - down.x, e.clientY - down.y) > 4) return;
      if ((this.gizmo as any).dragging || (this.gizmo as any).axis) return;
      const r = canvas.getBoundingClientRect();
      ray.setFromCamera(new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1), this.cam);
      const targets: THREE.Object3D[] = [];
      for (const n of this.app.sync.nodes.values()) targets.push(n.obj);
      targets.push(this.helpers);
      const hits = ray.intersectObjects(targets, true).filter((h) => h.object.visible && !(h.object as any).isLine);
      let ent: Entity | 0 = 0;
      for (const h of hits) {
        ent = h.object.userData.helperFor ?? this.app.sync.entityOf(h.object);
        if (ent) break;
      }
      if (e.shiftKey || e.ctrlKey || e.metaKey) { if (ent) this.select(ent, true); }
      else this.select(ent);
    });
  }

  /** Icons for lights and cameras, which have no mesh to click. */
  private updateHelpers() {
    const want = new Set<Entity>();
    for (const e of this.world.query([Transform])) if (this.world.has(e, Light) || this.world.has(e, Camera)) want.add(e);
    for (const c of [...this.helpers.children]) {
      const e = c.userData.helperFor as Entity;
      if (!want.has(e)) this.helpers.remove(c);
    }
    for (const e of want) {
      let h = this.helpers.children.find((c) => c.userData.helperFor === e) as THREE.Mesh | undefined;
      const isCam = this.world.has(e, Camera);
      if (!h || h.userData.kind !== (isCam ? 'cam' : 'light')) {
        if (h) this.helpers.remove(h);
        const geo = isCam ? new THREE.ConeGeometry(0.22, 0.4, 4).rotateX(-Math.PI / 2) : new THREE.OctahedronGeometry(0.18);
        h = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: isCam ? 0x2bb8ff : 0xffc23d, wireframe: true }));
        h.userData = { helperFor: e, kind: isCam ? 'cam' : 'light' };
        this.helpers.add(h);
      }
      const o = this.app.sync.object(e);
      if (o) {
        o.getWorldPosition(h.position);
        o.getWorldQuaternion(h.quaternion);
      }
      h.visible = this.world.isEnabled(e);
    }
  }

  // ---------------- entities ----------------
  addEntity(kind: string, at?: THREE.Vector3): Entity {
    let e: Entity = 0;
    this.change(() => {
      const w = this.world;
      const pos = at ?? this.orbit.target.clone();
      const named = (n: string) => uniqueName(w, n);
      if (kind === 'empty') {
        e = w.create(named('Empty'));
        w.add(e, Transform, { position: [round(pos.x), round(pos.y), round(pos.z)] });
      } else if (kind === 'light' || kind === 'sun' || kind === 'spot') {
        e = w.create(named(kind === 'sun' ? 'Sun' : kind === 'spot' ? 'Spot Light' : 'Point Light'));
        w.add(e, Transform, { position: [round(pos.x), round(pos.y) + 3, round(pos.z)], rotation: kind === 'light' ? [0, 0, 0] : [-55, 35, 0] });
        w.add(e, Light, kind === 'sun' ? { type: 'directional', intensity: 3, castShadow: true, shadowSize: 40 } : kind === 'spot' ? { type: 'spot', intensity: 40, range: 20, castShadow: true } : { type: 'point', intensity: 20, range: 12 });
      } else if (kind === 'camera') {
        e = w.create(named('Camera'));
        w.add(e, Transform, { position: [round(pos.x), round(pos.y) + 2, round(pos.z) + 6], rotation: [-12, 0, 0] });
        w.add(e, Camera, {});
      } else if (kind === 'sprite' || kind === 'player2d' || kind === 'box2d') {
        e = w.create(named(kind === 'sprite' ? 'Sprite' : kind === 'box2d' ? 'Crate' : 'Player 2D'));
        w.add(e, Transform, { position: [round(pos.x), round(pos.y), 0] });
        if (kind === 'box2d') {
          w.add(e, Z.Sprite, { image: 'proc:sprite-crate', sheet: [1, 1] });
          w.add(e, RigidBody, { type: 'dynamic', plane2d: true });
          w.add(e, Collider, { shape: 'box', size: [1, 1, 1] });
        } else if (kind === 'player2d') {
          w.add(e, Z.Sprite, { image: 'proc:sprite-hero', sheet: [8, 1] });
          w.add(e, Z.SpriteAnimator, { clips: Z.SPRITE_SHEETS.hero.clips });
          w.add(e, Script, { name: 'Platformer2D', props: {} });
          w.tag(e, 'player');
        } else w.add(e, Z.Sprite, { image: 'proc:sprite-coin', sheet: [6, 1] });
      } else if (kind === 'tilemap') {
        e = w.create(named('Tilemap'));
        const t = Z.tilesFromText(['', '', '', '', '', '', '   <==>      ', '', '<===========>', '#############'], { '<': Z.TILE.topLeft, '=': Z.TILE.top, '>': Z.TILE.topRight, '#': Z.TILE.ground });
        w.add(e, Transform, { position: [round(pos.x) - 6, round(pos.y) - 5, 0] });
        w.add(e, Z.Tilemap, { ...t, solid: [], allSolid: false });
        (w.get(e, Z.Tilemap) as any).solid = Array.from({ length: 32 }, (_, i) => i).filter((i) => !Z.NON_SOLID_TILES.includes(i));
      } else if (kind === 'camera2d') {
        e = w.create(named('Camera 2D'));
        w.add(e, Transform, { position: [round(pos.x), round(pos.y), 0] });
        w.add(e, Z.Camera2D, { follow: 'player' });
      } else if (kind === 'player') {
        e = w.create(named('Player'));
        w.add(e, Transform, { position: [round(pos.x), round(Math.max(0, pos.y)), round(pos.z)] });
        w.add(e, Script, { name: 'ThirdPerson', props: {} });
      } else {
        e = w.create(named(kind[0].toUpperCase() + kind.slice(1)));
        const y = kind === 'plane' ? 0 : 0.5;
        w.add(e, Transform, { position: [round(pos.x), round(Math.max(pos.y, 0) + y), round(pos.z)], scale: kind === 'plane' ? [10, 1, 10] : [1, 1, 1] });
        w.add(e, MeshRenderer, { shape: kind as any });
        w.add(e, Collider, {});
        if (kind !== 'plane') w.add(e, RigidBody, { type: 'fixed' });
      }
    });
    this.world.runPhase('late', 0);
    this.select(e);
    return e;
  }

  addModel(url: string, name: string, at?: THREE.Vector3) {
    let e: Entity = 0;
    this.change(() => {
      const pos = at ?? this.orbit.target.clone();
      e = this.world.create(uniqueName(this.world, name.replace(/\.(glb|gltf)$/i, '')));
      this.world.add(e, Transform, { position: [round(pos.x), round(Math.max(0, pos.y)), round(pos.z)] });
      this.world.add(e, MeshRenderer, { shape: 'model', model: url });
    });
    this.world.runPhase('late', 0);
    this.select(e);
  }

  /** The selection without entities whose ancestor is also selected (so a parent and its child act once). */
  private tops(): Entity[] {
    const all = [...this.selected].filter((e) => this.world.exists(e));
    return all.filter((e) => { for (let p = this.world.parent(e); p; p = this.world.parent(p)) if (this.selected.has(p)) return false; return true; });
  }

  duplicate() {
    const list = this.tops();
    if (!list.length) return;
    const copies: Entity[] = [];
    this.change(() => {
      for (const e of list) {
        const s = serializeScene(this.world, 'dup', undefined, [e]);
        const map = loadScene(this.world, s, { parent: this.world.parent(e) || undefined });
        const copy = map.get(e)!;
        this.world.rename(copy, uniqueName(this.world, this.world.name(e)));
        const t = this.world.get(copy, Transform);
        if (t) t.position[0] += 1;
        copies.push(copy);
      }
    });
    this.world.runPhase('late', 0);
    this.selectMany(copies);
  }

  remove() {
    const list = this.tops();
    if (!list.length) return;
    this.change(() => { for (const e of list) if (this.world.exists(e)) this.world.destroy(e); });
    this.select(0);
  }

  // ---------------- play mode ----------------
  play() {
    if (this.playing) return this.stop();
    this.playSnapshot = JSON.stringify(this.scene());
    this.playing = true;
    this.gizmo.detach();
    this.helpers.visible = false;
    this.grid.visible = false;
    this.orbit.enabled = false;
    this.app.sync.useSceneCamera = true;
    // start from a clean world so scripts start, bodies are built and nothing from edit mode leaks
    this.restore(this.playSnapshot, false);
    this.app.input.enabled = true;
    this.app.resetClock();
    // compile what play mode will draw (scripts may add objects on their first frame, so run one first)
    this.app.frame(performance.now());
    void this.app.prewarm().then((r) => {
      this.app.resetClock();
      this.log('i', `prewarmed ${r.programsAfter} shader programs in ${r.ms.toFixed(0)} ms`);
    });
    this.log('ok', 'play mode: scripts and physics running (Esc or Stop to return)');
    this.emit('play');
  }

  stop() {
    if (!this.playing) return;
    this.playing = false;
    if (document.pointerLockElement) document.exitPointerLock();
    const snap = this.playSnapshot!;
    this.playSnapshot = null;
    this.restore(snap);
    this.app.sync.useSceneCamera = false;
    this.app.renderer.setCamera(this.cam);
    this.helpers.visible = true;
    this.grid.visible = true;
    this.orbit.enabled = true;
    this.attachGizmo();
    this.log('i', 'stopped: scene restored to its state before play');
    this.emit('play');
  }

  // ---------------- project ----------------
  project(): Project {
    const p: Project = { format: 'zron-project', version: Z.PROJECT_VERSION, engine: Z.VERSION, scenes: [{ name: 'Main' }], name: this.name, scene: this.playSnapshot ? JSON.parse(this.playSnapshot) : this.scene(), scripts: { ...this.scripts } };
    if (this.spec) p.spec = this.spec;
    return p;
  }

  /** Runs every project script (they call zron.defineScript). Running one again hot-swaps it. */
  runScripts(only?: string) {
    for (const [name, code] of Object.entries(this.scripts)) {
      if (only && name !== only) continue;
      try {
        new Function('zron', 'THREE', code)(Z, THREE);
      } catch (err) {
        this.log('e', `script ${name}: ${(err as Error).message}`);
      }
    }
  }

  loadProject(p: Project) {
    if (this.playing) this.stop();
    this.name = p.name;
    this.scripts = { ...(p.scripts ?? {}) };
    this.spec = p.spec;
    this.runScripts();
    this.restore(p.scene, false);
    this.clearHistory();
    this.dirty = false;
    this.emit('project');
  }

  dispose() {
    cancelAnimationFrame(this.raf);
    this.app.dispose();
  }
}

export function round(v: number) {
  return Math.round(v * 1000) / 1000;
}

export function uniqueName(w: Z.World, base: string) {
  const names = new Set(w.entities.map((e) => w.name(e)));
  if (!names.has(base)) return base;
  const stem = base.replace(/ \d+$/, '');
  for (let i = 2; ; i++) if (!names.has(`${stem} ${i}`)) return `${stem} ${i}`;
}
