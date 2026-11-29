/**
 * InstanceField: many copies of the same mesh (trees, rocks, grass, props) drawn with GPU instancing, split
 * into square cells. Each cell is culled by the camera frustum, by distance and (optionally) by the CPU
 * occlusion buffer. Inside a visible cell every instance picks its own LOD level on the GPU from its distance,
 * with a dithered cross-fade between levels, and far away it becomes a camera-facing impostor card baked
 * from the full mesh. Wind sways vertices by their height above the instance's base.
 *
 * It is data, not entities: 50 000 trees cost 50 000 x 5 floats, not 50 000 entities.
 */
import * as THREE from 'three';
import { distanceForScreenSize } from './simplify';
import type { OcclusionBuffer } from './occlusion';

/** Uniforms every field shares: the LOD camera position, time and wind. `updateFieldUniforms` sets them. */
export const fieldUniforms = {
  zCam: { value: new THREE.Vector3() },
  zTime: { value: 0 },
  /** x, z = direction, y = strength (m of sway at 1 m height), w = speed. */
  zWind: { value: new THREE.Vector4(1, 0.25, 0, 1.2) },
};

export function updateFieldUniforms(camera: THREE.Camera, time: number) {
  camera.getWorldPosition(fieldUniforms.zCam.value);
  fieldUniforms.zTime.value = time;
}

export function setWind(dirX: number, dirZ: number, strength: number, speed = 1.2) {
  const l = Math.hypot(dirX, dirZ) || 1;
  fieldUniforms.zWind.value.set(dirX / l, strength, dirZ / l, speed);
}

const VERT_HEAD = /* glsl */ `
uniform vec3 zCam; uniform float zTime; uniform vec4 zWind; uniform vec4 zRange; uniform float zWindAmt;
varying vec2 zFade;
`;
// zRange: near, far, fade width, 1 = this is the last mesh level before nothing
const VERT_BEGIN = /* glsl */ `
  vec3 zIP = vec3(modelMatrix * vec4(instanceMatrix[3].xyz, 1.0));
  float zS = max(1e-3, length(instanceMatrix[0].xyz));
  float zD = distance(zIP, zCam) / zS;
  zFade = vec2(clamp((zD - (zRange.x - zRange.z)) / (2.0 * zRange.z) , 0.0, 1.0), clamp(((zRange.y + zRange.z) - zD) / (2.0 * zRange.z), 0.0, 1.0));
  if (zRange.x <= 0.0) zFade.x = 1.0;
  float zPhase = zIP.x * 0.21 + zIP.z * 0.17;
  float zSway = sin(zTime * zWind.w + zPhase) * 0.7 + sin(zTime * zWind.w * 2.3 + zPhase * 1.7) * 0.3;
  float zH = max(0.0, transformed.y);
  transformed.xz += vec2(zWind.x, zWind.z) * zWind.y * zWindAmt * zSway * zH * zH * 0.25;
`;
const VERT_END_COLOR = /* glsl */ `
  if (zFade.x <= 0.0 || zFade.y <= 0.0) gl_Position = vec4(0.0, 0.0, 2.0, 1.0);
`;
const VERT_END_DEPTH = /* glsl */ `
  if (zFade.x < 0.5 || zFade.y < 0.5) gl_Position = vec4(0.0, 0.0, 2.0, 1.0);
`;
const FRAG_HEAD = /* glsl */ `
varying vec2 zFade;
float zDither() { return fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))); }
`;
const FRAG_BEGIN = /* glsl */ `
  { float zn = zDither(); if (zn >= zFade.x || zn < 1.0 - zFade.y) discard; }
`;

/** Patches a material (mesh or depth) for per-instance LOD selection, cross-fade and wind. */
export function patchFieldMaterial(m: THREE.Material, range: THREE.Vector4, windAmount: number, depth = false) {
  const windU = { value: windAmount };
  m.onBeforeCompile = (s) => {
    s.uniforms.zCam = fieldUniforms.zCam;
    s.uniforms.zTime = fieldUniforms.zTime;
    s.uniforms.zWind = fieldUniforms.zWind;
    s.uniforms.zRange = { value: range };
    s.uniforms.zWindAmt = windU;
    s.vertexShader = VERT_HEAD + s.vertexShader
      .replace('#include <begin_vertex>', '#include <begin_vertex>\n#ifdef USE_INSTANCING\n' + VERT_BEGIN + '\n#endif')
      .replace('#include <project_vertex>', '#include <project_vertex>\n#ifdef USE_INSTANCING\n' + (depth ? VERT_END_DEPTH : VERT_END_COLOR) + '\n#endif');
    if (!depth) s.fragmentShader = FRAG_HEAD + s.fragmentShader.replace('#include <clipping_planes_fragment>', '#include <clipping_planes_fragment>\n' + FRAG_BEGIN);
    else s.fragmentShader = s.fragmentShader;
  };
  m.customProgramCacheKey = () => 'zfield' + (depth ? 'd' : 'c');
  (m.userData as any).zWind = windU;
  return m;
}

export interface FieldLevel {
  geometry: THREE.BufferGeometry;
  material: THREE.Material;
  /** Show this level while the instance covers at least this fraction of the screen height. */
  screenSize: number;
  castShadow?: boolean;
}

export interface InstanceFieldOptions {
  name?: string;
  levels: FieldLevel[];
  /** Bake a camera-facing impostor from level 0 and show it below the last level's screen size. */
  impostor?: boolean | { frames?: number; size?: number };
  /** Hide instances smaller than this fraction of the screen height. */
  cullScreenSize?: number;
  /** Hard distance limit in metres. */
  cullDistance?: number;
  cellSize?: number;
  /** Cross-fade band as a fraction of each switch distance (0.08 = 8 %). */
  fade?: number;
  /** 0 = rigid, 1 = grass. */
  wind?: number;
  receiveShadow?: boolean;
}

export interface FieldStats {
  instances: number;
  cells: number;
  visibleCells: number;
  occludedCells: number;
  draws: number;
  /** Estimated instances per level, last entry = impostors (sampled every few frames). */
  perLevel: number[];
  /** Triangles submitted (upper bound: every instance in a visible cell's visible levels). */
  triangles: number;
}

interface Cell {
  box: THREE.Box3;
  meshes: (THREE.InstancedMesh | null)[];
  minScale: number;
  maxScale: number;
  start: number;
  count: number;
}

const tmpM = new THREE.Matrix4(), tmpQ = new THREE.Quaternion(), tmpP = new THREE.Vector3(), tmpS = new THREE.Vector3(), UP = new THREE.Vector3(0, 1, 0);
const frustum = new THREE.Frustum(), projView = new THREE.Matrix4();

export class InstanceField extends THREE.Group {
  /** x, y, z, rotation about Y (radians), uniform scale per instance. */
  data: Float32Array<ArrayBufferLike> = new Float32Array(0);
  count = 0;
  /** Optional full transforms (16 floats per instance, column-major). When set they replace rotY/scale. */
  matrices: Float32Array<ArrayBufferLike> | null = null;
  readonly opts: Required<Omit<InstanceFieldOptions, 'name' | 'impostor'>> & { impostor: InstanceFieldOptions['impostor'] };
  private cells: Cell[] = [];
  private mats: THREE.Material[] = [];
  private depthMats: THREE.Material[] = [];
  private ranges: THREE.Vector4[] = [];
  private impostorGeo: THREE.BufferGeometry | null = null;
  private impostorMat: THREE.ShaderMaterial | null = null;
  private impostorTarget: THREE.WebGLRenderTarget | null = null;
  readonly radius: number;
  readonly height: number;
  readonly stats: FieldStats = { instances: 0, cells: 0, visibleCells: 0, occludedCells: 0, draws: 0, perLevel: [], triangles: 0 };
  private frameNo = 0;
  occlusion: OcclusionBuffer | null = null;
  /** Distances (metres at scale 1) where levels switch; last = cull. Recomputed from screen sizes each update. */
  readonly switchDistances: number[] = [];

  constructor(o: InstanceFieldOptions) {
    super();
    this.name = o.name ?? 'InstanceField';
    this.opts = { cullScreenSize: 0.004, cullDistance: 1500, cellSize: 48, fade: 0.08, wind: 0, receiveShadow: true, ...o, impostor: o.impostor };
    const g0 = o.levels[0].geometry;
    g0.computeBoundingBox();
    g0.computeBoundingSphere();
    const bb = g0.boundingBox!;
    this.radius = Math.max(0.05, g0.boundingSphere!.radius);
    this.height = Math.max(0.05, bb.max.y);
    const n = o.levels.length + (o.impostor ? 1 : 0);
    for (let i = 0; i < n; i++) this.ranges.push(new THREE.Vector4(0, 1e9, 1, 0));
    o.levels.forEach((L, i) => {
      const m = L.material.clone();
      patchFieldMaterial(m, this.ranges[i], this.opts.wind);
      this.mats.push(m);
      const d = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking });
      patchFieldMaterial(d, this.ranges[i], this.opts.wind, true);
      this.depthMats.push(d);
    });
    this.matrixAutoUpdate = false;
  }

  /** Replaces all instances. `data` holds 5 floats per instance: x, y, z, rotY, scale. */
  setInstances(data: Float32Array<ArrayBufferLike>, count = data.length / 5) {
    this.data = data;
    this.count = count;
  }

  /** Adds one instance (call build() after adding). */
  addInstance(x: number, y: number, z: number, rotY = 0, scale = 1) {
    if (this.data.length < (this.count + 1) * 5) {
      const g = new Float32Array(Math.max(64, this.data.length * 2));
      g.set(this.data);
      this.data = g;
    }
    this.data.set([x, y, z, rotY, scale], this.count * 5);
    this.count++;
  }

  /**
   * Builds the cell meshes. Pass the renderer to bake the impostor (skipped without one).
   */
  build(renderer?: THREE.WebGLRenderer) {
    this.clearCells();
    if (this.opts.impostor && renderer && !this.impostorMat) this.bakeImpostor(renderer);
    const cs = this.opts.cellSize;
    const buckets = new Map<string, number[]>();
    for (let i = 0; i < this.count; i++) {
      const k = `${Math.floor(this.data[i * 5] / cs)},${Math.floor(this.data[i * 5 + 2] / cs)}`;
      let b = buckets.get(k);
      if (!b) buckets.set(k, (b = []));
      b.push(i);
    }
    // reorder instances cell by cell so stats can sample them quickly
    const sorted = new Float32Array(this.count * 5);
    const sortedM = this.matrices ? new Float32Array(this.count * 16) : null;
    let o = 0;
    for (const ids of buckets.values()) {
      const cell: Cell = { box: new THREE.Box3(), meshes: [], minScale: Infinity, maxScale: 0, start: o / 5, count: ids.length };
      for (const i of ids) {
        sorted.set(this.data.subarray(i * 5, i * 5 + 5), o);
        if (sortedM) sortedM.set(this.matrices!.subarray(i * 16, i * 16 + 16), (o / 5) * 16);
        o += 5;
      }
      const levels = [...this.opts.levels.map((L) => L.geometry)];
      const mats: THREE.Material[] = [...this.mats];
      if (this.impostorMat) { levels.push(this.impostorGeo!); mats.push(this.impostorMat); }
      levels.forEach((geo, li) => {
        const m = new THREE.InstancedMesh(geo, mats[li], ids.length);
        m.frustumCulled = false;
        const L = this.opts.levels[li];
        m.castShadow = !!L?.castShadow;
        m.receiveShadow = this.opts.receiveShadow && li < this.opts.levels.length;
        if (L) m.customDepthMaterial = this.depthMats[li];
        m.matrixAutoUpdate = false;
        cell.meshes.push(m);
      });
      ids.forEach((_, k) => {
        const b = cell.start * 5 + k * 5;
        const x = sorted[b], y = sorted[b + 1], z = sorted[b + 2], r = sorted[b + 3], s = sorted[b + 4];
        if (sortedM) tmpM.fromArray(sortedM, (cell.start + k) * 16);
        else tmpM.compose(tmpP.set(x, y, z), tmpQ.setFromAxisAngle(UP, r), tmpS.set(s, s, s));
        for (const m of cell.meshes) m!.setMatrixAt(k, tmpM);
        cell.minScale = Math.min(cell.minScale, s);
        cell.maxScale = Math.max(cell.maxScale, s);
        cell.box.expandByPoint(tmpP.set(x, y, z));
      });
      const pad = this.radius * cell.maxScale;
      cell.box.min.addScalar(-pad);
      cell.box.max.addScalar(pad);
      cell.box.max.y += this.height * cell.maxScale;
      for (const m of cell.meshes) { m!.instanceMatrix.needsUpdate = true; m!.visible = false; this.add3(m!); }
      this.cells.push(cell);
    }
    this.data = sorted;
    if (sortedM) this.matrices = sortedM;
    this.stats.instances = this.count;
    this.stats.cells = this.cells.length;
    this.stats.perLevel = new Array(this.opts.levels.length + (this.impostorMat ? 1 : 0)).fill(0);
  }

  private add3(o: THREE.Object3D) {
    super.add(o);
  }

  /** Per frame: switch distances from the camera's field of view, cell culling, and stats. */
  update(camera: THREE.PerspectiveCamera) {
    const fov = camera.fov ?? 55;
    const L = this.opts.levels;
    const R = this.radius;
    const fadeK = this.opts.fade;
    this.switchDistances.length = 0;
    const cullD = Math.min(this.opts.cullDistance, distanceForScreenSize(R, this.opts.cullScreenSize, fov));
    let near = 0;
    const nLevels = L.length + (this.impostorMat ? 1 : 0);
    for (let i = 0; i < nLevels; i++) {
      const next = i + 1 < L.length ? distanceForScreenSize(R, L[i + 1].screenSize, fov) : i + 1 < nLevels ? distanceForScreenSize(R, L[L.length - 1].screenSize * 0.5, fov) : cullD;
      const far = Math.min(next, cullD);
      const r = this.ranges[i];
      r.set(i === 0 ? 0 : near, i === nLevels - 1 ? cullD : far, Math.max(0.5, far * fadeK), 0);
      // the last level fades out over a wider band so it does not pop at the cull distance
      if (i === nLevels - 1) r.z = Math.max(1, cullD * 0.06);
      this.switchDistances.push(r.y);
      near = far;
      if (far >= cullD) {
        for (let k = i + 1; k < nLevels; k++) this.ranges[k].set(1e9, 1e9, 1, 0);
        break;
      }
    }
    this.updateMatrixWorld();
    projView.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    frustum.setFromProjectionMatrix(projView);
    const cam = fieldUniforms.zCam.value;
    camera.getWorldPosition(cam);
    const local = this.worldToLocal(cam.clone());
    let vis = 0, occl = 0, draws = 0, tris = 0;
    const box = new THREE.Box3();
    for (const c of this.cells) {
      box.copy(c.box).applyMatrix4(this.matrixWorld);
      let show = frustum.intersectsBox(box);
      const dMin = c.box.distanceToPoint(local);
      if (show && dMin / Math.max(1e-3, c.maxScale) > cullD) show = false;
      if (show && this.occlusion && this.occlusion.occluded(box)) { show = false; occl++; }
      if (show) vis++;
      const dMax = dMin + c.box.getSize(tmpP).length();
      c.meshes.forEach((m, li) => {
        const r = this.ranges[li];
        const lo = dMin / c.maxScale, hi = dMax / c.minScale;
        const on = show && hi >= r.x - r.z && lo <= r.y + r.z;
        m!.visible = on;
        if (on) { draws++; tris += c.count * ((m!.geometry.index?.count ?? m!.geometry.attributes.position.count) / 3); }
      });
    }
    this.stats.visibleCells = vis;
    this.stats.occludedCells = occl;
    this.stats.draws = draws;
    this.stats.triangles = tris;
    if (this.frameNo++ % 20 === 0) this.sampleLevels(local);
  }

  private sampleLevels(cam: THREE.Vector3) {
    const per = this.stats.perLevel.fill(0);
    const n = per.length;
    for (const c of this.cells) {
      if (!c.meshes.some((m) => m!.visible)) continue;
      for (let k = 0; k < c.count; k++) {
        const b = (c.start + k) * 5;
        const d = Math.hypot(this.data[b] - cam.x, this.data[b + 1] - cam.y, this.data[b + 2] - cam.z) / this.data[b + 4];
        for (let li = 0; li < n; li++) if (d >= this.ranges[li].x && d < this.ranges[li].y) { per[li]++; break; }
      }
    }
  }

  // ---------------- impostor ----------------

  /** Renders level 0 from `frames` directions around Y into one atlas, used by the far camera-facing cards. */
  bakeImpostor(renderer: THREE.WebGLRenderer) {
    const cfg = typeof this.opts.impostor === 'object' ? this.opts.impostor : {};
    const frames = cfg.frames ?? 8, size = cfg.size ?? 128;
    const g0 = this.opts.levels[0].geometry;
    const bb = g0.boundingBox!;
    const halfW = Math.max(Math.abs(bb.min.x), Math.abs(bb.max.x), Math.abs(bb.min.z), Math.abs(bb.max.z)) * 1.05;
    const top = bb.max.y * 1.02, bottom = Math.min(0, bb.min.y);
    const rt = new THREE.WebGLRenderTarget(frames * size, size, { samples: 4, colorSpace: THREE.LinearSRGBColorSpace, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter });
    const scene = new THREE.Scene();
    const mesh = new THREE.Mesh(g0, this.opts.levels[0].material);
    scene.add(mesh);
    scene.add(new THREE.HemisphereLight(0xcfe3ff, 0x4a4030, 1.6));
    const sun = new THREE.DirectionalLight(0xffffff, 2.2);
    sun.position.set(0.4, 1, 0.6);
    scene.add(sun);
    const cam = new THREE.OrthographicCamera(-halfW, halfW, top, bottom, 0.01, halfW * 4);
    const prevTarget = renderer.getRenderTarget();
    const prevClear = renderer.getClearColor(new THREE.Color()), prevAlpha = renderer.getClearAlpha();
    const prevSciss = renderer.getScissorTest();
    renderer.setRenderTarget(rt);
    renderer.setClearColor(0x000000, 0);
    renderer.setScissorTest(true);
    for (let f = 0; f < frames; f++) {
      const a = (f / frames) * Math.PI * 2;
      cam.position.set(Math.sin(a) * halfW * 2, 0, Math.cos(a) * halfW * 2);
      cam.lookAt(0, 0, 0);
      cam.updateMatrixWorld();
      rt.viewport.set(f * size, 0, size, size);
      rt.scissor.set(f * size, 0, size, size);
      renderer.clear();
      renderer.render(scene, cam);
    }
    rt.viewport.set(0, 0, frames * size, size);
    rt.scissor.set(0, 0, frames * size, size);
    renderer.setScissorTest(prevSciss);
    renderer.setRenderTarget(prevTarget);
    renderer.setClearColor(prevClear, prevAlpha);
    const w = halfW * 2, h = top - bottom;
    this.impostorGeo = new THREE.PlaneGeometry(w, h).translate(0, bottom + h / 2, 0);
    this.impostorTarget = rt;
    const li = this.opts.levels.length;
    this.impostorMat = new THREE.ShaderMaterial({
      uniforms: {
        zAtlas: { value: rt.texture },
        zFrames: { value: frames },
        zCam: fieldUniforms.zCam,
        zRange: { value: this.ranges[li] },
        zTint: { value: new THREE.Color(1, 1, 1) },
        ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog),
      },
      fog: true,
      vertexShader: /* glsl */ `
        uniform vec3 zCam; uniform vec4 zRange; uniform float zFrames;
        varying vec2 vUv; varying vec2 zFade; varying float zFrame;
        #include <fog_pars_vertex>
        void main() {
          vec3 P = vec3(modelMatrix * vec4(instanceMatrix[3].xyz, 1.0));
          float s = length(instanceMatrix[0].xyz);
          float rot = atan(-instanceMatrix[0].z, instanceMatrix[0].x);
          float d = distance(P, zCam) / max(1e-3, s);
          zFade = vec2(clamp((d - (zRange.x - zRange.z)) / (2.0 * zRange.z), 0.0, 1.0), clamp(((zRange.y + zRange.z) - d) / (2.0 * zRange.z), 0.0, 1.0));
          vec2 to = zCam.xz - P.xz; float L = length(to); to = L > 1e-4 ? to / L : vec2(0.0, 1.0);
          vec3 right = vec3(to.y, 0.0, -to.x);
          vec3 wp = P + right * position.x * s + vec3(0.0, position.y * s, 0.0);
          // which baked direction faces the camera, in the instance's own frame
          float a = atan(to.x, to.y) - rot;
          float f = mod(floor(a / 6.2831853 * zFrames + 0.5), zFrames);
          zFrame = f;
          vUv = vec2((f + uv.x) / zFrames, uv.y);
          vec4 mvPosition = viewMatrix * vec4(wp, 1.0);
          gl_Position = projectionMatrix * mvPosition;
          if (zFade.x <= 0.0 || zFade.y <= 0.0) gl_Position = vec4(0.0, 0.0, 2.0, 1.0);
          #include <fog_vertex>
        }`,
      fragmentShader: /* glsl */ `
        uniform sampler2D zAtlas; uniform vec3 zTint;
        varying vec2 vUv; varying vec2 zFade; varying float zFrame;
        #include <fog_pars_fragment>
        float zDither() { return fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))); }
        void main() {
          float zn = zDither(); if (zn >= zFade.x || zn < 1.0 - zFade.y) discard;
          vec4 c = texture2D(zAtlas, vUv);
          if (c.a < 0.5) discard;
          gl_FragColor = vec4(c.rgb / max(c.a, 1e-3) * zTint, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
          #include <fog_fragment>
        }`,
    });
  }

  /** Multiplies impostor colour (to match a darker or warmer scene than the bake lights). */
  setImpostorTint(c: THREE.ColorRepresentation) {
    this.impostorMat?.uniforms.zTint.value.set(c);
  }

  get impostorTexture() {
    return this.impostorTarget?.texture ?? null;
  }

  private clearCells() {
    for (const c of this.cells) for (const m of c.meshes) { m!.removeFromParent(); m!.dispose(); }
    this.cells = [];
  }

  dispose() {
    this.clearCells();
    for (const m of this.mats) m.dispose();
    for (const m of this.depthMats) m.dispose();
    this.impostorMat?.dispose();
    this.impostorTarget?.dispose();
    this.impostorGeo?.dispose();
  }
}

/** All fields alive on the page, for the profiler overlay. */
export const liveFields = new Set<InstanceField>();
