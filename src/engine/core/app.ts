import * as THREE from 'three';
import { World } from '../ecs/world';
import { loadScene, serializeScene, type SceneData } from '../ecs/scene';
import { Renderer, type RenderSettings } from '../render/renderer';
import { RenderSync } from '../render/sync';
import { prewarm, type PrewarmReport } from '../render/prewarm';
import { AssetManager } from '../assets/assets';
import { Physics, initPhysics } from '../physics/physics';
import { AnimationSystem } from '../animation/animation';
import { AudioEngine, AudioSystem } from '../audio/audio';
import { Input, type ActionMap } from '../input/input';
import { ScriptSystem } from '../scripting/scripts';
import { PerfMonitor, PerfOverlay } from '../perf/perf';
import { LookSystem } from '../game/look-system';
import { SpriteSystem, TilemapSystem, Camera2DSystem } from '../twod/twod';
import { ParticleSystem } from '../vfx/system';
import { AnimGraphSystem } from '../animgraph/system';
import { NavSystem } from '../nav/system';
import { TerrainSystem } from '../terrain/terrain';
import { GraphMaterialSystem } from '../material/runtime';
import { LODSystem } from '../lod/lod-system';

export interface AppOptions {
  canvas: HTMLCanvasElement;
  render?: Partial<RenderSettings>;
  /** Physics on by default. Loading Rapier costs ~0.6 MB of gzipped JS. */
  physics?: boolean;
  audio?: boolean;
  /** Fixed-step rate in Hz for physics and fixedUpdate. */
  fixedHz?: number;
  /** Where Draco/Basis decoders are served from. */
  libPath?: string;
  input?: ActionMap;
  /** Show the perf overlay (F3 toggles it anyway). */
  perfOverlay?: boolean;
  /** Keep the canvas sized to its parent element. */
  autoResize?: boolean;
}

/** The default action map: WASD/arrows + left stick for movement, mouse/right stick for look, Space/A to jump. */
export const defaultActions: ActionMap = {
  buttons: {
    jump: ['Space', 'Pad:A', 'Touch:jump'],
    interact: ['KeyE', 'Pad:X', 'Touch:interact'],
    sprint: ['ShiftLeft', 'ShiftRight', 'Pad:LB'],
    pause: ['Escape', 'Pad:Start'],
    reset: ['KeyR', 'Pad:Select'],
  },
  axes: {
    moveX: { negative: ['KeyA', 'ArrowLeft'], positive: ['KeyD', 'ArrowRight'], pad: 'LX', touch: 'LX' },
    moveY: { negative: ['KeyS', 'ArrowDown'], positive: ['KeyW', 'ArrowUp'], pad: 'LY', padScale: -1, touch: 'LY', touchScale: -1 },
    lookX: { pad: 'RX', mouse: 'X', mouseScale: 0.12 },
    lookY: { pad: 'RY', mouse: 'Y', mouseScale: 0.12 },
  },
};

/**
 * One running game: world, renderer, physics, audio, input, scripts and the frame loop.
 *
 * ```ts
 * const app = await createApp({ canvas });
 * app.loadScene(sceneJson);
 * app.start();
 * ```
 */
export class App {
  readonly world = new World();
  readonly renderer: Renderer;
  readonly assets: AssetManager;
  readonly sync: RenderSync;
  readonly animation: AnimationSystem;
  readonly scripts: ScriptSystem;
  /** Built-in procedural looks (the Look component). */
  readonly looks: LookSystem;
  /** 2D: sprites, tilemaps and the 2D camera. */
  readonly sprites: SpriteSystem;
  readonly tilemaps: TilemapSystem;
  readonly camera2d: Camera2DSystem;
  /** Particle emitters (ParticleEmitter component). */
  readonly particles: ParticleSystem;
  /** Animation graphs (AnimGraph component). */
  readonly animGraphs: AnimGraphSystem;
  /** Navigation: navmesh, crowd agents, obstacles, behaviours (loads its WASM on first use). */
  readonly nav: NavSystem;
  /** Terrains (heights, splat layers, foliage, colliders). */
  readonly terrain: TerrainSystem;
  /** Graph materials from the material editor. */
  readonly materials: GraphMaterialSystem;
  /** LODs, batching, instance fields and culling. */
  readonly lod: LODSystem;
  readonly input: Input;
  readonly perf = new PerfMonitor();
  readonly overlay: PerfOverlay;
  physics: Physics | null = null;
  audio: AudioEngine | null = null;
  fixedDt: number;
  /** Simulation speed (0 pauses the world but keeps rendering). */
  timeScale = 1;
  running = false;
  /** Hooks run every frame after the world updates, before rendering. */
  readonly onFrame = new Set<(dt: number) => void>();
  private raf = 0;
  private last = 0;
  private acc = 0;
  private ro: ResizeObserver | null = null;
  prewarmReport: PrewarmReport | null = null;

  constructor(readonly opts: AppOptions) {
    this.fixedDt = 1 / (opts.fixedHz ?? 60);
    this.renderer = new Renderer(opts.canvas, opts.render);
    this.assets = new AssetManager(opts.libPath ?? 'zron-libs/', this.renderer.three);
    this.input = new Input(opts.canvas);
    this.input.bind(defaultActions);
    if (opts.input) this.input.bind(opts.input);
    const parent = opts.canvas.parentElement ?? document.body;
    this.overlay = new PerfOverlay(this.perf, parent);
    if (opts.perfOverlay) this.overlay.toggle(true);
    this.sync = new RenderSync(this.renderer, this.assets);
    this.animation = new AnimationSystem(this.sync);
    this.scripts = new ScriptSystem();
    const w = this.world;
    w.services.set('app', this);
    w.services.set('renderer', this.renderer);
    w.services.set('assets', this.assets);
    w.services.set('input', this.input);
    w.services.set('perf', this.perf);
    w.services.set('sync', this.sync);
    w.services.set('animation', this.animation);
    if (opts.audio !== false) {
      try {
        this.audio = new AudioEngine();
        w.services.set('audio', this.audio);
        w.addSystem(new AudioSystem(this.audio, this.assets, this.sync, () => this.renderer.camera));
      } catch (e) {
        console.warn('[zron] audio unavailable', e);
      }
    }
    if (opts.physics !== false) {
      this.physics = new Physics();
      w.services.set('physics', this.physics);
      w.addSystem(this.physics);
    }
    w.addSystem(this.scripts);
    w.addSystem(this.sync);
    w.addSystem(this.animation);
    this.looks = new LookSystem(this.sync);
    w.services.set('looks', this.looks);
    w.addSystem(this.looks);
    this.sprites = new SpriteSystem(this.sync, this.assets);
    this.tilemaps = new TilemapSystem(this.sync, this.assets, () => this.physics ?? undefined);
    this.camera2d = new Camera2DSystem(this.renderer, this.sync);
    w.services.set('sprites', this.sprites);
    w.services.set('camera2d', this.camera2d);
    w.addSystem(this.tilemaps);
    w.addSystem(this.sprites);
    w.addSystem(this.camera2d);
    this.particles = new ParticleSystem(this.sync, this.renderer);
    w.services.set('particles', this.particles);
    w.addSystem(this.particles);
    this.animGraphs = new AnimGraphSystem(this.sync);
    w.services.set('animgraph', this.animGraphs);
    w.addSystem(this.animGraphs);
    this.nav = new NavSystem();
    this.nav.scene = this.renderer.scene;
    w.services.set('nav', this.nav);
    w.addSystem(this.nav);
    this.lod = new LODSystem(this.renderer, this.sync, this.perf);
    this.terrain = new TerrainSystem(this.renderer, this.sync, this.lod);
    this.materials = new GraphMaterialSystem(this.renderer, this.sync);
    w.services.set('lod', this.lod);
    w.services.set('terrain', this.terrain);
    w.services.set('materials', this.materials);
    w.addSystem(this.terrain);
    w.addSystem(this.materials);
    w.addSystem(this.lod);
    if (opts.autoResize !== false) {
      const fit = () => {
        const r = (opts.canvas.parentElement ?? opts.canvas).getBoundingClientRect();
        this.renderer.resize(r.width, r.height);
      };
      fit();
      this.ro = new ResizeObserver(fit);
      this.ro.observe(opts.canvas.parentElement ?? opts.canvas);
    }
  }

  loadScene(scene: SceneData) {
    if (scene.settings?.render) {
      Object.assign(this.renderer.settings, scene.settings.render);
      this.renderer.apply();
    }
    return loadScene(this.world, scene);
  }

  saveScene(name = 'Scene'): SceneData {
    return serializeScene(this.world, name, { render: this.renderer.settings });
  }

  /** Builds three objects for the current entities, then compiles every shader behind the loading screen. */
  async prewarm(extra: THREE.Material[] = []) {
    this.world.runPhase('late', 0);
    // bake the navmesh behind the loading screen when the scene uses navigation
    await this.nav.prepare(this.world).catch((e) => console.warn('[zron] nav bake failed', e));
    await this.sync.whenLoaded();
    this.prewarmReport = await prewarm(this.renderer, extra);
    return this.prewarmReport;
  }

  start() {
    if (this.running) return;
    this.running = true;
    this.last = performance.now();
    const loop = (now: number) => {
      if (!this.running) return;
      this.raf = requestAnimationFrame(loop);
      this.frame(now);
    };
    this.raf = requestAnimationFrame(loop);
  }

  /** Restarts frame timing (after the loop was driven by someone else, e.g. the editor). */
  resetClock() {
    this.last = performance.now();
    this.acc = 0;
  }

  stop() {
    this.running = false;
    cancelAnimationFrame(this.raf);
  }

  /** One frame: input, fixed steps, update, late, render. Public so tests and tools can drive frames by hand. */
  frame(now = performance.now()) {
    const gapMs = now - this.last;
    // clamp long gaps (tab in background) so physics does not try to catch up for seconds
    const raw = Math.min(0.1, Math.max(0, (now - this.last) / 1000));
    this.last = now;
    const dt = raw * this.timeScale;
    this.input.update();
    const w = this.world;
    this.acc += dt;
    let steps = 0;
    while (this.acc >= this.fixedDt && steps < 5) {
      w.runPhase('fixed', this.fixedDt);
      this.acc -= this.fixedDt;
      steps++;
    }
    if (steps === 5) this.acc = 0;
    w.runPhase('start', dt);
    w.runPhase('update', dt);
    for (const f of this.onFrame) f(dt);
    w.runPhase('late', dt);
    w.runPhase('render', dt);
    this.renderer.render();
    w.time += dt;
    w.frame++;
    this.input.endFrame();
    // frame time is the gap between frames as the player feels it (unclamped, so real hitches show their size)
    this.perf.record(gapMs, this.renderer.three.info as any);
    this.overlay.update();
  }

  /** Fraction of a fixed step left over, for smoothing rendered positions between physics steps. */
  get alpha() {
    return this.acc / this.fixedDt;
  }

  dispose() {
    this.stop();
    this.ro?.disconnect();
    this.world.dispose();
    this.input.dispose();
    this.audio?.dispose();
    this.renderer.dispose();
    this.overlay.el.remove();
  }
}

/** Creates an App, loading the physics WASM first if physics is on. */
export async function createApp(opts: AppOptions): Promise<App> {
  if (opts.physics !== false) await initPhysics();
  return new App(opts);
}
