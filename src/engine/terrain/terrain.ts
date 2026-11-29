/**
 * The Terrain component and its system: GPU-displaced quadtree LOD (one instanced draw for the whole ground),
 * up to 8 splat layers with height-blended transitions, triplanar sampling for cliffs, holes, painted foliage
 * drawn by InstanceFields (LODs, impostors, wind, culling), a Rapier heightfield collider, and a raycast for tools.
 */
import * as THREE from 'three';
import { defineComponent } from '../ecs/component';
import type { Entity, System, World } from '../ecs/world';
import { Transform } from '../components';
import type { RenderSync } from '../render/sync';
import type { Renderer } from '../render/renderer';
import type { Physics } from '../physics/physics';
import { TerrainData, MAX_LAYERS, generateHills, autoSplat, rapierHeights, terrainTriangles, minHeightGrid } from './heightfield';
import { packTerrain, unpackTerrain } from './io';
import { layerPixels, foliageGeometry, foliageDefaults, FOLIAGE_KINDS, LAYER_PATTERNS } from './art';
import { InstanceField, liveFields, setWind } from '../lod/field';
import { lodChain, initSimplifier, simplifierReady } from '../lod/simplify';
import type { LODSystem } from '../lod/lod-system';

export interface TerrainLayer {
  name?: string;
  /** Built-in procedural pattern (see LAYER_PATTERNS). */
  pattern: string;
  color: string;
  color2?: string;
  /** Optional image URL (CC0 texture); overrides the pattern. */
  texture?: string;
  /** Repeats per 10 m. */
  tiling: number;
  /** Sample from three sides (for cliffs, so steep faces do not stretch). */
  triplanar?: boolean;
  roughness?: number;
}

export interface FoliageLayer {
  kind: string;
  color?: string;
  /** Instances per 100 m² when painting. */
  density: number;
  minScale: number;
  maxScale: number;
  maxSlope: number;
  seed?: number;
  /** Override the kind's defaults. */
  cullDistance?: number;
  shadows?: boolean;
  impostor?: boolean;
}

export const DEFAULT_LAYERS: TerrainLayer[] = [
  { name: 'Grass', pattern: 'grass', color: '#4f7d32', color2: '#7a9a3c', tiling: 2.5, roughness: 0.95 },
  { name: 'Rock', pattern: 'rock', color: '#6f6a62', color2: '#a39b8e', tiling: 1.2, triplanar: true, roughness: 0.85 },
  { name: 'Dirt', pattern: 'dirt', color: '#6b4d33', color2: '#8c6a48', tiling: 2, roughness: 0.95 },
  { name: 'Sand', pattern: 'sand', color: '#c9b48a', color2: '#e0d2a8', tiling: 2, roughness: 0.9 },
  { name: 'Snow', pattern: 'snow', color: '#e8eef4', color2: '#ffffff', tiling: 1.5, roughness: 0.6 },
  { name: 'Moss', pattern: 'moss', color: '#3a5a26', color2: '#5e7d30', tiling: 2, roughness: 1 },
];

export const DEFAULT_FOLIAGE: FoliageLayer[] = [
  { kind: 'pine', density: 0.6, minScale: 0.8, maxScale: 1.4, maxSlope: 32 },
  { kind: 'broadleaf', density: 0.4, minScale: 0.8, maxScale: 1.3, maxSlope: 28 },
  { kind: 'rock', density: 0.5, minScale: 0.5, maxScale: 2.2, maxSlope: 60 },
  { kind: 'bush', density: 1.5, minScale: 0.7, maxScale: 1.3, maxSlope: 35 },
  { kind: 'grass', density: 120, minScale: 0.7, maxScale: 1.3, maxSlope: 35 },
  { kind: 'flower', density: 20, minScale: 0.8, maxScale: 1.2, maxSlope: 30 },
];

export const Terrain = defineComponent(
  'Terrain',
  {
    size: { kind: 'number', default: 256, min: 16, max: 8192, step: 16, label: 'size (m)' },
    resolution: { kind: 'enum', default: '257', options: ['65', '129', '257', '513', '1025'], label: 'heights per side' },
    generate: { kind: 'enum', default: 'hills', options: ['flat', 'hills', 'mountains'], label: 'start shape (new terrain)' },
    height: { kind: 'number', default: 30, min: 0, step: 1, label: 'start height (m)' },
    seed: { kind: 'int', default: 3 },
    layers: { kind: 'json', default: DEFAULT_LAYERS, label: 'splat layers (max 8)' },
    foliage: { kind: 'json', default: DEFAULT_FOLIAGE, label: 'foliage layers' },
    cliffAngle: { kind: 'number', default: 42, min: 0, max: 90, step: 1, label: 'auto cliff above (deg, 0 = off)' },
    cliffLayer: { kind: 'int', default: 1, min: 0, max: 7, label: 'cliff layer' },
    lodDistance: { kind: 'number', default: 2, min: 0.5, max: 8, step: 0.1, label: 'LOD detail' },
    collider: { kind: 'boolean', default: true },
    castShadow: { kind: 'boolean', default: true },
    wind: { kind: 'number', default: 0.35, min: 0, max: 3, step: 0.05, label: 'wind strength' },
    windDirection: { kind: 'number', default: 30, step: 5, label: 'wind direction (deg)' },
    /** Packed heights, splat, holes and foliage (see io.ts). Empty = generate from the fields above. */
    data: { kind: 'string', default: '', hidden: true },
  },
  { category: 'Terrain' },
);

const NODE_QUADS = 32;
/** Foliage meshes and their LOD chains, made once per kind/colour/seed (painting rebuilds fields often). */
const foliageCache = new Map<string, { chain: THREE.BufferGeometry[]; mat: THREE.MeshStandardMaterial }>();

/** One grid patch (0..1 on x/z) with a skirt ring flagged by y = -1. Shared by every terrain. */
function patchGeometry(n: number): THREE.InstancedBufferGeometry {
  const pos: number[] = [];
  const idx: number[] = [];
  for (let j = 0; j <= n; j++) for (let i = 0; i <= n; i++) pos.push(i / n, 0, j / n);
  for (let j = 0; j < n; j++)
    for (let i = 0; i < n; i++) {
      const a = j * (n + 1) + i, b = a + 1, c = a + n + 1, d = c + 1;
      idx.push(a, c, b, b, c, d);
    }
  // skirts: a copy of each edge vertex pushed down in the shader, stitched to the edge
  const edge = (pts: number[]) => {
    const base = pos.length / 3;
    for (const p of pts) pos.push(pos[p * 3], -1, pos[p * 3 + 2]);
    for (let k = 0; k < pts.length - 1; k++) {
      const a = pts[k], b = pts[k + 1], c = base + k, d = base + k + 1;
      idx.push(a, b, c, b, d, c, a, c, b, b, c, d);
    }
  };
  const row = (j: number) => Array.from({ length: n + 1 }, (_, i) => j * (n + 1) + i);
  const col = (i: number) => Array.from({ length: n + 1 }, (_, j) => j * (n + 1) + i);
  edge(row(0)); edge(row(n)); edge(col(0)); edge(col(n));
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(new Float32Array(pos.length).map((_, k) => (k % 3 === 1 ? 1 : 0)), 3));
  g.setIndex(idx);
  return g;
}

const VERT_PARS = /* glsl */ `
attribute vec4 zNode;
uniform sampler2D zHeight; uniform float zSize; uniform float zRes;
varying vec2 vTUV; varying vec3 vTWorld;
`;
const VERT_BEGIN = /* glsl */ `
  vec2 zLp = zNode.xy + position.xz * zNode.z;
  ivec2 zGi = ivec2(clamp(floor((zLp + zSize * 0.5) / zSize * (zRes - 1.0) + 0.5), 0.0, zRes - 1.0));
  float zHh = texelFetch(zHeight, zGi, 0).r;
  if (position.y < -0.5) zHh -= zNode.z * 0.04 + 0.5;
  vec3 transformed = vec3(zLp.x, zHh, zLp.y);
  vTUV = (zLp + zSize * 0.5) / zSize;
  vTWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;
`;
const FRAG_PARS = /* glsl */ `
uniform sampler2D zNormal; uniform sampler2D zSplat0; uniform sampler2D zSplat1; uniform sampler2D zHoles;
uniform highp sampler2DArray zLayers;
uniform vec4 zLayerA[8]; // tiling per metre, triplanar flag, roughness, used
uniform vec2 zCliff; // cos(angle) (0 = off), layer
uniform float zCount;
varying vec2 vTUV; varying vec3 vTWorld;
vec4 zSampleLayer(int i, vec3 wp, vec3 n) {
  vec4 a = zLayerA[i];
  float fi = float(i);
  if (a.y > 0.5) {
    vec3 w = pow(abs(n), vec3(4.0)); w /= (w.x + w.y + w.z);
    vec4 cx = texture(zLayers, vec3(wp.zy * a.x, fi));
    vec4 cy = texture(zLayers, vec3(wp.xz * a.x, fi));
    vec4 cz = texture(zLayers, vec3(wp.xy * a.x, fi));
    return cx * w.x + cy * w.y + cz * w.z;
  }
  vec4 c = texture(zLayers, vec3(wp.xz * a.x, fi));
  // break up tiling with a second, much larger sample of the same layer
  vec4 m = texture(zLayers, vec3(wp.xz * a.x * 0.137 + 0.31, fi));
  return vec4(c.rgb * (0.78 + 0.44 * m.r / max(0.05, (m.r + m.g + m.b) / 3.0) * 0.5), c.a);
}
`;
const FRAG_MAP = /* glsl */ `
  if (texture2D(zHoles, vTUV).r > 0.5) discard;
  vec3 zN = normalize(texture2D(zNormal, vTUV).xyz * 2.0 - 1.0);
  vec4 zS0 = texture2D(zSplat0, vTUV), zS1 = texture2D(zSplat1, vTUV);
  float zW[8]; zW[0] = zS0.r; zW[1] = zS0.g; zW[2] = zS0.b; zW[3] = zS0.a; zW[4] = zS1.r; zW[5] = zS1.g; zW[6] = zS1.b; zW[7] = zS1.a;
  if (zCliff.x > 0.0) {
    float zc = smoothstep(zCliff.x + 0.06, zCliff.x - 0.06, zN.y);
    int ci = int(zCliff.y);
    for (int i = 0; i < 8; i++) zW[i] = (i == ci) ? mix(zW[i], 1.0, zc) : zW[i] * (1.0 - zc);
  }
  vec3 zCol = vec3(0.0); float zRough = 0.0; float zTot = 0.0;
  vec4 zSm[8]; float zHm = 0.0;
  for (int i = 0; i < 8; i++) {
    if (float(i) >= zCount || zW[i] < 0.004) { zSm[i] = vec4(0.0); continue; }
    zSm[i] = zSampleLayer(i, vTWorld, zN);
    zHm = max(zHm, zSm[i].a + zW[i]);
  }
  // height blend: layers whose texture height plus weight is near the top win, so edges look like real ground
  for (int i = 0; i < 8; i++) {
    if (float(i) >= zCount || zW[i] < 0.004) continue;
    float b = max(zSm[i].a + zW[i] - zHm + 0.25, 0.0) * zW[i];
    zCol += zSm[i].rgb * b; zRough += zLayerA[i].z * b; zTot += b;
  }
  zCol /= max(zTot, 1e-4); zRough /= max(zTot, 1e-4);
  diffuseColor.rgb *= zCol;
`;
const FRAG_NORMAL = /* glsl */ `
  // terrains are never rotated (the system cancels the entity's rotation), so the map normal is the world normal
  normal = normalize((viewMatrix * vec4(zN, 0.0)).xyz);
  nonPerturbedNormal = normal;
`;

function terrainMaterial(uniforms: Record<string, THREE.IUniform>) {
  const m = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9, metalness: 0 });
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, uniforms);
    s.vertexShader = VERT_PARS + s.vertexShader.replace('#include <begin_vertex>', VERT_BEGIN);
    s.fragmentShader = FRAG_PARS + s.fragmentShader
      .replace('#include <map_fragment>', '#include <map_fragment>\n' + FRAG_MAP)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = zRough;')
      .replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\n' + FRAG_NORMAL);
  };
  m.customProgramCacheKey = () => 'zterrain';
  return m;
}

function terrainDepthMaterial(uniforms: Record<string, THREE.IUniform>) {
  const m = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking });
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, uniforms);
    s.vertexShader = VERT_PARS + s.vertexShader.replace('#include <begin_vertex>', VERT_BEGIN);
    s.fragmentShader = 'uniform sampler2D zHoles; varying vec2 vTUV; varying vec3 vTWorld;\n' + s.fragmentShader.replace('#include <clipping_planes_fragment>', '#include <clipping_planes_fragment>\nif (texture2D(zHoles, vTUV).r > 0.5) discard;');
  };
  m.customProgramCacheKey = () => 'zterraind';
  return m;
}

interface Rec {
  data: TerrainData;
  packed: string;
  key: string;
  group: THREE.Group;
  mesh: THREE.Mesh;
  geo: THREE.InstancedBufferGeometry;
  nodeAttr: THREE.InstancedBufferAttribute;
  heightTex: THREE.DataTexture;
  normalTex: THREE.DataTexture;
  splatTex: [THREE.DataTexture, THREE.DataTexture];
  holeTex: THREE.DataTexture;
  layerTex: THREE.DataArrayTexture | null;
  layerKey: string;
  uniforms: Record<string, THREE.IUniform>;
  seen: { h: number; s: number; o: number; f: number };
  /** Grid min/max per finest block, rebuilt when heights change. */
  blocks: { n: number; min: Float32Array; max: Float32Array };
  maxDepth: number;
  collider: { handle: any; version: number; holes: number } | null;
  colliderDue: number;
  fields: InstanceField[];
  fieldKey: string;
  fieldDue: number;
  nodes: number;
  occluder: Float32Array | null;
  occluderVersion: number;
}

export class TerrainSystem implements System {
  name = 'terrain';
  phase = 'late' as const;
  order = 108;
  private recs = new Map<Entity, Rec>();
  private off: (() => void)[] = [];
  private world!: World;
  private geoCache = new Map<number, THREE.InstancedBufferGeometry>();
  /** Debounce for rebuilding colliders and foliage after edits (seconds). */
  rebuildDelay = 0.35;
  private clock = 0;

  constructor(private renderer: Renderer, private sync: RenderSync, private lod?: LODSystem) {}

  init(world: World) {
    this.world = world;
    void initSimplifier();
    const drop = (e: Entity) => this.drop(e);
    this.off.push(world.on('entity:destroyed', drop), world.on('component:removed', ({ entity, type }: any) => type === Terrain && drop(entity)));
    this.lod?.occluderProviders.add((buf) => this.drawOccluders(buf));
  }

  /** The live data of a terrain entity (edit it, then call `markEdited`). */
  data(e: Entity): TerrainData | undefined {
    return this.recs.get(e)?.data;
  }

  /** Every terrain entity with built data. */
  terrains(): Entity[] {
    return [...this.recs.keys()];
  }

  /** Writes the live data back to the component (so it saves) after an edit. Cheap enough to call per stroke. */
  commit(e: Entity) {
    const r = this.recs.get(e);
    const T = this.world.get(e, Terrain);
    if (!r || !T) return;
    r.packed = packTerrain(r.data);
    T.data = r.packed;
    r.key = `${T.size}|d`;
  }

  /** Ground height under a world x/z (the highest terrain there), or null when there is no terrain. */
  heightAt(x: number, z: number): number | null {
    let best: number | null = null;
    for (const [e, r] of this.recs) {
      const t = this.world.get(e, Transform);
      if (!t) continue;
      const lx = x - t.position[0], lz = z - t.position[2], half = r.data.size / 2;
      if (lx < -half || lx > half || lz < -half || lz > half || r.data.isHole(lx, lz)) continue;
      const h = r.data.heightAt(lx, lz) + t.position[1];
      if (best === null || h > best) best = h;
    }
    return best;
  }

  /** Ray against every terrain; returns the entity, the world hit point and distance. */
  raycast(ray: THREE.Ray, maxDist = 5000): { entity: Entity; point: THREE.Vector3; distance: number } | null {
    let best: { entity: Entity; point: THREE.Vector3; distance: number } | null = null;
    for (const [e, r] of this.recs) {
      const t = this.world.get(e, Transform);
      if (!t) continue;
      const o = ray.origin;
      const d = r.data.raycast(o.x - t.position[0], o.y - t.position[1], o.z - t.position[2], ray.direction.x, ray.direction.y, ray.direction.z, maxDist);
      if (d >= 0 && (!best || d < best.distance)) best = { entity: e, point: ray.at(d, new THREE.Vector3()), distance: d };
    }
    return best;
  }

  /** Triangles of a terrain in world space with holes left out (for navmesh builders). */
  navGeometry(e: Entity, step = 2): { positions: Float32Array; indices: Uint32Array } | null {
    const r = this.recs.get(e);
    const t = this.world.get(e, Transform);
    if (!r || !t) return null;
    const g = terrainTriangles(r.data, step);
    for (let i = 0; i < g.positions.length; i += 3) { g.positions[i] += t.position[0]; g.positions[i + 1] += t.position[1]; g.positions[i + 2] += t.position[2]; }
    return g;
  }

  /** Counts for the inspector and tests. */
  info(e: Entity) {
    const r = this.recs.get(e);
    if (!r) return null;
    return {
      nodes: r.nodes,
      res: r.data.res,
      collider: r.collider ? (r.collider.holes ? 'trimesh' : 'heightfield') : 'none',
      foliage: r.data.foliage.map((f) => f.count),
      fields: r.fields.map((f) => ({ ...f.stats, perLevel: [...f.stats.perLevel] })),
    };
  }

  private drop(e: Entity) {
    const r = this.recs.get(e);
    if (!r) return;
    r.group.removeFromParent();
    r.heightTex.dispose(); r.normalTex.dispose(); r.splatTex[0].dispose(); r.splatTex[1].dispose(); r.holeTex.dispose(); r.layerTex?.dispose();
    (r.mesh.material as THREE.Material).dispose();
    r.mesh.customDepthMaterial?.dispose();
    for (const f of r.fields) { liveFields.delete(f); f.dispose(); }
    this.dropCollider(r);
    this.recs.delete(e);
  }

  private dropCollider(r: Rec) {
    const ph = this.world.services.get('physics') as Physics | undefined;
    if (r.collider && ph?.world) {
      try { ph.world.removeCollider(r.collider.handle, false); } catch { /* world already freed */ }
    }
    r.collider = null;
  }

  private create(e: Entity, T: ReturnType<typeof Terrain.create>): Rec {
    const res = Number(T.resolution) || 257;
    let data: TerrainData;
    let packed = T.data;
    if (T.data) {
      data = unpackTerrain(T.data, T.size);
    } else {
      data = new TerrainData(res, T.size);
      if (T.generate === 'hills') generateHills(data, T.height, T.seed, 1);
      else if (T.generate === 'mountains') generateHills(data, T.height * 2.4, T.seed, 0.6);
      if (T.generate !== 'flat') autoSplat(data, [{ layer: 0 }, { layer: 2, maxHeight: T.height * 0.12 }, { layer: 1, minSlope: 38 }, { layer: 4, minHeight: T.height * 1.6 }]);
      packed = '';
    }
    const n = Math.min(NODE_QUADS, data.res - 1);
    let geo = this.geoCache.get(n);
    if (!geo) this.geoCache.set(n, (geo = patchGeometry(n)));
    const g = geo.clone() as THREE.InstancedBufferGeometry;
    const nodeAttr = new THREE.InstancedBufferAttribute(new Float32Array(4 * 1024), 4);
    nodeAttr.setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('zNode', nodeAttr);
    g.instanceCount = 0;
    const heightTex = new THREE.DataTexture(data.heights, data.res, data.res, THREE.RedFormat, THREE.FloatType);
    heightTex.minFilter = heightTex.magFilter = THREE.NearestFilter;
    heightTex.needsUpdate = true;
    const normalTex = new THREE.DataTexture(new Uint8Array(data.res * data.res * 4), data.res, data.res, THREE.RGBAFormat);
    normalTex.minFilter = THREE.LinearFilter; normalTex.magFilter = THREE.LinearFilter;
    const splatTex = data.splat.map((s) => {
      const t = new THREE.DataTexture(s, data.splatRes, data.splatRes, THREE.RGBAFormat);
      t.minFilter = t.magFilter = THREE.LinearFilter;
      t.needsUpdate = true;
      return t;
    }) as [THREE.DataTexture, THREE.DataTexture];
    const holeTex = new THREE.DataTexture(data.holes, data.res - 1, data.res - 1, THREE.RedFormat, THREE.UnsignedByteType);
    holeTex.minFilter = holeTex.magFilter = THREE.NearestFilter;
    holeTex.needsUpdate = true;
    const uniforms: Record<string, THREE.IUniform> = {
      zHeight: { value: heightTex }, zNormal: { value: normalTex }, zSplat0: { value: splatTex[0] }, zSplat1: { value: splatTex[1] }, zHoles: { value: holeTex },
      zLayers: { value: null }, zLayerA: { value: Array.from({ length: 8 }, () => new THREE.Vector4(0.25, 0, 0.9, 0)) },
      zCliff: { value: new THREE.Vector2(0, 1) }, zCount: { value: 1 }, zSize: { value: data.size }, zRes: { value: data.res },
    };
    const mesh = new THREE.Mesh(g, terrainMaterial(uniforms));
    mesh.customDepthMaterial = terrainDepthMaterial(uniforms);
    mesh.frustumCulled = false;
    mesh.receiveShadow = true;
    mesh.castShadow = T.castShadow;
    mesh.name = 'terrain';
    // picking: march the heightfield instead of the flat patch geometry
    mesh.raycast = (rc, hits) => {
      mesh.updateWorldMatrix(true, false);
      const inv = mesh.matrixWorld.clone().invert();
      const o = rc.ray.origin.clone().applyMatrix4(inv), d = rc.ray.direction.clone().transformDirection(inv);
      const t = data.raycast(o.x, o.y, o.z, d.x, d.y, d.z, rc.far);
      if (t >= 0) {
        const p = o.clone().addScaledVector(d, t).applyMatrix4(mesh.matrixWorld);
        hits.push({ distance: rc.ray.origin.distanceTo(p), point: p, object: mesh } as THREE.Intersection);
      }
    };
    const group = new THREE.Group();
    group.name = 'Terrain';
    group.add(mesh);
    const maxDepth = Math.max(0, Math.round(Math.log2((data.res - 1) / n)));
    const r: Rec = {
      data, packed, key: '', group, mesh, geo: g, nodeAttr, heightTex, normalTex, splatTex, holeTex, layerTex: null, layerKey: '', uniforms,
      seen: { h: -1, s: data.splatVersion, o: data.holeVersion, f: -1 }, blocks: { n: 1 << maxDepth, min: new Float32Array(1), max: new Float32Array(1) }, maxDepth,
      collider: null, colliderDue: 0, fields: [], fieldKey: '', fieldDue: 0, nodes: 0, occluder: null, occluderVersion: -1,
    };
    return r;
  }

  run(world: World, dt: number) {
    this.clock += dt > 0 ? dt : 1 / 60;
    let windSet = false;
    for (const e of world.query([Transform, Terrain])) {
      const T = world.get(e, Terrain)!;
      const node = this.sync.object(e);
      if (!node) continue;
      let r = this.recs.get(e);
      // rebuild when the stored data changed from outside (undo, load) or the shape settings changed
      const key = `${T.size}|${T.data ? 'd' : T.resolution + T.generate + T.height + T.seed}`;
      if (r && ((T.data && T.data !== r.packed) || r.key !== key)) { this.drop(e); r = undefined; }
      if (!r) {
        r = this.create(e, T);
        r.key = key;
        this.recs.set(e, r);
      }
      if (r.group.parent !== node) node.add(r.group);
      // terrains ignore rotation and scale on purpose: heights are metres and colliders match the drawing
      r.group.quaternion.copy(node.quaternion).invert();
      r.group.scale.set(1 / (node.scale.x || 1), 1 / (node.scale.y || 1), 1 / (node.scale.z || 1));
      r.mesh.castShadow = T.castShadow;
      this.syncTextures(r, T);
      this.select(r, T);
      this.syncCollider(e, r, T, world);
      this.syncFoliage(e, r, T);
      if (!windSet) {
        const a = (T.windDirection * Math.PI) / 180;
        setWind(Math.cos(a), Math.sin(a), T.wind);
        windSet = true;
      }
    }
  }

  private syncTextures(r: Rec, T: ReturnType<typeof Terrain.create>) {
    const d = r.data;
    if (r.seen.h !== d.version) {
      r.seen.h = d.version;
      r.heightTex.needsUpdate = true;
      this.buildNormals(r);
      this.buildBlocks(r);
    }
    if (r.seen.s !== d.splatVersion) { r.seen.s = d.splatVersion; r.splatTex[0].needsUpdate = true; r.splatTex[1].needsUpdate = true; }
    if (r.seen.o !== d.holeVersion) { r.seen.o = d.holeVersion; r.holeTex.needsUpdate = true; }
    const layers: TerrainLayer[] = (Array.isArray(T.layers) ? T.layers : DEFAULT_LAYERS).slice(0, MAX_LAYERS);
    const lk = JSON.stringify(layers.map((l) => [l.pattern, l.color, l.color2, l.texture]));
    if (lk !== r.layerKey) {
      r.layerKey = lk;
      r.layerTex?.dispose();
      r.layerTex = this.buildLayerTexture(layers);
      r.uniforms.zLayers.value = r.layerTex;
    }
    layers.forEach((l, i) => (r.uniforms.zLayerA.value[i] as THREE.Vector4).set((l.tiling ?? 2) / 10, l.triplanar ? 1 : 0, l.roughness ?? 0.9, 1));
    r.uniforms.zCount.value = layers.length;
    (r.uniforms.zCliff.value as THREE.Vector2).set(T.cliffAngle > 0 ? Math.cos((T.cliffAngle * Math.PI) / 180) : 0, Math.min(layers.length - 1, T.cliffLayer));
  }

  private buildLayerTexture(layers: TerrainLayer[]) {
    const S = 256;
    const n = Math.max(1, layers.length);
    const px = new Uint8Array(S * S * 4 * n);
    layers.forEach((l, i) => px.set(layerPixels(LAYER_PATTERNS.includes(l.pattern as any) ? l.pattern : 'flat', l.color, l.color2 ?? l.color, S, i * 13 + 1), i * S * S * 4));
    const tex = new THREE.DataArrayTexture(px, S, S, n);
    tex.format = THREE.RGBAFormat;
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.minFilter = THREE.LinearMipmapLinearFilter;
    tex.magFilter = THREE.LinearFilter;
    tex.generateMipmaps = true;
    tex.anisotropy = 4;
    tex.needsUpdate = true;
    // image layers replace the pattern once they load (CC0 textures from Poly Haven / ambientCG work well)
    layers.forEach((l, i) => {
      if (!l.texture || typeof document === 'undefined') return;
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.onload = () => {
        const cv = document.createElement('canvas');
        cv.width = cv.height = S;
        const cx = cv.getContext('2d')!;
        cx.drawImage(img, 0, 0, S, S);
        const d = cx.getImageData(0, 0, S, S).data;
        const off = i * S * S * 4;
        for (let k = 0; k < S * S; k++) {
          px[off + k * 4] = d[k * 4]; px[off + k * 4 + 1] = d[k * 4 + 1]; px[off + k * 4 + 2] = d[k * 4 + 2];
          px[off + k * 4 + 3] = Math.round((d[k * 4] + d[k * 4 + 1] + d[k * 4 + 2]) / 3);
        }
        tex.needsUpdate = true;
      };
      img.src = l.texture;
    });
    return tex;
  }

  private buildNormals(r: Rec) {
    const d = r.data, n = d.res, H = d.heights, c = d.cell;
    const out = r.normalTex.image.data as Uint8Array;
    for (let j = 0; j < n; j++)
      for (let i = 0; i < n; i++) {
        const hl = H[j * n + Math.max(0, i - 1)], hr = H[j * n + Math.min(n - 1, i + 1)];
        const hd = H[Math.max(0, j - 1) * n + i], hu = H[Math.min(n - 1, j + 1) * n + i];
        const nx = hl - hr, ny = 2 * c, nz = hd - hu;
        const l = Math.hypot(nx, ny, nz);
        const k = (j * n + i) * 4;
        out[k] = ((nx / l) * 0.5 + 0.5) * 255; out[k + 1] = ((ny / l) * 0.5 + 0.5) * 255; out[k + 2] = ((nz / l) * 0.5 + 0.5) * 255; out[k + 3] = 255;
      }
    r.normalTex.needsUpdate = true;
  }

  private buildBlocks(r: Rec) {
    const d = r.data, bn = r.blocks.n, per = (d.res - 1) / bn;
    const min = new Float32Array(bn * bn).fill(Infinity), max = new Float32Array(bn * bn).fill(-Infinity);
    for (let j = 0; j < d.res; j++)
      for (let i = 0; i < d.res; i++) {
        const h = d.heights[j * d.res + i];
        // a vertex on a block border belongs to both blocks
        for (const bj of [Math.floor(j / per), Math.ceil(j / per) - 1])
          for (const bi of [Math.floor(i / per), Math.ceil(i / per) - 1]) {
            if (bi < 0 || bj < 0 || bi >= bn || bj >= bn) continue;
            const k = bj * bn + bi;
            if (h < min[k]) min[k] = h;
            if (h > max[k]) max[k] = h;
          }
      }
    r.blocks.min = min;
    r.blocks.max = max;
  }

  /** Quadtree selection: split nodes near the camera, cull nodes outside the frustum, write one instance per node. */
  private select(r: Rec, T: ReturnType<typeof Terrain.create>) {
    const cam = this.renderer.camera;
    r.group.updateWorldMatrix(true, false);
    const camLocal = cam.getWorldPosition(new THREE.Vector3()).applyMatrix4(r.group.matrixWorld.clone().invert());
    const frustum = new THREE.Frustum().setFromProjectionMatrix(new THREE.Matrix4().multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse));
    const S = r.data.size, half = S / 2, bn = r.blocks.n;
    const arr = r.nodeAttr.array as Float32Array;
    let count = 0;
    const box = new THREE.Box3();
    const range = (bx: number, bz: number, span: number) => {
      let lo = Infinity, hi = -Infinity;
      for (let j = bz; j < bz + span; j++) for (let i = bx; i < bx + span; i++) { lo = Math.min(lo, r.blocks.min[j * bn + i]); hi = Math.max(hi, r.blocks.max[j * bn + i]); }
      return [lo, hi];
    };
    const visit = (depth: number, bx: number, bz: number) => {
      const span = bn >> depth;
      const size = S / (1 << depth);
      const x0 = -half + (bx / bn) * S, z0 = -half + (bz / bn) * S;
      const [lo, hi] = range(bx, bz, span);
      box.min.set(x0, lo - 1, z0);
      box.max.set(x0 + size, hi + 1, z0 + size);
      const wbox = box.clone().applyMatrix4(r.group.matrixWorld);
      if (!frustum.intersectsBox(wbox)) return;
      const dist = box.distanceToPoint(camLocal);
      if (depth < r.maxDepth && dist < size * T.lodDistance) {
        const h2 = span >> 1;
        visit(depth + 1, bx, bz); visit(depth + 1, bx + h2, bz); visit(depth + 1, bx, bz + h2); visit(depth + 1, bx + h2, bz + h2);
        return;
      }
      if (count * 4 >= arr.length) return;
      arr[count * 4] = x0; arr[count * 4 + 1] = z0; arr[count * 4 + 2] = size; arr[count * 4 + 3] = depth;
      count++;
    };
    visit(0, 0, 0);
    r.nodes = count;
    r.geo.instanceCount = count;
    r.nodeAttr.needsUpdate = true;
    r.nodeAttr.addUpdateRange(0, count * 4);
  }

  private syncCollider(e: Entity, r: Rec, T: ReturnType<typeof Terrain.create>, world: World) {
    const ph = world.services.get('physics') as Physics | undefined;
    if (!ph?.world) return;
    if (!T.collider) { if (r.collider) this.dropCollider(r); return; }
    ph.surfaceAt ??= (x, z) => this.heightAt(x, z);
    const t = world.get(e, Transform)!;
    const ver = r.data.version * 1000 + r.data.holeVersion;
    if (r.collider && r.collider.version === ver) {
      const p = r.collider.handle.translation();
      if (p.x !== t.position[0] || p.y !== t.position[1] || p.z !== t.position[2]) r.collider.handle.setTranslation({ x: t.position[0], y: t.position[1], z: t.position[2] });
      return;
    }
    // while sculpting, wait until the brush has rested before rebuilding (a 1025^2 heightfield takes a while)
    if (r.collider) {
      if (!r.colliderDue) { r.colliderDue = this.clock + this.rebuildDelay; return; }
      if (this.clock < r.colliderDue) return;
    }
    r.colliderDue = 0;
    this.dropCollider(r);
    const R = ph.R;
    const d = r.data;
    const holes = d.hasHoles();
    let desc;
    if (!holes) {
      desc = R.ColliderDesc.heightfield(d.res - 1, d.res - 1, rapierHeights(d), { x: d.size, y: 1, z: d.size });
    } else {
      // Rapier's heightfield has no holes, so a terrain with holes becomes a triangle mesh without those cells
      const g = terrainTriangles(d, 1);
      desc = R.ColliderDesc.trimesh(g.positions, g.indices);
    }
    desc.setTranslation(t.position[0], t.position[1], t.position[2]).setFriction(0.9);
    const c = ph.world.createCollider(desc);
    ph.registerCollider(c, e);
    r.collider = { handle: c, version: ver, holes: holes ? 1 : 0 };
  }

  private syncFoliage(e: Entity, r: Rec, T: ReturnType<typeof Terrain.create>) {
    const layers: FoliageLayer[] = Array.isArray(T.foliage) ? T.foliage : [];
    const key = JSON.stringify(layers) + '|' + r.data.foliageVersion + '|' + r.data.version;
    if (key === r.fieldKey) return;
    if (!simplifierReady()) return;
    // while painting or sculpting, rebuild at most a few times a second
    if (r.fields.length || r.fieldKey) {
      if (!r.fieldDue) { r.fieldDue = this.clock + this.rebuildDelay * 0.6; return; }
      if (this.clock < r.fieldDue) return;
    }
    r.fieldDue = 0;
    r.fieldKey = key;
    for (const f of r.fields) { f.removeFromParent(); f.dispose(); liveFields.delete(f); }
    r.fields = [];
    layers.forEach((L, li) => {
      const inst = r.data.foliage[li];
      if (!inst || !inst.count) return;
      const kind = FOLIAGE_KINDS.includes(L.kind as any) ? L.kind : 'bush';
      const def = foliageDefaults(kind);
      const ck = `${kind}|${L.color ?? ''}|${L.seed ?? li + 1}`;
      let art = foliageCache.get(ck);
      if (!art) {
        const geo = foliageGeometry(kind, L.color ?? '', L.seed ?? li + 1);
        art = { chain: def.ratios.length ? lodChain(geo, def.ratios, 0.05) : [geo], mat: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.92, metalness: 0, side: kind === 'grass' || kind === 'flower' ? THREE.DoubleSide : THREE.FrontSide }) };
        foliageCache.set(ck, art);
      }
      const { chain, mat } = art;
      const shadows = L.shadows ?? def.shadow;
      const f = new InstanceField({
        name: 'Foliage ' + kind,
        levels: chain.map((g, i) => ({ geometry: g, material: mat, screenSize: def.screens[i] ?? 0, castShadow: shadows && i < 2 })),
        impostor: (L.impostor ?? def.impostor) ? { frames: 8, size: 128 } : false,
        cullDistance: L.cullDistance ?? def.cullDistance,
        cullScreenSize: def.cullScreen,
        cellSize: kind === 'grass' || kind === 'flower' ? 16 : 48,
        wind: def.wind,
      });
      const data = new Float32Array(inst.count * 5);
      for (let k = 0; k < inst.count; k++) {
        const x = inst.data[k * 4], z = inst.data[k * 4 + 1];
        data.set([x, r.data.heightAt(x, z) - 0.05, z, inst.data[k * 4 + 2], inst.data[k * 4 + 3]], k * 5);
      }
      f.setInstances(data, inst.count);
      f.build(this.renderer.three);
      // foliage is not pickable on its own: clicking a tree selects the terrain
      f.traverse((o) => { if ((o as any).isMesh) o.raycast = () => {}; });
      r.group.add(f);
      liveFields.add(f);
      r.fields.push(f);
    });
    void e;
  }

  private drawOccluders(buf: import('../lod/occlusion').OcclusionBuffer) {
    for (const [e, r] of this.recs) {
      const t = this.world.get(e, Transform);
      if (!t) continue;
      const B = 40;
      if (r.occluderVersion !== r.data.version || !r.occluder) {
        r.occluderVersion = r.data.version;
        const g = minHeightGrid(r.data, B);
        const pos = new Float32Array((B + 1) * (B + 1) * 3);
        for (let j = 0; j <= B; j++)
          for (let i = 0; i <= B; i++) {
            const k = (j * (B + 1) + i) * 3;
            pos[k] = -r.data.size / 2 + (i / B) * r.data.size; pos[k + 1] = g[j * (B + 1) + i]; pos[k + 2] = -r.data.size / 2 + (j / B) * r.data.size;
          }
        r.occluder = pos;
      }
      if (r.data.hasHoles()) continue; // holes would need cutting out of the occluder; skip to stay safe
      const pos = r.occluder.slice();
      for (let k = 0; k < pos.length; k += 3) { pos[k] += t.position[0]; pos[k + 1] += t.position[1]; pos[k + 2] += t.position[2]; }
      const idx: number[] = [];
      for (let j = 0; j < B; j++) for (let i = 0; i < B; i++) { const a = j * (B + 1) + i; idx.push(a, a + B + 1, a + 1, a + 1, a + B + 1, a + B + 2); }
      buf.addTriangles(pos, idx);
    }
  }

  dispose() {
    for (const e of [...this.recs.keys()]) this.drop(e);
    for (const f of this.off) f();
  }
}
