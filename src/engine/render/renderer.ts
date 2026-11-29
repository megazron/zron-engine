import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { GTAOPass } from 'three/examples/jsm/postprocessing/GTAOPass.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { HDRLoader } from 'three/examples/jsm/loaders/HDRLoader.js';
import { ColorGradeShader } from './grade';
import { makeSkyScene, type SkyOptions } from './sky';

export type ToneMap = 'aces' | 'agx' | 'neutral' | 'none';

export interface RenderSettings {
  toneMapping: ToneMap;
  exposure: number;
  /** 'sky' (procedural, no download), 'room' (studio), or a URL to an .hdr file. */
  environment: string;
  envIntensity: number;
  /** Draw the environment as the background, or a flat colour. */
  background: 'environment' | string;
  sky: Partial<SkyOptions>;
  shadows: boolean;
  shadowMapSize: number;
  bloom: { enabled: boolean; strength: number; radius: number; threshold: number };
  ao: { enabled: boolean; radius: number; intensity: number };
  grade: { contrast: number; saturation: number; temperature: number; tint: number; vignette: number; lift: number };
  fog: { enabled: boolean; color: string; near: number; far: number };
  /** Render scale against devicePixelRatio (1 = native). */
  pixelRatio: number;
  msaa: number;
}

export const defaultRenderSettings = (): RenderSettings => ({
  toneMapping: 'agx',
  exposure: 1,
  environment: 'sky',
  envIntensity: 1,
  background: 'environment',
  sky: {},
  shadows: true,
  shadowMapSize: 2048,
  bloom: { enabled: true, strength: 0.35, radius: 0.5, threshold: 0.9 },
  ao: { enabled: false, radius: 0.5, intensity: 1 },
  grade: { contrast: 1.04, saturation: 1.05, temperature: 0, tint: 0, vignette: 0.2, lift: 0 },
  fog: { enabled: false, color: '#9fb4c8', near: 30, far: 160 },
  pixelRatio: 1,
  msaa: 4,
});

const TONE: Record<ToneMap, THREE.ToneMapping> = {
  aces: THREE.ACESFilmicToneMapping,
  agx: THREE.AgXToneMapping,
  neutral: THREE.NeutralToneMapping,
  none: THREE.NoToneMapping,
};

export type Backend = 'webgl2' | 'webgpu';

/**
 * The render service: one three.js renderer, the scene graph the ECS mirrors into, image-based lighting,
 * shadows, and a post chain (AO, bloom, tonemapping, colour grade). The WebGL2 backend is the default and
 * has the full post chain. See `createWebGPURenderer` for the experimental WebGPU path.
 */
export class Renderer {
  readonly three: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  camera: THREE.PerspectiveCamera | THREE.OrthographicCamera;
  readonly settings: RenderSettings;
  readonly backend: Backend = 'webgl2';
  private composer: EffectComposer;
  private renderPass: RenderPass;
  private bloom: UnrealBloomPass;
  private ao: GTAOPass;
  private grade: ShaderPass;
  private output: OutputPass;
  private pmrem: THREE.PMREMGenerator;
  private envTarget: THREE.WebGLRenderTarget | null = null;
  private envKey = '';
  /** Called after the scene is drawn each frame (debug lines, gizmos). */
  overlay: ((r: Renderer) => void) | null = null;
  width = 1;
  height = 1;

  constructor(readonly canvas: HTMLCanvasElement, settings: Partial<RenderSettings> = {}) {
    this.settings = { ...defaultRenderSettings(), ...settings };
    this.three = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance', stencil: false });
    this.three.outputColorSpace = THREE.SRGBColorSpace;
    // the post chain renders several passes per frame; count the whole frame, not just the last pass
    this.three.info.autoReset = false;
    this.three.shadowMap.type = THREE.PCFSoftShadowMap;
    this.camera = new THREE.PerspectiveCamera(55, 1, 0.1, 500);
    this.camera.position.set(6, 5, 8);
    this.camera.lookAt(0, 0, 0);
    this.pmrem = new THREE.PMREMGenerator(this.three);

    const rt = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: this.settings.msaa });
    this.composer = new EffectComposer(this.three, rt);
    this.renderPass = new RenderPass(this.scene, this.camera);
    this.ao = new GTAOPass(this.scene, this.camera, 1, 1);
    this.bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.4, 0.5, 0.9);
    this.output = new OutputPass();
    this.grade = new ShaderPass(ColorGradeShader);
    this.composer.addPass(this.renderPass);
    this.composer.addPass(this.ao);
    this.composer.addPass(this.bloom);
    this.composer.addPass(this.output);
    this.composer.addPass(this.grade);
    this.apply();
  }

  /** Re-reads `settings`. Call after changing them. Environment changes load asynchronously. */
  apply() {
    const s = this.settings;
    this.three.toneMapping = TONE[s.toneMapping];
    this.three.toneMappingExposure = s.exposure;
    this.three.shadowMap.enabled = s.shadows;
    this.bloom.enabled = s.bloom.enabled;
    this.bloom.strength = s.bloom.strength;
    this.bloom.radius = s.bloom.radius;
    this.bloom.threshold = s.bloom.threshold;
    this.ao.enabled = s.ao.enabled;
    this.ao.blendIntensity = s.ao.intensity;
    this.ao.updateGtaoMaterial({ radius: s.ao.radius });
    const u = this.grade.uniforms;
    u.contrast.value = s.grade.contrast;
    u.saturation.value = s.grade.saturation;
    u.temperature.value = s.grade.temperature;
    u.tint.value = s.grade.tint;
    u.vignette.value = s.grade.vignette;
    u.lift.value = s.grade.lift;
    this.scene.environmentIntensity = s.envIntensity;
    if (s.fog.enabled) this.scene.fog = new THREE.Fog(s.fog.color, s.fog.near, s.fog.far);
    else this.scene.fog = null;
    this.three.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2) * s.pixelRatio);
    this.resize(this.width, this.height);
    void this.updateEnvironment();
  }

  private async updateEnvironment() {
    const s = this.settings;
    const key = s.environment + JSON.stringify(s.sky);
    if (key === this.envKey) {
      this.applyBackground();
      return;
    }
    this.envKey = key;
    let target: THREE.WebGLRenderTarget;
    if (s.environment === 'room') {
      target = this.pmrem.fromScene(new RoomEnvironment(), 0.04);
    } else if (s.environment === 'sky' || !s.environment) {
      target = this.pmrem.fromScene(makeSkyScene(s.sky), 0);
    } else {
      const tex = await new HDRLoader().loadAsync(s.environment);
      tex.mapping = THREE.EquirectangularReflectionMapping;
      target = this.pmrem.fromEquirectangular(tex);
      tex.dispose();
    }
    if (key !== this.envKey) {
      target.dispose();
      return;
    }
    this.envTarget?.dispose();
    this.envTarget = target;
    this.scene.environment = target.texture;
    this.applyBackground();
  }

  private applyBackground() {
    const bg = this.settings.background;
    if (bg === 'environment') {
      this.scene.background = this.envTarget?.texture ?? null;
      this.scene.backgroundBlurriness = 0;
    } else this.scene.background = new THREE.Color(bg);
  }

  resize(w: number, h: number) {
    this.width = Math.max(1, Math.floor(w));
    this.height = Math.max(1, Math.floor(h));
    this.three.setSize(this.width, this.height, false);
    this.composer.setPixelRatio(this.three.getPixelRatio());
    this.composer.setSize(this.width, this.height);
    if ((this.camera as THREE.PerspectiveCamera).isPerspectiveCamera) (this.camera as THREE.PerspectiveCamera).aspect = this.width / this.height;
    this.camera.updateProjectionMatrix();
  }

  /** Draws through `cam` from now on. Orthographic cameras (2D) keep their own frustum; AO is skipped for them. */
  setCamera(cam: THREE.PerspectiveCamera | THREE.OrthographicCamera) {
    this.camera = cam;
    this.renderPass.camera = cam;
    this.ao.camera = cam as any;
    if ((cam as THREE.PerspectiveCamera).isPerspectiveCamera) (cam as THREE.PerspectiveCamera).aspect = this.width / this.height;
    cam.updateProjectionMatrix();
  }

  /** True when no post effect needs the composer, so the cheaper direct path is used. */
  private get direct() {
    const s = this.settings;
    return !s.bloom.enabled && !s.ao.enabled && s.grade.vignette === 0 && s.grade.contrast === 1 && s.grade.saturation === 1 && s.grade.temperature === 0 && s.grade.tint === 0 && s.grade.lift === 0;
  }

  render() {
    this.three.info.reset();
    if (this.direct) this.three.render(this.scene, this.camera);
    else this.composer.render();
    this.overlay?.(this);
  }

  /** Runs every post pass once so their shaders compile now, not on the first visible frame. */
  warmPost() {
    const was = { ao: this.ao.enabled, bloom: this.bloom.enabled };
    this.ao.enabled = true;
    this.bloom.enabled = true;
    this.composer.render();
    this.ao.enabled = was.ao;
    this.bloom.enabled = was.bloom;
  }

  dispose() {
    this.composer.dispose();
    this.envTarget?.dispose();
    this.pmrem.dispose();
    this.three.dispose();
  }
}

/**
 * Experimental: makes a three.js WebGPURenderer for the same scene when `navigator.gpu` exists.
 * It draws with lights, shadows, environment and tonemapping, but the post chain above is WebGL-only today
 * (porting it to node-based post is on the roadmap). Returns null when WebGPU is not available.
 */
export async function createWebGPURenderer(canvas: HTMLCanvasElement): Promise<any | null> {
  if (typeof navigator === 'undefined' || !(navigator as any).gpu) return null;
  try {
    const mod: any = await import('three/webgpu');
    const r = new mod.WebGPURenderer({ canvas, antialias: true });
    await r.init();
    r.toneMapping = THREE.AgXToneMapping;
    r.shadowMap.enabled = true;
    return r;
  } catch {
    return null;
  }
}
