/**
 * Turning compiled material graphs into three.js materials, material instances with parameter overrides,
 * and the GraphMaterial component that puts them on entities.
 */
import * as THREE from 'three';
import { defineComponent } from '../ecs/component';
import type { Entity, System, World } from '../ecs/world';
import { MeshRenderer, Transform } from '../components';
import type { RenderSync } from '../render/sync';
import type { Renderer } from '../render/renderer';
import { compileGraph, type CompiledGraph, type MaterialGraph } from './graph';
import { MATERIAL_PRESETS } from './presets';

/** Shared by every graph material: time, and the main (first directional) light. */
export const materialGlobals = {
  zTime: { value: 0 },
  zSunDir: { value: new THREE.Vector3(0.4, 0.8, 0.3).normalize() },
  zSunColor: { value: new THREE.Color(1, 1, 1) },
};

// ---------------- built-in textures ----------------
const procCache = new Map<string, THREE.Texture>();

/** Small tileable textures made in code, so graphs work with no image files. */
export function graphTexture(name: string): THREE.Texture {
  let t = procCache.get(name);
  if (t) return t;
  const S = 256;
  const px = new Uint8Array(S * S * 4);
  const h = (i: number, j: number, s: number) => {
    let n = (i * 374761393 + j * 668265263 + s * 1442695041) | 0;
    n = Math.imul(n ^ (n >>> 13), 1274126177);
    return ((n ^ (n >>> 16)) >>> 0) / 4294967295;
  };
  const vn = (x: number, y: number, p: number, s: number) => {
    const i = Math.floor(x), j = Math.floor(y), fx = x - i, fy = y - j, u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy);
    const w = (a: number) => ((a % p) + p) % p;
    return (h(w(i), w(j), s) * (1 - u) + h(w(i + 1), w(j), s) * u) * (1 - v) + (h(w(i), w(j + 1), s) * (1 - u) + h(w(i + 1), w(j + 1), s) * u) * v;
  };
  for (let y = 0; y < S; y++)
    for (let x = 0; x < S; x++) {
      const u = x / S, v = y / S;
      let r = 0, g = 0, b = 0;
      switch (name) {
        case 'proc:checker': { const c = (Math.floor(u * 8) + Math.floor(v * 8)) % 2 ? 0.85 : 0.25; r = g = b = c; break; }
        case 'proc:noise': { let s = 0, a = 0.5, f = 8; for (let o = 0; o < 5; o++) { s += a * vn(u * f, v * f, f, o); a *= 0.5; f *= 2; } r = g = b = s / 0.97; break; }
        case 'proc:cells': {
          let best = 9; const gx = u * 8, gy = v * 8;
          for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
            const ci = Math.floor(gx) + di, cj = Math.floor(gy) + dj, wi = ((ci % 8) + 8) % 8, wj = ((cj % 8) + 8) % 8;
            best = Math.min(best, Math.hypot(ci + h(wi, wj, 1) - gx, cj + h(wi, wj, 2) - gy));
          }
          r = g = b = Math.min(1, best); break;
        }
        case 'proc:bricks': {
          const row = Math.floor(v * 8), bx = u * 4 + (row % 2) * 0.5, fx = bx - Math.floor(bx), fy = v * 8 - row;
          const mortar = fx < 0.04 || fy < 0.08 ? 1 : 0; const tone = 0.75 + h(Math.floor(bx), row, 3) * 0.25;
          r = mortar ? 0.75 : 0.62 * tone; g = mortar ? 0.72 : 0.3 * tone; b = mortar ? 0.68 : 0.22 * tone; break;
        }
        case 'proc:stripes': { r = g = b = Math.sin(u * Math.PI * 16) * 0.5 + 0.5; break; }
        case 'proc:bumps': {
          // a tangent-space normal map of soft bumps
          const hh = (a: number, c: number) => vn(a * 8, c * 8, 8, 7);
          const e = 1 / S, dx = (hh(u + e, v) - hh(u - e, v)) * 3, dy = (hh(u, v + e) - hh(u, v - e)) * 3;
          const l = Math.hypot(dx * 40, dy * 40, 1);
          r = (-dx * 40 / l) * 0.5 + 0.5; g = (-dy * 40 / l) * 0.5 + 0.5; b = (1 / l) * 0.5 + 0.5; break;
        }
        default: r = g = b = 1;
      }
      const k = (y * S + x) * 4;
      px[k] = Math.min(255, r * 255); px[k + 1] = Math.min(255, g * 255); px[k + 2] = Math.min(255, b * 255); px[k + 3] = 255;
    }
  t = new THREE.DataTexture(px, S, S, THREE.RGBAFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 4;
  t.needsUpdate = true;
  procCache.set(name, t);
  return t;
}

const loader = typeof document !== 'undefined' ? new THREE.TextureLoader() : null;
const urlCache = new Map<string, THREE.Texture>();
function textureFor(src: string, srgb: boolean): THREE.Texture {
  if (!src || src.startsWith('proc:')) {
    const base = graphTexture(src || 'proc:checker');
    if (!srgb || src === 'proc:bumps') return base;
    const key = src + '|srgb';
    let t = procCache.get(key);
    if (!t) { t = base.clone(); t.colorSpace = THREE.SRGBColorSpace; t.needsUpdate = true; procCache.set(key, t); }
    return t;
  }
  const key = src + '|' + srgb;
  let t = urlCache.get(key);
  if (!t) {
    t = loader ? loader.load(src) : new THREE.Texture();
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    t.anisotropy = 4;
    urlCache.set(key, t);
  }
  return t;
}

function uniformValue(kind: string, v: any): any {
  switch (kind) {
    case 'float': return Number(v) || 0;
    case 'vec2': return new THREE.Vector2().fromArray(Array.isArray(v) ? v.map(Number) : [0, 0]);
    case 'vec3': return new THREE.Vector3().fromArray(Array.isArray(v) ? v.map(Number) : [0, 0, 0]);
    case 'color': return new THREE.Color(typeof v === 'string' ? v : '#ffffff');
    case 'texture': return textureFor(v.src, v.srgb);
  }
  return v;
}

const VERT_BEGIN = /* glsl */ `
  vec3 zObjPos = transformed;
  vec3 zOffset = vec3(0.0);
  #ifdef USE_INSTANCING
    mat4 zM = modelMatrix * instanceMatrix;
  #else
    mat4 zM = modelMatrix;
  #endif
  vec3 zWPos0 = (zM * vec4(zObjPos, 1.0)).xyz;
  // the unlit material has no objectNormal, so read the attribute
  vec3 zWNrm0 = normalize(mat3(zM) * normal);
`;
const VERT_END = /* glsl */ `
  transformed += zOffset;
  zLPos = zObjPos;
  zWPos = (zM * vec4(transformed, 1.0)).xyz;
  zWNrm = zWNrm0;
`;
const FRAG_BEGIN = /* glsl */ `
  vec3 zWN = normalize(zWNrm) * (gl_FrontFacing ? 1.0 : -1.0);
  vec3 zBase = vec3(1.0); float zMetal = 0.0; float zRough = 0.5; vec3 zEmit = vec3(0.0); vec3 zNTS = vec3(0.0, 0.0, 1.0); bool zHasN = false; float zAlpha = 1.0; float zClip = 0.0;
`;

export interface GraphMaterialOptions {
  /** Parameter overrides (by exposed parameter name). */
  params?: Record<string, unknown>;
}

/**
 * A three.js material for a compiled graph. Materials made from the same graph share one shader program;
 * each has its own uniforms, so instances only differ in parameter values.
 */
export function createGraphMaterial(c: CompiledGraph, o: GraphMaterialOptions = {}): THREE.Material {
  const m = c.output === 'unlit'
    ? new THREE.MeshBasicMaterial({ color: 0xffffff })
    : new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1, metalness: 1 });
  m.defines = { ...(m.defines ?? {}), USE_UV: '' };
  // RenderSync writes MeshRenderer fields onto the mesh material; give the unlit material somewhere to put them
  if (c.output === 'unlit') Object.assign(m, { emissive: new THREE.Color(), emissiveIntensity: 1, roughness: 1, metalness: 0 });
  m.transparent = c.transparent;
  m.side = c.doubleSided ? THREE.DoubleSide : THREE.FrontSide;
  if (c.additive) { m.blending = THREE.AdditiveBlending; m.depthWrite = false; }
  else if (c.transparent) m.depthWrite = false;
  const uniforms: Record<string, THREE.IUniform> = { ...materialGlobals };
  // three refreshes uniforms.emissive whenever the material has an emissive colour; MeshBasicMaterial's program has none,
  // so the unlit material carries a placeholder (unused by its shader) or every frame throws reading 'value'
  if (c.output === 'unlit') uniforms.emissive = { value: new THREE.Color() };
  for (const [k, u] of Object.entries(c.uniforms)) {
    const pname = k.startsWith('zp_') ? k.slice(3) : '';
    const v = pname && o.params && o.params[pname] !== undefined ? o.params[pname] : u.value;
    uniforms[k] = { value: uniformValue(u.kind, v) };
  }
  m.userData.zGraph = { key: c.key, uniforms, params: c.params };
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, uniforms);
    s.vertexShader = c.vertexPars + s.vertexShader
      .replace('#include <begin_vertex>', '#include <begin_vertex>\n' + VERT_BEGIN + c.vertexBody + '\n' + VERT_END);
    let f = c.fragmentPars + s.fragmentShader;
    f = f.replace('#include <clipping_planes_fragment>', '#include <clipping_planes_fragment>\n' + FRAG_BEGIN + c.fragmentBody + '\n  if (zAlpha < zClip) discard;\n');
    f = f.replace('#include <map_fragment>', '#include <map_fragment>\n  diffuseColor.rgb = zBase;' + (c.output === 'unlit' ? '' : '') + '\n  diffuseColor.a *= zAlpha;');
    if (c.output === 'pbr') {
      f = f.replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n  roughnessFactor = clamp(zRough, 0.02, 1.0);')
        .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\n  metalnessFactor = clamp(zMetal, 0.0, 1.0);')
        .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\n  if (zHasN) { normal = normalize(zTBN(normal, -vViewPosition, vUv) * zNTS); }')
        .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n  totalEmissiveRadiance = zEmit;');
    }
    s.fragmentShader = f;
  };
  m.customProgramCacheKey = () => 'zgraph-' + c.key;
  return m;
}

/** Sets parameter values on a graph material (an instance) without recompiling. */
export function setMaterialParams(m: THREE.Material, params: Record<string, unknown>) {
  const g = m.userData.zGraph as { uniforms: Record<string, THREE.IUniform>; params: { name: string; kind: string }[] } | undefined;
  if (!g) return;
  for (const p of g.params) {
    if (params[p.name] === undefined) continue;
    const u = g.uniforms['zp_' + p.name];
    const v = uniformValue(p.kind, params[p.name]);
    if (u.value?.copy && v?.copy) u.value.copy(v);
    else u.value = v;
  }
}

// ---------------- library and components ----------------

/** Graphs stored with the scene (the editor's material library writes here). */
export const MaterialLibrary = defineComponent('MaterialLibrary', { graphs: { kind: 'json', default: {}, label: 'graphs (name -> graph)' } }, { category: 'Rendering' });

/** Puts a graph material (by name: a starter preset or a graph in the scene's MaterialLibrary) on the entity's meshes. */
export const GraphMaterial = defineComponent(
  'GraphMaterial',
  {
    material: { kind: 'string', default: 'Hologram', label: 'material' },
    params: { kind: 'json', default: {}, label: 'parameter overrides' },
  },
  { category: 'Rendering' },
);

interface Applied { key: string; mat: THREE.Material; meshes: THREE.Mesh[]; originals: Map<THREE.Mesh, THREE.Material | THREE.Material[]>; paramKey: string }

export class GraphMaterialSystem implements System {
  name = 'graph-materials';
  phase = 'late' as const;
  order = 110;
  /** Extra graphs by name (code can register its own). */
  readonly graphs = new Map<string, MaterialGraph>();
  private compiled = new Map<string, CompiledGraph>();
  private applied = new Map<Entity, Applied>();
  private off: (() => void)[] = [];
  /** Compile errors by material name (for the editor). */
  readonly errors = new Map<string, string[]>();

  constructor(private renderer: Renderer, private sync: RenderSync) {}

  init(world: World) {
    const drop = (e: Entity) => this.drop(e);
    this.off.push(world.on('entity:destroyed', drop), world.on('component:removed', ({ entity, type }: any) => (type === GraphMaterial || type === MeshRenderer) && drop(entity)));
  }

  /** The graph for a name: scene library first, then registered graphs, then the starter presets. */
  graph(world: World, name: string): MaterialGraph | undefined {
    for (const e of world.query([MaterialLibrary])) {
      const g = (world.get(e, MaterialLibrary)!.graphs as Record<string, MaterialGraph>)?.[name];
      if (g) return g;
    }
    return this.graphs.get(name) ?? MATERIAL_PRESETS[name];
  }

  /** Compiles (cached by graph content). */
  compile(g: MaterialGraph): CompiledGraph {
    const k = JSON.stringify(g);
    let c = this.compiled.get(k);
    if (!c) {
      c = compileGraph(g);
      if (this.compiled.size > 200) this.compiled.clear();
      this.compiled.set(k, c);
    }
    return c;
  }

  private drop(e: Entity) {
    const a = this.applied.get(e);
    if (!a) return;
    for (const [mesh, mat] of a.originals) if (mesh.material === a.mat) mesh.material = mat;
    a.mat.dispose();
    this.applied.delete(e);
  }

  run(world: World) {
    // edit mode does not advance world time; use the clock there so animated materials still move
    materialGlobals.zTime.value = world.time || performance.now() / 1000;
    // the main light: first directional light in the scene
    let sun: THREE.DirectionalLight | null = null;
    this.renderer.scene.traverseVisible((o) => { if (!sun && (o as THREE.DirectionalLight).isDirectionalLight) sun = o as THREE.DirectionalLight; });
    if (sun) {
      const s = sun as THREE.DirectionalLight;
      s.updateWorldMatrix(true, true);
      const a = new THREE.Vector3().setFromMatrixPosition(s.matrixWorld), b = new THREE.Vector3().setFromMatrixPosition(s.target.matrixWorld);
      materialGlobals.zSunDir.value.copy(a.sub(b).normalize());
      materialGlobals.zSunColor.value.copy(s.color).multiplyScalar(s.intensity / 3);
    }
    for (const e of world.query([Transform, MeshRenderer, GraphMaterial])) {
      const G = world.get(e, GraphMaterial)!;
      const obj = this.sync.object(e);
      if (!obj) continue;
      const graph = this.graph(world, G.material);
      if (!graph) { this.drop(e); continue; }
      const c = this.compile(graph);
      if (c.errors.length) this.errors.set(G.material, c.errors); else this.errors.delete(G.material);
      const meshes: THREE.Mesh[] = [];
      const walk = (o: THREE.Object3D) => { for (const ch of o.children) { if (ch.userData.zronEntity) continue; if ((ch as THREE.Mesh).isMesh && !(ch as any).isInstancedMesh) meshes.push(ch as THREE.Mesh); walk(ch); } };
      walk(obj);
      if (!meshes.length) continue;
      const key = c.key + '|' + G.material;
      let a = this.applied.get(e);
      if (a && a.key !== key) { this.drop(e); a = undefined; }
      if (!a) {
        a = { key, mat: createGraphMaterial(c, { params: G.params }), meshes: [], originals: new Map(), paramKey: JSON.stringify(G.params) };
        this.applied.set(e, a);
      }
      for (const m of meshes) {
        if (m.material === a.mat) continue;
        // keep the LOD levels and the original so removing the component restores it
        if (!m.userData.zLodLevel) a.originals.set(m, m.material);
        m.material = a.mat;
        // RenderSync must not dispose our shared material when the visual changes
        m.userData.zronOwnMaterial = false;
      }
      const pk = JSON.stringify(G.params);
      if (pk !== a.paramKey) { a.paramKey = pk; setMaterialParams(a.mat, G.params ?? {}); }
    }
  }

  dispose() {
    for (const e of [...this.applied.keys()]) this.drop(e);
    for (const f of this.off) f();
  }
}
