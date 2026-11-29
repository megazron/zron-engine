/**
 * 2D: sprites, sprite animation, tilemaps, a 2D camera and 2D physics.
 *
 * 2D worlds live on the XY plane (x right, y up, metres). Sprites and tiles are flat quads facing +Z, drawn
 * unlit by default, sorted by `order`. 2D physics is the same Rapier solver as 3D with bodies held to the
 * plane (`RigidBody.plane2d`: x/y movement, rotation about z only), so 2D and 3D share contacts, raycasts
 * and scripts. Tilemaps build one merged mesh and one fixed body of merged box colliders for solid tiles.
 */
import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import { defineComponent } from '../ecs/component';
import type { Entity, System, World } from '../ecs/world';
import { Transform } from '../components';
import type { RenderSync } from '../render/sync';
import type { AssetManager } from '../assets/assets';
import type { Physics } from '../physics/physics';
import type { Renderer } from '../render/renderer';

/** A flat image (or one frame of a sprite sheet) on the XY plane. */
export const Sprite = defineComponent(
  'Sprite',
  {
    image: { kind: 'asset', default: 'proc:sprite-hero', label: 'image or sheet' },
    size: { kind: 'vec2', default: [1, 1], step: 0.1, label: 'size (m)' },
    sheet: { kind: 'vec2', default: [1, 1], step: 1, label: 'sheet columns, rows' },
    frame: { kind: 'int', default: 0, min: 0 },
    pivot: { kind: 'vec2', default: [0.5, 0.5], step: 0.05, label: 'pivot (0..1)' },
    color: { kind: 'color', default: '#ffffff', label: 'tint' },
    opacity: { kind: 'number', default: 1, min: 0, max: 1, step: 0.05 },
    flipX: { kind: 'boolean', default: false },
    flipY: { kind: 'boolean', default: false },
    order: { kind: 'int', default: 0, label: 'draw order' },
    pixelArt: { kind: 'boolean', default: true, label: 'crisp pixels' },
    lit: { kind: 'boolean', default: false, label: 'lit by scene lights' },
    glow: { kind: 'number', default: 0, min: 0, max: 10, step: 0.1, label: 'glow (bloom)' },
  },
  { category: '2D' },
);

/** Plays named frame ranges of the entity's Sprite sheet. Scripts set `clip`; the frame follows. */
export const SpriteAnimator = defineComponent(
  'SpriteAnimator',
  {
    clips: { kind: 'json', default: { idle: { from: 0, to: 1, fps: 3 }, run: { from: 2, to: 5, fps: 12 }, jump: { from: 6, to: 6, fps: 1 }, fall: { from: 7, to: 7, fps: 1 } }, label: 'clips {name: {from, to, fps, loop}}' },
    clip: { kind: 'string', default: 'idle' },
    speed: { kind: 'number', default: 1, min: 0, step: 0.1 },
    playing: { kind: 'boolean', default: true },
  },
  { category: '2D' },
);

/**
 * A grid of tiles from one tileset image. `data` holds one tile index per cell, row by row from the top
 * (-1 is empty). Tiles listed in `solid` (or every tile when `allSolid`) collide.
 */
export const Tilemap = defineComponent(
  'Tilemap',
  {
    tileset: { kind: 'asset', default: 'proc:tiles-meadow' },
    tilesetGrid: { kind: 'vec2', default: [8, 4], step: 1, label: 'tileset columns, rows' },
    tileSize: { kind: 'number', default: 1, min: 0.05, step: 0.05, label: 'tile size (m)' },
    width: { kind: 'int', default: 16, min: 1, max: 1024 },
    height: { kind: 'int', default: 9, min: 1, max: 1024 },
    data: { kind: 'json', default: [], label: 'tiles (row by row, -1 empty)' },
    solid: { kind: 'json', default: [], label: 'solid tile ids' },
    allSolid: { kind: 'boolean', default: true, label: 'every tile is solid' },
    order: { kind: 'int', default: -10, label: 'draw order' },
    pixelArt: { kind: 'boolean', default: true, label: 'crisp pixels' },
    lit: { kind: 'boolean', default: false },
    friction: { kind: 'number', default: 0.6, min: 0, step: 0.05 },
    color: { kind: 'color', default: '#ffffff', label: 'tint' },
    opacity: { kind: 'number', default: 1, min: 0, max: 1, step: 0.05 },
  },
  { category: '2D' },
);

/** An orthographic camera for 2D: shows `size` metres of height, follows a target smoothly, stays in bounds. */
export const Camera2D = defineComponent(
  'Camera2D',
  {
    size: { kind: 'number', default: 10, min: 0.5, step: 0.5, label: 'view height (m)' },
    follow: { kind: 'string', default: '', label: 'follow (entity name or tag)' },
    smoothing: { kind: 'number', default: 6, min: 0, max: 40, step: 0.5 },
    lookAhead: { kind: 'number', default: 1.5, min: 0, step: 0.1, label: 'look ahead (m)' },
    deadzone: { kind: 'vec2', default: [1, 0.6], step: 0.1, label: 'dead zone (m)' },
    bounds: { kind: 'json', default: null, label: 'bounds [minX, minY, maxX, maxY]' },
    pixelsPerUnit: { kind: 'number', default: 0, min: 0, step: 1, label: 'pixel snap (px per m, 0 off)' },
    main: { kind: 'boolean', default: true },
  },
  { category: '2D' },
);

// ---------------------------------------------------------------- sprites

const quad = new THREE.PlaneGeometry(1, 1);

function makeMaterial(lit: boolean, tex: THREE.Texture | null): THREE.MeshBasicMaterial | THREE.MeshStandardMaterial {
  const common = { map: tex, transparent: true, alphaTest: 0.02, depthWrite: true, side: THREE.DoubleSide };
  return lit ? new THREE.MeshStandardMaterial({ ...common, roughness: 1, metalness: 0 }) : new THREE.MeshBasicMaterial(common);
}

interface SpriteRec { key: string; mesh: THREE.Mesh; mat: THREE.MeshBasicMaterial | THREE.MeshStandardMaterial; tex: THREE.Texture | null; url: string; frameKey: string }

/** Draws Sprite components and runs SpriteAnimators. */
export class SpriteSystem implements System {
  name = 'sprites';
  phase = 'late' as const;
  order = 106;
  private recs = new Map<Entity, SpriteRec>();
  private anim = new Map<Entity, { clip: string; t: number }>();
  private off: (() => void)[] = [];
  constructor(private sync: RenderSync, private assets: AssetManager) {}

  init(world: World) {
    const drop = (e: Entity) => this.drop(e);
    this.off.push(world.on('entity:destroyed', drop), world.on('component:removed', ({ entity, type }: any) => type === Sprite && drop(entity)));
  }

  private drop(e: Entity) {
    const r = this.recs.get(e);
    if (!r) return;
    r.mesh.removeFromParent();
    r.mat.dispose();
    r.tex?.dispose();
    this.recs.delete(e);
    this.anim.delete(e);
  }

  /** The mesh drawing an entity's sprite (for scripts that want to shake or fade it). */
  mesh(e: Entity) { return this.recs.get(e)?.mesh; }

  run(world: World, dt: number) {
    for (const e of world.query([Transform, SpriteAnimator, Sprite])) {
      const A = world.get(e, SpriteAnimator)!, S = world.get(e, Sprite)!;
      const clips = (A.clips ?? {}) as Record<string, { from: number; to: number; fps?: number; loop?: boolean }>;
      const c = clips[A.clip];
      // disabled sprites start their clip again when they come back (pooled sparks, respawned enemies)
      if (!c || !world.isEnabled(e)) { this.anim.delete(e); continue; }
      let st = this.anim.get(e);
      if (!st || st.clip !== A.clip) { st = { clip: A.clip, t: 0 }; this.anim.set(e, st); }
      if (A.playing && world.isEnabled(e)) st.t += dt * A.speed;
      const n = Math.max(1, c.to - c.from + 1);
      const k = Math.floor(st.t * (c.fps ?? 8));
      S.frame = c.from + (c.loop === false ? Math.min(n - 1, k) : k % n);
    }
    for (const e of world.query([Transform, Sprite])) {
      const S = world.get(e, Sprite)!;
      const node = this.sync.object(e);
      if (!node) continue;
      const key = `${S.image}|${S.lit}|${S.pixelArt}`;
      let r = this.recs.get(e);
      if (r && r.key !== key) { this.drop(e); r = undefined; }
      if (!r) {
        const mat = makeMaterial(S.lit, null);
        const mesh = new THREE.Mesh(quad, mat);
        mesh.userData.zronSprite = true;
        mesh.castShadow = false;
        mesh.receiveShadow = S.lit;
        node.add(mesh);
        r = { key, mesh, mat, tex: null, url: S.image, frameKey: '' };
        this.recs.set(e, r);
        const rec = r;
        if (S.image) {
          void this.assets.load<THREE.Texture>(S.image, 'texture').then((t) => {
            if (this.recs.get(e) !== rec) return;
            const tex = t.clone();
            tex.colorSpace = THREE.SRGBColorSpace;
            tex.magFilter = S.pixelArt ? THREE.NearestFilter : THREE.LinearFilter;
            tex.minFilter = S.pixelArt ? THREE.NearestFilter : THREE.LinearMipmapLinearFilter;
            tex.generateMipmaps = !S.pixelArt;
            tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
            tex.needsUpdate = true;
            rec.tex = tex;
            rec.mat.map = tex;
            rec.mat.needsUpdate = true;
            rec.frameKey = '';
          }).catch(() => {});
        }
      }
      // size, pivot, flip, draw order
      const [w, h] = S.size, [px, py] = S.pivot;
      r.mesh.scale.set(w * (S.flipX ? -1 : 1), h * (S.flipY ? -1 : 1), 1);
      r.mesh.position.set((0.5 - px) * w, (0.5 - py) * h, S.order * 0.001);
      r.mesh.renderOrder = S.order;
      r.mat.color.set(S.color);
      r.mat.opacity = S.opacity;
      if ((r.mat as THREE.MeshStandardMaterial).emissive) {
        const m = r.mat as THREE.MeshStandardMaterial;
        m.emissive.set(S.glow > 0 ? S.color : '#000000');
        m.emissiveIntensity = S.glow;
        m.emissiveMap = S.glow > 0 ? r.tex : null;
      } else if (S.glow > 0) r.mat.color.multiplyScalar(1 + S.glow);
      // the frame: offset and repeat on this sprite's own texture
      if (r.tex) {
        const cols = Math.max(1, Math.round(S.sheet[0])), rows = Math.max(1, Math.round(S.sheet[1]));
        const f = ((S.frame % (cols * rows)) + cols * rows) % (cols * rows);
        const fk = `${cols}x${rows}:${f}`;
        if (fk !== r.frameKey) {
          r.frameKey = fk;
          r.tex.repeat.set(1 / cols, 1 / rows);
          r.tex.offset.set((f % cols) / cols, 1 - (Math.floor(f / cols) + 1) / rows);
        }
      }
    }
  }

  dispose() {
    for (const e of [...this.recs.keys()]) this.drop(e);
    for (const f of this.off) f();
  }
}

// ---------------------------------------------------------------- tilemaps

/** Cell (column, row from the top) -> world position of the cell's centre, relative to the tilemap entity. */
export function tileCentre(tm: { tileSize: number; height: number }, col: number, row: number): [number, number] {
  return [(col + 0.5) * tm.tileSize, (tm.height - row - 0.5) * tm.tileSize];
}

/** Local XY (relative to the tilemap entity) -> cell, or null outside the map. */
export function tileAt(tm: { tileSize: number; width: number; height: number }, x: number, y: number): [number, number] | null {
  const col = Math.floor(x / tm.tileSize), row = tm.height - 1 - Math.floor(y / tm.tileSize);
  return col >= 0 && row >= 0 && col < tm.width && row < tm.height ? [col, row] : null;
}

/** Changes a tilemap's size; existing tiles stay where they are in the world (the map grows up and to the right). */
export function resizeTilemap(T: { width: number; height: number; data: any }, w: number, hgt: number) {
  const old: number[] = Array.isArray(T.data) ? T.data : [];
  const shift = hgt - T.height; // rows count from the top, and the entity sits at the bottom-left corner
  const data: number[] = [];
  for (let r = 0; r < hgt; r++) for (let c = 0; c < w; c++) { const or = r - shift; data.push(c < T.width && or >= 0 && or < T.height ? old[or * T.width + c] ?? -1 : -1); }
  T.width = w; T.height = hgt; T.data = data;
}

/** Rows of text -> tile data: each character is looked up in `legend` (unknown characters are empty). */
export function tilesFromText(rows: string[], legend: Record<string, number>): { width: number; height: number; data: number[] } {
  const width = Math.max(...rows.map((r) => r.length)), height = rows.length;
  const data: number[] = [];
  for (const r of rows) for (let c = 0; c < width; c++) data.push(legend[r[c] ?? ' '] ?? -1);
  return { width, height, data };
}

/** Solid cells merged into as few boxes as possible: runs along each row, then equal runs stacked down. */
export function mergeSolids(width: number, height: number, solid: (col: number, row: number) => boolean): { col: number; row: number; w: number; h: number }[] {
  const runs: { col: number; row: number; w: number; h: number }[] = [];
  const open = new Map<string, { col: number; row: number; w: number; h: number }>();
  for (let row = 0; row < height; row++) {
    const seen = new Set<string>();
    let c = 0;
    while (c < width) {
      if (!solid(c, row)) { c++; continue; }
      const start = c;
      while (c < width && solid(c, row)) c++;
      const k = `${start}:${c - start}`;
      const prev = open.get(k);
      if (prev && prev.row + prev.h === row) prev.h++;
      else { const r = { col: start, row, w: c - start, h: 1 }; runs.push(r); open.set(k, r); }
      seen.add(k);
    }
    for (const k of [...open.keys()]) if (!seen.has(k)) open.delete(k);
  }
  return runs;
}

interface TileRec { key: string; mesh: THREE.Mesh | null; mat: THREE.MeshBasicMaterial | THREE.MeshStandardMaterial | null; body: RAPIER.RigidBody | null; colliders: RAPIER.Collider[]; at: string }

/** Builds tilemap meshes (one draw call per map) and their colliders, and rebuilds them when the data changes. */
export class TilemapSystem implements System {
  name = 'tilemaps';
  phase = 'late' as const;
  order = 104;
  private recs = new Map<Entity, TileRec>();
  private off: (() => void)[] = [];
  constructor(private sync: RenderSync, private assets: AssetManager, private physics: () => Physics | undefined) {}

  init(world: World) {
    const drop = (e: Entity) => this.drop(e);
    this.off.push(world.on('entity:destroyed', drop), world.on('component:removed', ({ entity, type }: any) => type === Tilemap && drop(entity)));
  }

  private drop(e: Entity) {
    const r = this.recs.get(e);
    if (!r) return;
    this.clear(r);
    this.recs.delete(e);
  }

  private clear(r: TileRec) {
    if (r.mesh) { r.mesh.removeFromParent(); r.mesh.geometry.dispose(); }
    r.mat?.dispose();
    const ph = this.physics();
    if (r.body && ph) ph.world.removeRigidBody(r.body);
    r.mesh = null; r.mat = null; r.body = null; r.colliders = [];
  }

  run(world: World) {
    for (const e of world.query([Transform, Tilemap])) {
      const T = world.get(e, Tilemap)!;
      const tf = world.get(e, Transform)!;
      const node = this.sync.object(e);
      if (!node) continue;
      const data: number[] = Array.isArray(T.data) ? T.data : [];
      // a cheap key: settings plus a rolling hash of the data
      let hsh = 0;
      for (let i = 0; i < data.length; i++) hsh = (Math.imul(hsh, 31) + (data[i] + 2)) | 0;
      const key = `${T.tileset}|${T.tilesetGrid}|${T.tileSize}|${T.width}x${T.height}|${hsh}|${JSON.stringify(T.solid)}|${T.allSolid}|${T.lit}|${T.pixelArt}|${T.order}|${T.friction}`;
      const at = tf.position.join(',') + '|' + tf.rotation.join(',') + '|' + tf.scale.join(',');
      let r = this.recs.get(e);
      if (r && r.key === key) {
        if (r.at !== at && r.body) { r.body.setTranslation({ x: tf.position[0], y: tf.position[1], z: tf.position[2] }, true); r.at = at; }
        if (r.mat) { r.mat.color.set(T.color); r.mat.opacity = T.opacity; }
        continue;
      }
      if (r) this.clear(r);
      else { r = { key, mesh: null, mat: null, body: null, colliders: [], at }; this.recs.set(e, r); }
      r.key = key;
      r.at = at;
      this.build(world, e, r, T, tf, node, data);
    }
  }

  private build(world: World, e: Entity, r: TileRec, T: any, tf: any, node: THREE.Object3D, data: number[]) {
    const [cols, rows] = [Math.max(1, Math.round(T.tilesetGrid[0])), Math.max(1, Math.round(T.tilesetGrid[1]))];
    const s = T.tileSize;
    const pos: number[] = [], uv: number[] = [], idx: number[] = [];
    // a hair of inset keeps neighbouring tiles from bleeding into each other in the atlas
    const eu = 0.5 / (cols * 16), ev = 0.5 / (rows * 16);
    for (let row = 0; row < T.height; row++) for (let col = 0; col < T.width; col++) {
      const t = data[row * T.width + col];
      if (t === undefined || t < 0) continue;
      const x0 = col * s, y0 = (T.height - row - 1) * s;
      const u0 = (t % cols) / cols + eu, u1 = ((t % cols) + 1) / cols - eu;
      const v1 = 1 - Math.floor(t / cols) / rows - ev, v0 = 1 - (Math.floor(t / cols) + 1) / rows + ev;
      const b = pos.length / 3;
      pos.push(x0, y0, 0, x0 + s, y0, 0, x0 + s, y0 + s, 0, x0, y0 + s, 0);
      uv.push(u0, v0, u1, v0, u1, v1, u0, v1);
      idx.push(b, b + 1, b + 2, b, b + 2, b + 3);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(new Array(pos.length).fill(0).map((_, i) => (i % 3 === 2 ? 1 : 0)), 3));
    geo.setIndex(idx);
    geo.computeBoundingSphere();
    const mat = makeMaterial(T.lit, null);
    const mesh = new THREE.Mesh(geo, mat);
    mesh.renderOrder = T.order;
    mesh.position.z = T.order * 0.001;
    mesh.userData.zronTilemap = true;
    mesh.receiveShadow = T.lit;
    node.add(mesh);
    r.mesh = mesh;
    r.mat = mat;
    void this.assets.load<THREE.Texture>(T.tileset, 'texture').then((t0) => {
      if (r.mat !== mat) return;
      const t = t0.clone();
      t.colorSpace = THREE.SRGBColorSpace;
      t.magFilter = T.pixelArt ? THREE.NearestFilter : THREE.LinearFilter;
      t.minFilter = T.pixelArt ? THREE.NearestFilter : THREE.LinearMipmapLinearFilter;
      t.generateMipmaps = !T.pixelArt;
      t.needsUpdate = true;
      mat.map = t;
      mat.needsUpdate = true;
    }).catch(() => {});
    // colliders
    const ph = this.physics();
    if (!ph) return;
    const solidSet = new Set<number>(Array.isArray(T.solid) ? T.solid : []);
    const isSolid = (c: number, rr: number) => { const t = data[rr * T.width + c]; return t !== undefined && t >= 0 && (T.allSolid || solidSet.has(t)); };
    const boxes = mergeSolids(T.width, T.height, isSolid);
    if (!boxes.length) return;
    const R = RAPIER as any;
    const body = ph.world.createRigidBody(R.RigidBodyDesc.fixed().setTranslation(tf.position[0], tf.position[1], tf.position[2]));
    for (const b of boxes) {
      const cx = (b.col + b.w / 2) * s, cy = (T.height - b.row - b.h / 2) * s;
      const cd = R.ColliderDesc.cuboid((b.w * s) / 2, (b.h * s) / 2, 0.5).setTranslation(cx, cy, 0).setFriction(T.friction).setActiveEvents(R.ActiveEvents.COLLISION_EVENTS);
      const c = ph.world.createCollider(cd, body);
      ph.registerCollider(c, e);
      r.colliders.push(c);
    }
    r.body = body;
    void world;
  }

  dispose() {
    for (const e of [...this.recs.keys()]) this.drop(e);
    for (const f of this.off) f();
  }
}

// ---------------------------------------------------------------- 2D camera

/** Drives the renderer's camera from the main Camera2D: orthographic, smooth follow, dead zone, bounds, pixel snap. */
export class Camera2DSystem implements System {
  name = 'camera2d';
  phase = 'late' as const;
  order = 102;
  readonly camera = new THREE.OrthographicCamera(-8, 8, 4.5, -4.5, 0.1, 400);
  private at = new THREE.Vector2();
  private started = false;
  private lastVx = 0;
  private lastX: number | null = null;
  /** When false the editor keeps its own camera. */
  active = true;
  constructor(private renderer: Renderer, private sync: RenderSync) {}

  run(world: World, dt: number) {
    if (!this.active || !this.sync.useSceneCamera) return;
    const e = world.query([Transform, Camera2D]).entities.find((x) => world.get(x, Camera2D)!.main && world.isEnabled(x));
    if (!e) { this.started = false; this.lastX = null; return; }
    const C = world.get(e, Camera2D)!, tf = world.get(e, Transform)!;
    let tx = tf.position[0], ty = tf.position[1];
    let vx: number;
    if (C.follow) {
      const t = world.withTag(C.follow)[0] ?? world.findByName(C.follow);
      const tt = t ? world.get(t, Transform) : undefined;
      if (tt) {
        const ph = world.services.get('physics') as Physics | undefined;
        vx = ph?.body(t!) ? ph.velocity(t!).x : this.lastX === null ? 0 : (tt.position[0] - this.lastX) / Math.max(dt, 1e-3);
        this.lastX = tt.position[0];
        this.lastVx += (vx - this.lastVx) * Math.min(1, dt * 3);
        tx = tt.position[0] + Math.sign(this.lastVx) * Math.min(1, Math.abs(this.lastVx) / 6) * C.lookAhead;
        ty = tt.position[1] + 1;
      }
    }
    if (!this.started) { this.at.set(tx, ty); this.started = true; }
    // dead zone, then smoothing
    const [dzx, dzy] = C.deadzone;
    const gx = Math.abs(tx - this.at.x) > dzx ? tx - Math.sign(tx - this.at.x) * dzx : this.at.x;
    const gy = Math.abs(ty - this.at.y) > dzy ? ty - Math.sign(ty - this.at.y) * dzy : this.at.y;
    const k = C.smoothing > 0 ? 1 - Math.exp(-C.smoothing * dt) : 1;
    this.at.x += (gx - this.at.x) * k;
    this.at.y += (gy - this.at.y) * k;
    const aspect = this.renderer.width / Math.max(1, this.renderer.height);
    const hh = C.size / 2, hw = hh * aspect;
    if (Array.isArray(C.bounds) && C.bounds.length === 4) {
      const [x0, y0, x1, y1] = C.bounds as number[];
      this.at.x = x1 - x0 > hw * 2 ? Math.min(x1 - hw, Math.max(x0 + hw, this.at.x)) : (x0 + x1) / 2;
      this.at.y = y1 - y0 > hh * 2 ? Math.min(y1 - hh, Math.max(y0 + hh, this.at.y)) : (y0 + y1) / 2;
    }
    let cx = this.at.x, cy = this.at.y;
    if (C.pixelsPerUnit > 0) { cx = Math.round(cx * C.pixelsPerUnit) / C.pixelsPerUnit; cy = Math.round(cy * C.pixelsPerUnit) / C.pixelsPerUnit; }
    const cam = this.camera;
    cam.left = -hw; cam.right = hw; cam.top = hh; cam.bottom = -hh;
    cam.position.set(cx, cy, 100);
    cam.lookAt(cx, cy, 0);
    cam.updateProjectionMatrix();
    if (this.renderer.camera !== (cam as unknown)) this.renderer.setCamera(cam);
  }

  /** Where the camera looks now (for parallax backgrounds and the editor). */
  centre() { return this.at.clone(); }
}

/** World XY under a screen point for a 2D camera (pointer to tile, for example). */
export function screenToWorld2D(cam: THREE.OrthographicCamera, ndcX: number, ndcY: number): THREE.Vector2 {
  const v = new THREE.Vector3(ndcX, ndcY, 0).unproject(cam);
  return new THREE.Vector2(v.x, v.y);
}
