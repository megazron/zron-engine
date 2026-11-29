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
  version: 1;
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
      else this.endChange();
    });
    this.gizmo.addEventListener('objectChange', () => this.gizmoToTransform());
    this.grid = new THREE.GridHelper(60, 60, 0x2a3446, 0x161c27);
    (this.grid.material as THREE.Material).transparent = true;
    (this.grid.material as THREE.Material).opacity = 0.7;
    r.scene.add(this.grid, this.helpers);
    this.pickSetup(canvas);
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
  select(e: Entity | 0) {
    this.selection = e;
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
  private gizmoToTransform() {
    const e = this.selection;
    const o = this.gizmo.object;
    if (!e || !o) return;
    const t = this.world.get(e, Transform);
    if (!t) return;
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
    const dir = this.editCam.position.clone().sub(this.orbit.target).normalize();
    this.orbit.target.copy(c);
    this.editCam.position.copy(c.clone().add(dir.multiplyScalar(size * 1.6)));
  }

  private pickSetup(canvas: HTMLCanvasElement) {
    const ray = new THREE.Raycaster();
    let down = { x: 0, y: 0 };
    canvas.addEventListener('pointerdown', (e) => (down = { x: e.clientX, y: e.clientY }));
    canvas.addEventListener('pointerup', (e) => {
      if (this.playing || e.button !== 0) return;
      if (Math.hypot(e.clientX - down.x, e.clientY - down.y) > 4) return;
      if ((this.gizmo as any).dragging || (this.gizmo as any).axis) return;
      const r = canvas.getBoundingClientRect();
      ray.setFromCamera(new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1), this.editCam);
      const targets: THREE.Object3D[] = [];
      for (const n of this.app.sync.nodes.values()) targets.push(n.obj);
      targets.push(this.helpers);
      const hits = ray.intersectObjects(targets, true).filter((h) => h.object.visible && !(h.object as any).isLine);
      let ent: Entity | 0 = 0;
      for (const h of hits) {
        ent = h.object.userData.helperFor ?? this.app.sync.entityOf(h.object);
        if (ent) break;
      }
      this.select(ent);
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

  duplicate() {
    const e = this.selection;
    if (!e) return;
    let copy: Entity = 0;
    this.change(() => {
      const s = serializeScene(this.world, 'dup', undefined, [e]);
      const map = loadScene(this.world, s, { parent: this.world.parent(e) || undefined });
      copy = map.get(e)!;
      this.world.rename(copy, uniqueName(this.world, this.world.name(e)));
      const t = this.world.get(copy, Transform);
      if (t) t.position[0] += 1;
    });
    this.world.runPhase('late', 0);
    this.select(copy);
  }

  remove() {
    const e = this.selection;
    if (!e) return;
    this.change(() => this.world.destroy(e));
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
    this.app.renderer.setCamera(this.editCam);
    this.helpers.visible = true;
    this.grid.visible = true;
    this.orbit.enabled = true;
    this.attachGizmo();
    this.log('i', 'stopped: scene restored to its state before play');
    this.emit('play');
  }

  // ---------------- project ----------------
  project(): Project {
    const p: Project = { format: 'zron-project', version: 1, name: this.name, scene: this.playSnapshot ? JSON.parse(this.playSnapshot) : this.scene(), scripts: { ...this.scripts } };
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
