/**
 * LODs, instancing and culling for entities:
 * - LODGroup: generates simplified meshes for an entity's visual and switches by screen size with a dithered
 *   cross-fade over a fraction of a second.
 * - Batched: repeated meshes (same shape or model and same material) are drawn as InstanceFields, culled per cell,
 *   with per-instance LODs on the GPU.
 * - Occluder + CullingSettings: optional CPU occlusion culling.
 * The system also drives every InstanceField on the page (terrain foliage, stress fields) and writes its counts
 * into the profiler overlay.
 */
import * as THREE from 'three';
import { defineComponent } from '../ecs/component';
import type { Entity, System, World } from '../ecs/world';
import { MeshRenderer, Transform } from '../components';
import type { RenderSync } from '../render/sync';
import type { Renderer } from '../render/renderer';
import type { PerfMonitor } from '../perf/perf';
import { initSimplifier, lodChain, simplifierReady, screenSizeAt } from './simplify';
import { InstanceField, liveFields, updateFieldUniforms } from './field';
import { OcclusionBuffer } from './occlusion';

export const LODGroup = defineComponent(
  'LODGroup',
  {
    ratios: { kind: 'json', default: [0.5, 0.2, 0.06], label: 'triangle ratios per level' },
    screenSizes: { kind: 'json', default: [0.3, 0.12, 0.04], label: 'switch below screen size' },
    cullScreenSize: { kind: 'number', default: 0.006, min: 0, max: 0.5, step: 0.001, label: 'hide below screen size' },
    crossFade: { kind: 'number', default: 0.25, min: 0, max: 2, step: 0.05, label: 'cross-fade (s)' },
    error: { kind: 'number', default: 0.02, min: 0.001, max: 0.5, step: 0.005, label: 'max error (fraction)' },
  },
  { category: 'Rendering' },
);

export const Batched = defineComponent(
  'Batched',
  {
    lod: { kind: 'boolean', default: true, label: 'auto LODs' },
    impostor: { kind: 'boolean', default: false, label: 'far impostor' },
    cellSize: { kind: 'number', default: 32, min: 4, step: 4 },
    cullDistance: { kind: 'number', default: 400, min: 10, step: 10 },
    castShadow: { kind: 'boolean', default: true },
  },
  { category: 'Rendering' },
);

/** A box that hides what is behind it from the CPU occlusion test (walls, big rocks, buildings). */
export const Occluder = defineComponent('Occluder', { size: { kind: 'vec3', default: [1, 1, 1], step: 0.1, label: 'size (before scale)' } }, { category: 'Rendering' });

export const CullingSettings = defineComponent(
  'CullingSettings',
  {
    occlusion: { kind: 'boolean', default: false, label: 'CPU occlusion culling' },
    lodBias: { kind: 'number', default: 1, min: 0.1, max: 4, step: 0.1, label: 'LOD bias (higher = more detail)' },
  },
  { category: 'Rendering' },
);

interface LodRec {
  key: string;
  /** Per source mesh: the level meshes (index 0 is the source itself). */
  sets: { src: THREE.Mesh; levels: THREE.Mesh[]; tris: number[] }[];
  radius: number;
  current: number;
  prev: number;
  t: number;
  size: number;
}

const FADE_HEAD = 'uniform vec2 zLodFade;\nfloat zLodDither() { return fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))); }\n';
const FADE_BODY = '{ float zn = zLodDither(); if (zn >= zLodFade.x || zn < 1.0 - zLodFade.y) discard; }\n';
const patched = new WeakSet<THREE.Material>();

/** Adds the per-object dither fade to a material (chained after any existing onBeforeCompile). */
export function patchLodFade(m: THREE.Material) {
  if (patched.has(m)) return m;
  patched.add(m);
  const u = { value: new THREE.Vector2(1, 1) };
  (m.userData as any).zLodFade = u;
  const prev = m.onBeforeCompile;
  const prevKey = m.customProgramCacheKey;
  m.onBeforeCompile = function (s, r) {
    prev.call(this, s, r);
    s.uniforms.zLodFade = u;
    s.fragmentShader = FADE_HEAD + s.fragmentShader.replace('#include <clipping_planes_fragment>', '#include <clipping_planes_fragment>\n' + FADE_BODY);
  };
  m.customProgramCacheKey = function () { return prevKey.call(this) + '|zlod'; };
  m.needsUpdate = true;
  return m;
}

function setFade(mesh: THREE.Mesh, fin: number, fout: number) {
  mesh.userData.zFade = [fin, fout];
  if (!mesh.userData.zFadeHook) {
    mesh.userData.zFadeHook = true;
    mesh.onBeforeRender = (_r, _s, _c, _g, material: any) => {
      const u = material.userData?.zLodFade;
      if (!u) return;
      const f = mesh.userData.zFade as number[];
      if (u.value.x !== f[0] || u.value.y !== f[1]) { u.value.set(f[0], f[1]); material.uniformsNeedUpdate = true; }
    };
    mesh.onAfterRender = (_r, _s, _c, _g, material: any) => {
      const u = material.userData?.zLodFade;
      if (u && (u.value.x !== 1 || u.value.y !== 1)) { u.value.set(1, 1); material.uniformsNeedUpdate = true; }
    };
  }
}

export interface LodStats {
  groups: number;
  perLevel: number[];
  culled: number;
  fields: number;
  cells: number;
  visibleCells: number;
  occludedCells: number;
  draws: number;
  instances: number;
  triangles: number;
  batches: number;
  occlusionMs: number;
}

export class LODSystem implements System {
  name = 'lod';
  phase = 'late' as const;
  order = 190;
  private recs = new Map<Entity, LodRec>();
  private batches = new Map<string, { fields: InstanceField[]; members: Entity[]; hash: string }>();
  private batchDirty = true;
  private batchCheck = 0;
  readonly occlusion = new OcclusionBuffer();
  /** Turned on by a CullingSettings component or by hand. */
  occlusionEnabled = false;
  lodBias = 1;
  /** Show this LOD level on every group (-1 = automatic). For checking levels in the editor. */
  forceLevel = -1;
  /** Called each frame with the occlusion buffer to draw occluders (the terrain registers one). */
  readonly occluderProviders = new Set<(buf: OcclusionBuffer, camera: THREE.Camera) => void>();
  readonly stats: LodStats = { groups: 0, perLevel: [0, 0, 0, 0], culled: 0, fields: 0, cells: 0, visibleCells: 0, occludedCells: 0, draws: 0, instances: 0, triangles: 0, batches: 0, occlusionMs: 0 };
  private off: (() => void)[] = [];
  private world!: World;

  constructor(private renderer: Renderer, private sync: RenderSync, private perf: PerfMonitor) {}

  init(world: World) {
    this.world = world;
    void initSimplifier();
    const drop = (e: Entity) => { this.dropLod(e); this.batchDirty = true; };
    this.off.push(
      world.on('entity:destroyed', drop),
      world.on('component:removed', ({ entity, type }: any) => { if (type === LODGroup) this.dropLod(entity); if (type === Batched || type === MeshRenderer) this.batchDirty = true; }),
      world.on('component:added', ({ type }: any) => { if (type === Batched) this.batchDirty = true; }),
    );
  }

  private dropLod(e: Entity) {
    const r = this.recs.get(e);
    if (!r) return;
    for (const s of r.sets) {
      for (let i = 1; i < s.levels.length; i++) s.levels[i].removeFromParent();
      s.src.visible = true;
      setFade(s.src, 1, 1);
    }
    this.recs.delete(e);
  }

  /** Meshes of an entity's own visual (not of child entities). */
  private meshesOf(e: Entity): THREE.Mesh[] {
    const obj = this.sync.object(e);
    if (!obj) return [];
    const out: THREE.Mesh[] = [];
    const walk = (o: THREE.Object3D) => {
      for (const c of o.children) {
        if (c.userData.zronEntity) continue;
        if ((c as THREE.Mesh).isMesh && !(c as any).isSkinnedMesh && !(c as any).isInstancedMesh && !c.userData.zLodLevel) out.push(c as THREE.Mesh);
        walk(c);
      }
    };
    walk(obj);
    return out;
  }

  run(world: World, dt: number) {
    const cam = this.renderer.camera as THREE.PerspectiveCamera;
    updateFieldUniforms(cam, world.time || performance.now() / 1000);
    for (const e of world.query([CullingSettings])) {
      const c = world.get(e, CullingSettings)!;
      this.occlusionEnabled = c.occlusion;
      this.lodBias = c.lodBias;
    }
    const fov = cam.isPerspectiveCamera ? cam.fov : 55;
    // ---------- occlusion buffer ----------
    let t0 = performance.now();
    if (this.occlusionEnabled) {
      this.occlusion.begin(cam);
      for (const p of this.occluderProviders) p(this.occlusion, cam);
      for (const e of world.query([Transform, Occluder])) {
        const o = this.sync.object(e);
        if (!o) continue;
        o.updateWorldMatrix(true, false);
        const s = world.get(e, Occluder)!.size;
        this.occlusion.addBox(new THREE.Matrix4().multiplyMatrices(o.matrixWorld, new THREE.Matrix4().makeScale(s[0], s[1], s[2])));
      }
    }
    this.stats.occlusionMs = this.occlusionEnabled ? performance.now() - t0 : 0;
    // ---------- per-entity LOD groups ----------
    if (simplifierReady()) this.runGroups(world, dt, cam, fov);
    // ---------- batches ----------
    if (this.batchDirty || this.batchCheck++ % 30 === 0) this.syncBatches(world);
    // ---------- fields ----------
    const s = this.stats;
    s.fields = s.cells = s.visibleCells = s.occludedCells = s.draws = s.instances = s.triangles = 0;
    t0 = performance.now();
    for (const f of liveFields) {
      if (!f.parent) continue;
      f.occlusion = this.occlusionEnabled ? this.occlusion : null;
      if (cam.isPerspectiveCamera) f.update(cam);
      s.fields++;
      s.cells += f.stats.cells;
      s.visibleCells += f.stats.visibleCells;
      s.occludedCells += f.stats.occludedCells;
      s.draws += f.stats.draws;
      s.instances += f.stats.instances;
      s.triangles += f.stats.triangles;
    }
    s.batches = this.batches.size;
    const p = this.perf as any;
    if (p.counters) {
      p.counters.set('lod', `groups ${s.groups}  L0-3 ${s.perLevel.join('/')}  hidden ${s.culled}`);
      if (s.fields) p.counters.set('instancing', `fields ${s.fields}  cells ${s.visibleCells}/${s.cells}  draws ${s.draws}  inst ${(s.instances / 1000).toFixed(1)}k`);
      else p.counters.delete('instancing');
      if (this.occlusionEnabled) p.counters.set('occlusion', `${this.occlusion.hidden}/${this.occlusion.tests} hidden  ${this.occlusion.occluderTriangles} occluder tris  ${s.occlusionMs.toFixed(2)} ms`);
      else p.counters.delete('occlusion');
    }
  }

  private runGroups(world: World, dt: number, cam: THREE.PerspectiveCamera, fov: number) {
    const s = this.stats;
    s.groups = 0; s.culled = 0; s.perLevel = [0, 0, 0, 0];
    const camPos = cam.getWorldPosition(new THREE.Vector3());
    const sphere = new THREE.Sphere();
    for (const e of world.query([Transform, MeshRenderer, LODGroup])) {
      if (world.has(e, Batched)) continue;
      const L = world.get(e, LODGroup)!;
      const meshes = this.meshesOf(e);
      if (!meshes.length) continue;
      const ratios = (Array.isArray(L.ratios) ? L.ratios : []).slice(0, 3).map(Number).filter((x: number) => x > 0 && x < 1);
      const key = meshes.map((m) => m.geometry.uuid).join(',') + '|' + ratios.join(',') + '|' + L.error;
      let r = this.recs.get(e);
      if (r && r.key !== key) { this.dropLod(e); r = undefined; }
      if (!r) {
        r = { key, sets: [], radius: 0, current: 0, prev: 0, t: 1, size: 0 };
        for (const m of meshes) {
          const chain = lodChain(m.geometry, ratios, L.error);
          patchLodFade(m.material as THREE.Material);
          const levels = [m];
          for (let i = 1; i < chain.length; i++) {
            const lm = new THREE.Mesh(chain[i], m.material);
            lm.userData.zLodLevel = i;
            lm.castShadow = m.castShadow; lm.receiveShadow = m.receiveShadow;
            lm.position.copy(m.position); lm.quaternion.copy(m.quaternion); lm.scale.copy(m.scale);
            lm.visible = false;
            m.parent!.add(lm);
            levels.push(lm);
          }
          r.sets.push({ src: m, levels, tris: chain.map((g) => (g.index?.count ?? g.attributes.position.count) / 3) });
        }
        this.recs.set(e, r);
      }
      // screen size from the world bounding sphere of level 0
      const m0 = r.sets[0].src;
      m0.updateWorldMatrix(true, false);
      if (!m0.geometry.boundingSphere) m0.geometry.computeBoundingSphere();
      sphere.copy(m0.geometry.boundingSphere!).applyMatrix4(m0.matrixWorld);
      const size = screenSizeAt(sphere.radius, sphere.center.distanceTo(camPos), fov) * this.lodBias;
      r.size = size;
      const ss = (Array.isArray(L.screenSizes) ? L.screenSizes : []).map(Number);
      const n = r.sets[0].levels.length;
      let want = 0;
      for (let i = 1; i < n; i++) if (size < (ss[i - 1] ?? 0)) want = i;
      if (size < L.cullScreenSize) want = n; // n = hidden
      if (this.forceLevel >= 0) want = Math.min(n - 1, this.forceLevel);
      // hysteresis: only step down when clearly past the threshold
      if (want !== r.current) {
        const thr = want > r.current ? (want === n ? L.cullScreenSize : ss[want - 1] ?? 0) : (r.current === n ? L.cullScreenSize : ss[r.current - 1] ?? 0);
        const clear = want > r.current ? size < thr * 0.92 : size > thr * 1.08;
        if (clear && r.t >= 1) { r.prev = r.current; r.current = want; r.t = L.crossFade > 0 ? 0 : 1; }
      }
      if (r.t < 1) r.t = Math.min(1, r.t + (dt > 0 ? dt : 1 / 60) / Math.max(0.01, L.crossFade));
      for (const set of r.sets) {
        // a graph material may have replaced the original since the levels were made
        patchLodFade(set.src.material as THREE.Material);
        set.levels.forEach((lm, i) => {
          if (i > 0) { lm.material = set.src.material; lm.castShadow = set.src.castShadow; }
          const isCur = i === r!.current, isPrev = i === r!.prev && r!.t < 1;
          lm.visible = isCur || isPrev;
          // fade in the new level, fade out the old one with the complementary dither
          if (isCur && r!.t < 1) setFade(lm, r!.t, 1);
          else if (isPrev) setFade(lm, 1, 1 - r!.t);
          else setFade(lm, 1, 1);
        });
      }
      s.groups++;
      if (r.current >= n) s.culled++;
      else s.perLevel[Math.min(3, r.current)]++;
    }
  }

  // ---------- batching ----------

  private syncBatches(world: World) {
    this.batchDirty = false;
    const groups = new Map<string, Entity[]>();
    for (const e of world.query([Transform, MeshRenderer, Batched])) {
      const m = world.get(e, MeshRenderer)!, b = world.get(e, Batched)!;
      if (m.shape === 'model' && !this.meshesOf(e).length) continue; // model still loading
      // fields copy the material, so wait for its texture to arrive
      if (m.map && !this.meshesOf(e).every((x) => (x.material as any).map)) { this.batchDirty = true; continue; }
      const key = JSON.stringify([m.shape, m.model, m.color, m.metalness, m.roughness, m.emissive, m.emissiveIntensity, m.map, m.uvScale, m.castShadow, b]);
      let g = groups.get(key);
      if (!g) groups.set(key, (g = []));
      g.push(e);
    }
    for (const [k, b] of this.batches) if (!groups.has(k)) { this.clearBatch(b); this.batches.delete(k); }
    for (const [key, members] of groups) {
      const hash = members.map((e) => e + ':' + JSON.stringify(world.get(e, Transform))).join(';');
      const old = this.batches.get(key);
      if (old && old.hash === hash) { for (const e of members) this.hideVisual(e); continue; }
      if (old) this.clearBatch(old);
      if (!simplifierReady() && world.get(members[0], Batched)!.lod) { this.batchDirty = true; continue; }
      this.batches.set(key, { fields: this.buildBatch(world, members), members, hash });
    }
  }

  private hideVisual(e: Entity) {
    for (const m of this.meshesOf(e)) m.visible = false;
  }

  private clearBatch(b: { fields: InstanceField[]; members: Entity[] }) {
    for (const f of b.fields) { f.removeFromParent(); f.dispose(); liveFields.delete(f); }
    for (const e of b.members) if (this.world.isEnabled(e)) for (const m of this.meshesOf(e)) m.visible = true;
  }

  private buildBatch(world: World, members: Entity[]): InstanceField[] {
    const b = world.get(members[0], Batched)!;
    const meshes = this.meshesOf(members[0]);
    const obj0 = this.sync.object(members[0])!;
    obj0.updateWorldMatrix(true, true);
    const inv = obj0.matrixWorld.clone().invert();
    const fields: InstanceField[] = [];
    for (const mesh of meshes) {
      // bake the mesh's offset inside the entity into its geometry
      const geo = mesh.geometry.clone().applyMatrix4(new THREE.Matrix4().multiplyMatrices(inv, mesh.matrixWorld));
      const chain = b.lod ? lodChain(geo, [0.45, 0.15]) : [geo];
      const shots = [0.0, 0.08, 0.025];
      const f = new InstanceField({
        name: 'Batch ' + world.name(members[0]),
        levels: chain.map((g, i) => ({ geometry: g, material: mesh.material as THREE.Material, screenSize: shots[i], castShadow: b.castShadow && i < 2 })),
        impostor: b.impostor,
        cellSize: b.cellSize,
        cullDistance: b.cullDistance,
      });
      f.matrices = new Float32Array(members.length * 16);
      for (const e of members) {
        const o = this.sync.object(e)!;
        o.updateWorldMatrix(true, false);
        const p = new THREE.Vector3(), q = new THREE.Quaternion(), s = new THREE.Vector3();
        o.matrixWorld.decompose(p, q, s);
        o.matrixWorld.toArray(f.matrices, f.count * 16);
        f.addInstance(p.x, p.y, p.z, 0, Math.max(s.x, s.y, s.z));
      }
      if (f.matrices.length !== f.count * 16) f.matrices = f.matrices.slice(0, f.count * 16);
      f.build(this.renderer.three);
      this.renderer.scene.add(f);
      liveFields.add(f);
      fields.push(f);
    }
    for (const e of members) this.hideVisual(e);
    return fields;
  }

  /** Levels, triangles, current level and screen size of an entity's LOD group (null if none built yet). */
  info(e: Entity) {
    const r = this.recs.get(e);
    if (!r) return null;
    return { levels: r.sets[0].tris.length, triangles: r.sets.reduce((a, s) => a.map((t, i) => t + (s.tris[i] ?? 0)), new Array(r.sets[0].tris.length).fill(0)) as number[], current: r.current, screenSize: r.size };
  }

  /** Batches this entity belongs to (instances, cells, draws). */
  batchInfo(e: Entity) {
    for (const b of this.batches.values()) if (b.members.includes(e)) return { members: b.members.length, fields: b.fields.map((f) => ({ ...f.stats, perLevel: [...f.stats.perLevel] })) };
    return null;
  }

  /** Adds a field to the scene and lets this system cull and LOD it each frame. */
  addField(f: InstanceField, parent: THREE.Object3D = this.renderer.scene) {
    parent.add(f);
    liveFields.add(f);
    return f;
  }

  removeField(f: InstanceField) {
    f.removeFromParent();
    liveFields.delete(f);
  }

  dispose() {
    for (const e of [...this.recs.keys()]) this.dropLod(e);
    for (const b of this.batches.values()) this.clearBatch(b);
    this.batches.clear();
    for (const f of this.off) f();
  }
}
