import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js';
import { KTX2Loader } from 'three/examples/jsm/loaders/KTX2Loader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { proceduralTexture } from '../game/textures';

export type AssetKind = 'gltf' | 'texture' | 'audio' | 'json' | 'binary';

export interface AssetEntry {
  url: string;
  kind?: AssetKind;
  /** Higher loads first when streaming. */
  priority?: number;
}

export interface Progress {
  loaded: number;
  total: number;
  /** 0..1 */
  ratio: number;
  url: string;
}

export function kindOf(url: string): AssetKind {
  const u = url.split('?')[0].toLowerCase();
  if (u.startsWith('proc:')) return 'texture';
  if (u.endsWith('.glb') || u.endsWith('.gltf')) return 'gltf';
  if (/\.(png|jpe?g|webp|avif|ktx2|gif)$/.test(u)) return 'texture';
  if (/\.(mp3|ogg|wav|m4a|opus|webm)$/.test(u)) return 'audio';
  if (u.endsWith('.json')) return 'json';
  return 'binary';
}

/**
 * Loads and caches assets. glTF/GLB with Draco, meshopt and KTX2 (Basis) textures, plain textures,
 * audio buffers and JSON. Every URL is fetched once; later requests share the same promise.
 *
 * Decoders are served from `libPath` (the CLI and the site build copy them to `zron-libs/`).
 */
export class AssetManager {
  private cache = new Map<string, Promise<unknown>>();
  private done = new Map<string, unknown>();
  private gltf: GLTFLoader;
  private ktx2: KTX2Loader | null = null;
  private tex = new THREE.TextureLoader();
  /** Rewrites asset URLs, e.g. to blob URLs for files dropped into the editor. */
  resolve: (url: string) => string = (u) => u;
  /** Bytes are needed for audio decoding; set by the audio service. */
  audioContext: BaseAudioContext | null = null;

  constructor(
    readonly libPath = 'zron-libs/',
    renderer?: THREE.WebGLRenderer,
  ) {
    this.gltf = new GLTFLoader();
    const draco = new DRACOLoader();
    draco.setDecoderPath(libPath + 'draco/');
    this.gltf.setDRACOLoader(draco);
    this.gltf.setMeshoptDecoder(MeshoptDecoder);
    if (renderer) this.attachRenderer(renderer);
  }

  /** KTX2 needs to know what the GPU supports, so it is set up once a renderer exists. */
  attachRenderer(renderer: THREE.WebGLRenderer) {
    this.ktx2 = new KTX2Loader().setTranscoderPath(this.libPath + 'basis/').detectSupport(renderer);
    this.gltf.setKTX2Loader(this.ktx2);
  }

  isLoaded(url: string) {
    return this.done.has(url);
  }
  peek<T>(url: string): T | undefined {
    return this.done.get(url) as T | undefined;
  }

  load<T = unknown>(url: string, kind: AssetKind = kindOf(url)): Promise<T> {
    let p = this.cache.get(url);
    if (!p) {
      p = this.fetchAsset(url, kind).then((v) => {
        this.done.set(url, v);
        return v;
      });
      p.catch(() => this.cache.delete(url));
      this.cache.set(url, p);
    }
    return p as Promise<T>;
  }

  private async fetchAsset(url: string, kind: AssetKind): Promise<unknown> {
    const real = this.resolve(url);
    switch (kind) {
      case 'gltf':
        return this.gltf.loadAsync(real);
      case 'texture': {
        // procedural textures (proc:grass...) are drawn, not downloaded
        if (url.startsWith('proc:')) return proceduralTexture(url);
        if (url.toLowerCase().endsWith('.ktx2')) {
          if (!this.ktx2) throw new Error('KTX2 needs a renderer: call attachRenderer first');
          return this.ktx2.loadAsync(real);
        }
        const t = await this.tex.loadAsync(real);
        t.colorSpace = THREE.SRGBColorSpace;
        t.anisotropy = 8;
        return t;
      }
      case 'audio': {
        const buf = await (await fetch(real)).arrayBuffer();
        const ctx = this.audioContext ?? new OfflineAudioContext(1, 1, 44100);
        return ctx.decodeAudioData(buf);
      }
      case 'json':
        return (await fetch(real)).json();
      default:
        return (await fetch(real)).arrayBuffer();
    }
  }

  /** Loads a list up front with progress. Failed entries are reported, not thrown, so one bad file cannot block a game. */
  async preload(list: (string | AssetEntry)[], onProgress?: (p: Progress) => void) {
    const entries = list.map((x) => (typeof x === 'string' ? { url: x } : x));
    let loaded = 0;
    const errors: { url: string; error: unknown }[] = [];
    await Promise.all(
      entries.map((e) =>
        this.load(e.url, e.kind)
          .catch((error) => errors.push({ url: e.url, error }))
          .finally(() => {
            loaded++;
            onProgress?.({ loaded, total: entries.length, ratio: loaded / entries.length, url: e.url });
          }),
      ),
    );
    return { errors };
  }

  /**
   * Streams assets in the background, highest priority first, a few at a time, so the game can start
   * before everything is down. `onReady` fires per asset as it lands.
   */
  stream(list: AssetEntry[], onReady?: (url: string, asset: unknown) => void, concurrency = 3) {
    const queue = [...list].sort((a, b) => (b.priority ?? 0) - (a.priority ?? 0));
    let active = 0;
    let resolveAll!: () => void;
    const all = new Promise<void>((r) => (resolveAll = r));
    const pump = () => {
      if (!queue.length && !active) return resolveAll();
      while (active < concurrency && queue.length) {
        const e = queue.shift()!;
        active++;
        this.load(e.url, e.kind)
          .then((a) => onReady?.(e.url, a))
          .catch((err) => console.warn('[zron] stream failed', e.url, err))
          .finally(() => {
            active--;
            pump();
          });
      }
    };
    pump();
    return {
      /** Moves a queued asset to the front (e.g. the player walked towards it). */
      bump(url: string) {
        const i = queue.findIndex((q) => q.url === url);
        if (i > 0) queue.unshift(...queue.splice(i, 1));
      },
      get pending() {
        return queue.length + active;
      },
      finished: all,
    };
  }

  /** A fresh copy of a loaded glTF scene that is safe to animate on its own (skeletons are cloned). */
  async instance(url: string): Promise<{ root: THREE.Object3D; animations: THREE.AnimationClip[] }> {
    const g = await this.load<GLTF>(url, 'gltf');
    const root = cloneSkinned(g.scene);
    return { root, animations: g.animations };
  }

  unload(url: string) {
    const a = this.done.get(url) as any;
    a?.dispose?.();
    this.cache.delete(url);
    this.done.delete(url);
  }
}
