import * as THREE from 'three';
import { registerWarmMaterial } from '../render/prewarm';
import type { ParticleSim } from './sim';
import { spriteSheet } from './sprites';
import { evalCurve } from './curves';

const VERT = /* glsl */ `
attribute vec3 iPos;
attribute vec4 iColor;
attribute vec3 iVel;
attribute vec3 iMisc; // size, rotation, frame
uniform vec2 uSheet;
uniform float uStretch;
varying vec2 vUv;
varying vec4 vColor;
varying float vDepth;
#include <fog_pars_vertex>
void main() {
  vec2 q = position.xy;
  float s = iMisc.x;
  vec4 mvPosition;
#if defined(ALIGN_VELOCITY)
  mvPosition = modelViewMatrix * vec4(iPos, 1.0);
  vec3 vv = (modelViewMatrix * vec4(iVel, 0.0)).xyz;
  float l = length(vv.xy);
  vec2 dir = l > 1e-4 ? vv.xy / l : vec2(0.0, 1.0);
  // (side, dir) must keep the quad's winding: side = dir turned clockwise. The old (-dir.y, dir.x) mirrored
  // the quad, so every velocity-aligned particle (sparks, rain) faced away and FrontSide culled it.
  vec2 side = vec2(dir.y, -dir.x);
  mvPosition.xy += side * q.x * s + dir * q.y * (s + length(iVel) * uStretch);
#elif defined(ALIGN_HORIZONTAL)
  float c = cos(iMisc.y), sn = sin(iMisc.y);
  vec2 r = mat2(c, sn, -sn, c) * q * s;
  mvPosition = modelViewMatrix * vec4(iPos + vec3(r.x, 0.01, r.y), 1.0);
#else
  mvPosition = modelViewMatrix * vec4(iPos, 1.0);
  float c = cos(iMisc.y), sn = sin(iMisc.y);
  mvPosition.xy += mat2(c, sn, -sn, c) * q * s;
#endif
  float f = iMisc.z;
  float col = mod(f, uSheet.x), row = floor(f / uSheet.x);
  vUv = (vec2(col, uSheet.y - 1.0 - row) + q + 0.5) / uSheet;
  vColor = iColor;
  vDepth = -mvPosition.z;
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}`;

const FRAG = /* glsl */ `
#include <packing>
uniform sampler2D map;
uniform sampler2D uDepth;
uniform vec2 uRes;
uniform float uNear, uFar, uSoft;
varying vec2 vUv;
varying vec4 vColor;
varying float vDepth;
#include <fog_pars_fragment>
void main() {
  vec4 t = texture2D(map, vUv);
  vec4 c = vColor * t;
#ifdef SOFT
  float sceneZ = -perspectiveDepthToViewZ(texture2D(uDepth, gl_FragCoord.xy / uRes).x, uNear, uFar);
  c.a *= clamp((sceneZ - vDepth) / uSoft, 0.0, 1.0);
#endif
  if (c.a < 0.003) discard;
#ifdef ADDITIVE
  gl_FragColor = vec4(c.rgb * c.a, 1.0);
#else
  gl_FragColor = c;
#endif
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  #include <fog_fragment>
}`;

const TRAIL_VERT = /* glsl */ `
attribute vec4 color4;
varying vec4 vColor;
#include <fog_pars_vertex>
void main() {
  vColor = color4;
  vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}`;
const TRAIL_FRAG = /* glsl */ `
varying vec4 vColor;
#include <fog_pars_fragment>
void main() {
  gl_FragColor = vec4(vColor.rgb * vColor.a, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  #include <fog_fragment>
}`;

/** Shared depth of the scene for soft particles (one per renderer, drawn only when a soft emitter is visible). */
export class SceneDepth {
  readonly target = new THREE.WebGLRenderTarget(1, 1, { depthBuffer: true });
  private mat = new THREE.MeshBasicMaterial({ colorWrite: false });
  frame = -1;
  constructor() {
    this.target.depthTexture = new THREE.DepthTexture(1, 1);
    this.target.depthTexture.type = THREE.UnsignedIntType;
  }
  /** Draws the scene's depth with particle objects hidden. */
  render(r: THREE.WebGLRenderer, scene: THREE.Scene, cam: THREE.Camera, hide: THREE.Object3D[]) {
    const size = r.getDrawingBufferSize(new THREE.Vector2());
    if (this.target.width !== size.x || this.target.height !== size.y) this.target.setSize(size.x, size.y);
    const was = hide.map((o) => o.visible);
    for (const o of hide) o.visible = false;
    const bg = scene.background, ov = scene.overrideMaterial;
    scene.background = null;
    scene.overrideMaterial = this.mat;
    const prev = r.getRenderTarget();
    r.setRenderTarget(this.target);
    r.clear(false, true, false);
    r.render(scene, cam);
    r.setRenderTarget(prev);
    scene.overrideMaterial = ov;
    scene.background = bg;
    hide.forEach((o, i) => (o.visible = was[i]));
  }
  dispose() {
    this.target.dispose();
    this.mat.dispose();
  }
}


const matCache = new Map<string, THREE.ShaderMaterial>();
const texCache = new Map<string, THREE.Texture>();

/**
 * Material for a look + blend + alignment + soft combination. Shared between emitters with the same
 * combination (each emitter only differs in instance data), and registered for shader prewarm.
 */
export function particleMaterial(look: string, blend: 'additive' | 'alpha', align: string, soft: boolean, texture?: string): THREE.ShaderMaterial {
  const key = [look, blend, align, soft ? 1 : 0, texture ?? ''].join('|');
  let m = matCache.get(key);
  if (m) return m;
  let map: THREE.Texture, cols = 1, rows = 1;
  if (look === 'texture' && texture) {
    map = texCache.get(texture) ?? new THREE.TextureLoader().load(texture);
    map.colorSpace = THREE.SRGBColorSpace;
    texCache.set(texture, map);
  } else {
    const s = spriteSheet(look);
    map = s.texture; cols = s.cols; rows = s.rows;
  }
  const defines: Record<string, string> = {};
  if (align === 'velocity') defines.ALIGN_VELOCITY = '';
  if (align === 'horizontal') defines.ALIGN_HORIZONTAL = '';
  if (soft) defines.SOFT = '';
  if (blend === 'additive') defines.ADDITIVE = '';
  m = new THREE.ShaderMaterial({
    vertexShader: VERT,
    fragmentShader: FRAG,
    defines,
    uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, {
      map: { value: null }, uSheet: { value: new THREE.Vector2(cols, rows) }, uStretch: { value: 0 },
      uDepth: { value: null }, uRes: { value: new THREE.Vector2(1, 1) }, uNear: { value: 0.1 }, uFar: { value: 500 }, uSoft: { value: 0.5 },
    }]),
    transparent: true,
    depthWrite: false,
    blending: blend === 'additive' ? THREE.AdditiveBlending : THREE.NormalBlending,
    side: align === 'horizontal' ? THREE.DoubleSide : THREE.FrontSide,
    fog: true,
  });
  m.uniforms.map.value = map;
  matCache.set(key, m);
  registerWarmMaterial(m);
  return m;
}

let trailMat: THREE.ShaderMaterial | null = null;
function trailMaterial() {
  if (!trailMat) {
    trailMat = new THREE.ShaderMaterial({ vertexShader: TRAIL_VERT, fragmentShader: TRAIL_FRAG, uniforms: THREE.UniformsUtils.clone(THREE.UniformsLib.fog), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: true });
    registerWarmMaterial(trailMat);
  }
  return trailMat;
}

const _cam = new THREE.Vector3(), _inv = new THREE.Matrix4();
const pa = [0, 0, 0], pb = [0, 0, 0];

/**
 * Draws one ParticleSim: one instanced draw call for the sprites (plus one for trails when on).
 * Per-instance buffers are sized to maxParticles once; each frame only the live range is uploaded.
 */
export class ParticleRenderer {
  readonly group = new THREE.Group();
  readonly mesh: THREE.Mesh;
  private geo = new THREE.InstancedBufferGeometry();
  private aPos: THREE.InstancedBufferAttribute;
  private aCol: THREE.InstancedBufferAttribute;
  private aVel: THREE.InstancedBufferAttribute;
  private aMisc: THREE.InstancedBufferAttribute;
  private order: Uint32Array;
  private depthKey: Float32Array;
  readonly material: THREE.ShaderMaterial;
  private trail: THREE.Mesh | null = null;
  private tPos: THREE.BufferAttribute | null = null;
  private tCol: THREE.BufferAttribute | null = null;

  constructor(readonly sim: ParticleSim) {
    const n = sim.max, d = sim.def;
    this.geo.setIndex([0, 1, 2, 0, 2, 3]);
    this.geo.setAttribute('position', new THREE.Float32BufferAttribute([-0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0], 3));
    const mk = (k: number) => { const a = new THREE.InstancedBufferAttribute(new Float32Array(n * k), k); a.setUsage(THREE.DynamicDrawUsage); return a; };
    this.aPos = mk(3); this.aCol = mk(4); this.aVel = mk(3); this.aMisc = mk(3);
    this.geo.setAttribute('iPos', this.aPos);
    this.geo.setAttribute('iColor', this.aCol);
    this.geo.setAttribute('iVel', this.aVel);
    this.geo.setAttribute('iMisc', this.aMisc);
    this.geo.instanceCount = 0;
    this.order = new Uint32Array(n);
    this.depthKey = new Float32Array(n);
    const r = d.render;
    this.material = particleMaterial(r.look, r.blend, r.align ?? 'camera', (r.soft ?? 0) > 0, r.texture);
    this.mesh = new THREE.Mesh(this.geo, this.material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = r.blend === 'alpha' ? 10 : 11;
    // per-emitter uniforms go in onBeforeRender, because the material is shared
    // (the material argument is the override material during depth or shadow passes, so use our own)
    this.mesh.onBeforeRender = () => {
      const u = this.material.uniforms;
      u.uStretch.value = r.stretch ?? 0;
      u.uSoft.value = r.soft ?? 0.5;
    };
    this.group.add(this.mesh);
    if (sim.trailLen) {
      const g = new THREE.BufferGeometry();
      const verts = n * sim.trailLen * 2;
      this.tPos = new THREE.BufferAttribute(new Float32Array(verts * 3), 3).setUsage(THREE.DynamicDrawUsage);
      this.tCol = new THREE.BufferAttribute(new Float32Array(verts * 4), 4).setUsage(THREE.DynamicDrawUsage);
      g.setAttribute('position', this.tPos);
      g.setAttribute('color4', this.tCol);
      const idx: number[] = [];
      for (let p = 0; p < n; p++)
        for (let k = 0; k < sim.trailLen - 1; k++) {
          const a = (p * sim.trailLen + k) * 2;
          idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
        }
      g.setIndex(idx);
      g.setDrawRange(0, 0);
      this.trail = new THREE.Mesh(g, trailMaterial());
      this.trail.frustumCulled = false;
      this.trail.renderOrder = 12;
      this.group.add(this.trail);
    }
  }

  /** Points the soft-particle uniforms at the shared scene depth. */
  setDepth(depth: SceneDepth | null, cam: THREE.Camera) {
    const u = this.material.uniforms;
    if (!depth) return;
    u.uDepth.value = depth.target.depthTexture;
    u.uRes.value.set(depth.target.width, depth.target.height);
    const pc = cam as THREE.PerspectiveCamera;
    u.uNear.value = pc.near ?? 0.1;
    u.uFar.value = pc.far ?? 500;
  }

  /** Copies the sim's live particles into the GPU buffers (sorted back to front for alpha blending). */
  update(cam: THREE.Camera) {
    const s = this.sim, n = s.count;
    const P = this.aPos.array as Float32Array, C = this.aCol.array as Float32Array, V = this.aVel.array as Float32Array, M = this.aMisc.array as Float32Array;
    cam.getWorldPosition(_cam);
    // camera in the sim's space (local sims live under the emitter)
    if (s.def.space === 'local') {
      this.group.updateWorldMatrix(true, false);
      _cam.applyMatrix4(_inv.copy(this.group.matrixWorld).invert());
    }
    const sort = s.def.render.blend === 'alpha' && n > 1;
    const ord = this.order;
    for (let i = 0; i < n; i++) ord[i] = i;
    if (sort) {
      const dk = this.depthKey;
      for (let i = 0; i < n; i++) dk[i] = (s.px[i] - _cam.x) ** 2 + (s.py[i] - _cam.y) ** 2 + (s.pz[i] - _cam.z) ** 2;
      ord.subarray(0, n).sort((a, b) => dk[b] - dk[a]);
    }
    for (let j = 0; j < n; j++) {
      const i = ord[j];
      P[j * 3] = s.px[i]; P[j * 3 + 1] = s.py[i]; P[j * 3 + 2] = s.pz[i];
      V[j * 3] = s.vx[i]; V[j * 3 + 1] = s.vy[i]; V[j * 3 + 2] = s.vz[i];
      C[j * 4] = s.outColor[i * 4]; C[j * 4 + 1] = s.outColor[i * 4 + 1]; C[j * 4 + 2] = s.outColor[i * 4 + 2]; C[j * 4 + 3] = s.outColor[i * 4 + 3];
      M[j * 3] = s.outSize[i]; M[j * 3 + 1] = s.rot[i]; M[j * 3 + 2] = s.outFrame[i];
    }
    for (const [a, k] of [[this.aPos, 3], [this.aCol, 4], [this.aVel, 3], [this.aMisc, 3]] as const) {
      a.clearUpdateRanges();
      a.addUpdateRange(0, Math.max(1, n * k));
      a.needsUpdate = true;
    }
    this.geo.instanceCount = n;
    if (this.trail) this.updateTrail(_cam);
  }

  private updateTrail(cam: THREE.Vector3) {
    const s = this.sim, L = s.trailLen, tr = s.def.trail!;
    const P = this.tPos!.array as Float32Array, C = this.tCol!.array as Float32Array;
    const fade = tr.fade ?? 1;
    let quads = 0;
    for (let i = 0; i < s.count; i++) {
      const cnt = s.trailN![i];
      const base = i * L * 2;
      for (let k = 0; k < L; k++) {
        // past the recorded points, collapse onto the last one (zero-area triangles)
        const last = Math.max(0, cnt - 1);
        const kk = Math.min(k, last);
        s.trailPoint(i, kk, pa);
        // segment direction (newer minus older); the tail uses the segment before it
        if (kk < last) s.trailPoint(i, kk + 1, pb);
        else if (kk > 0) { s.trailPoint(i, kk - 1, pb); pb[0] = 2 * pa[0] - pb[0]; pb[1] = 2 * pa[1] - pb[1]; pb[2] = 2 * pa[2] - pb[2]; }
        else { pb[0] = pa[0]; pb[1] = pa[1] - 1; pb[2] = pa[2]; }
        // side = normalize(cross(segment, toCamera))
        const dx = pb[0] - pa[0], dy = pb[1] - pa[1], dz = pb[2] - pa[2];
        const cx = cam.x - pa[0], cy = cam.y - pa[1], cz = cam.z - pa[2];
        let sx = dy * cz - dz * cy, sy = dz * cx - dx * cz, sz = dx * cy - dy * cx;
        const sl = Math.hypot(sx, sy, sz) || 1;
        const u = k / (L - 1);
        const w = (tr.width * 0.5 * evalCurve(tr.widthOverTrail, u, 1 - u)) / sl;
        sx *= w; sy *= w; sz *= w;
        const v = (base + k * 2) * 3;
        P[v] = pa[0] + sx; P[v + 1] = pa[1] + sy; P[v + 2] = pa[2] + sz;
        P[v + 3] = pa[0] - sx; P[v + 4] = pa[1] - sy; P[v + 5] = pa[2] - sz;
        const a = s.outColor[i * 4 + 3] * (1 - u * fade) * (k < cnt ? 1 : 0);
        const c = (base + k * 2) * 4;
        for (let h = 0; h < 2; h++) {
          C[c + h * 4] = s.outColor[i * 4]; C[c + h * 4 + 1] = s.outColor[i * 4 + 1]; C[c + h * 4 + 2] = s.outColor[i * 4 + 2]; C[c + h * 4 + 3] = a;
        }
      }
      quads += L - 1;
    }
    this.tPos!.needsUpdate = true;
    this.tCol!.needsUpdate = true;
    this.trail!.geometry.setDrawRange(0, quads * 6);
  }

  dispose() {
    this.geo.dispose();
    this.trail?.geometry.dispose();
    this.group.removeFromParent();
  }
}
