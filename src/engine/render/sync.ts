import * as THREE from 'three';
import type { Entity, System, World } from '../ecs/world';
import { Camera, Light, MeshRenderer, Transform } from '../components';
import type { Renderer } from './renderer';
import type { AssetManager } from '../assets/assets';

const D2R = Math.PI / 180;
const geoCache = new Map<string, THREE.BufferGeometry>();

/** Shared geometry for the built-in shapes. Sizes are 1 m so Transform.scale gives the real size. */
export function shapeGeometry(shape: string): THREE.BufferGeometry {
  let g = geoCache.get(shape);
  if (g) return g;
  switch (shape) {
    case 'sphere': g = new THREE.SphereGeometry(0.5, 40, 24); break;
    case 'capsule': g = new THREE.CapsuleGeometry(0.5, 1, 8, 24); break;
    case 'cylinder': g = new THREE.CylinderGeometry(0.5, 0.5, 1, 36); break;
    case 'cone': g = new THREE.ConeGeometry(0.5, 1, 36); break;
    case 'plane': g = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2); break;
    case 'torus': g = new THREE.TorusGeometry(0.4, 0.12, 20, 48); break;
    default: g = new THREE.BoxGeometry(1, 1, 1);
  }
  geoCache.set(shape, g);
  return g;
}

interface Node {
  obj: THREE.Object3D;
  visual?: THREE.Object3D;
  visualKey?: string;
  light?: THREE.Light;
  lightKey?: string;
  camera?: THREE.PerspectiveCamera;
  model?: { root: THREE.Object3D; animations: THREE.AnimationClip[] };
  loading?: string;
}

/**
 * Mirrors entities into the three.js scene graph: one Object3D per entity with a Transform, parented
 * like the entity hierarchy, plus the visual (mesh or model), light and camera objects.
 * It compares a small key of each MeshRenderer and Light every frame, so code can change their fields
 * directly and the change shows up without any extra call.
 */
export class RenderSync implements System {
  name = 'render-sync';
  phase = 'late' as const;
  order = 100;
  readonly nodes = new Map<Entity, Node>();
  /** When false the main scene camera is not taken over (the editor keeps its own). */
  useSceneCamera = true;
  private removeListeners: (() => void)[] = [];
  private loads = new Set<Promise<unknown>>();
  /** Resolves when every model requested so far has loaded (or failed). */
  async whenLoaded() {
    while (this.loads.size) await Promise.allSettled([...this.loads]);
  }
  /** Fired when a model has loaded for an entity (the animation system listens). */
  onModel: ((e: Entity, model: { root: THREE.Object3D; animations: THREE.AnimationClip[] }) => void) | null = null;

  constructor(
    private renderer: Renderer,
    private assets: AssetManager,
  ) {}

  init(world: World) {
    this.removeListeners.push(
      world.on('entity:destroyed', (e: Entity) => this.drop(e)),
      world.on('component:removed', ({ entity, type }: any) => {
        const n = this.nodes.get(entity);
        if (!n) return;
        if (type === Transform) this.drop(entity);
        if (type === MeshRenderer) this.clearVisual(n);
        if (type === Light && n.light) { n.obj.remove(n.light); n.light.dispose(); n.light = undefined; n.lightKey = undefined; }
        if (type === Camera && n.camera) { n.obj.remove(n.camera); n.camera = undefined; }
      }),
      world.on('entity:enabled', () => this.syncVisibility(world)),
    );
  }

  /** The Object3D for an entity (created on demand if it has a Transform). */
  object(e: Entity): THREE.Object3D | undefined {
    return this.nodes.get(e)?.obj;
  }
  model(e: Entity) {
    return this.nodes.get(e)?.model;
  }
  /** Reverse lookup used by picking in the editor. */
  entityOf(o: THREE.Object3D | null): Entity | 0 {
    while (o) {
      if (o.userData.zronEntity) return o.userData.zronEntity;
      o = o.parent;
    }
    return 0;
  }

  private drop(e: Entity) {
    const n = this.nodes.get(e);
    if (!n) return;
    this.clearVisual(n);
    n.light?.dispose();
    n.obj.removeFromParent();
    // children nodes are re-parented when they sync next
    for (const c of [...n.obj.children]) if (c.userData.zronEntity) this.renderer.scene.add(c);
    this.nodes.delete(e);
  }

  private clearVisual(n: Node) {
    if (n.visual) {
      n.obj.remove(n.visual);
      n.visual.traverse((o: any) => {
        if (o.isMesh && o.userData.zronOwnMaterial) o.material.dispose();
      });
    }
    n.visual = undefined;
    n.visualKey = undefined;
    n.model = undefined;
  }

  private syncVisibility(world: World) {
    for (const [e, n] of this.nodes) n.obj.visible = world.isEnabled(e);
  }

  run(world: World) {
    const scene = this.renderer.scene;
    for (const e of world.query([Transform])) {
      let n = this.nodes.get(e);
      if (!n) {
        const obj = new THREE.Object3D();
        obj.name = world.name(e);
        obj.userData.zronEntity = e;
        n = { obj };
        this.nodes.set(e, n);
        n.obj.visible = world.isEnabled(e);
      }
      const t = world.get(e, Transform)!;
      n.obj.position.fromArray(t.position);
      n.obj.rotation.set(t.rotation[0] * D2R, t.rotation[1] * D2R, t.rotation[2] * D2R);
      n.obj.scale.fromArray(t.scale);
      const p = world.parent(e);
      const want = (p && this.nodes.get(p)?.obj) || scene;
      if (n.obj.parent !== want) want.add(n.obj);
      n.obj.name = world.name(e);
    }
    for (const e of world.query([Transform, MeshRenderer])) this.syncMesh(world, e, this.nodes.get(e)!);
    for (const e of world.query([Transform, Light])) this.syncLight(world, e, this.nodes.get(e)!);
    let main: THREE.PerspectiveCamera | undefined;
    for (const e of world.query([Transform, Camera])) {
      const n = this.nodes.get(e)!;
      const c = world.get(e, Camera)!;
      if (!n.camera) {
        n.camera = new THREE.PerspectiveCamera();
        n.obj.add(n.camera);
      }
      if (n.camera.fov !== c.fov || n.camera.near !== c.near || n.camera.far !== c.far) {
        n.camera.fov = c.fov; n.camera.near = c.near; n.camera.far = c.far;
        n.camera.updateProjectionMatrix();
      }
      if (c.main && !main) main = n.camera;
    }
    if (this.useSceneCamera && main && this.renderer.camera !== main) this.renderer.setCamera(main);
  }

  private syncMesh(world: World, e: Entity, n: Node) {
    const m = world.get(e, MeshRenderer)!;
    const key = m.shape === 'model' ? 'model:' + m.model : 'shape:' + m.shape;
    if (key !== n.visualKey) {
      this.clearVisual(n);
      n.visualKey = key;
      if (m.shape === 'model') {
        if (m.model) {
          n.loading = m.model;
          const url = m.model;
          const job = this.assets
            .instance(url)
            .then((model) => {
              if (n.loading !== url || n.visualKey !== key) return;
              n.visual = model.root;
              n.model = model;
              model.root.traverse((o: any) => {
                if (o.isMesh) { o.castShadow = m.castShadow; o.receiveShadow = m.receiveShadow; }
              });
              n.obj.add(model.root);
              this.onModel?.(e, model);
            })
            .catch((err) => console.warn('[zron] model failed', url, err))
            .finally(() => this.loads.delete(job));
          this.loads.add(job);
        }
      } else {
        const mat = new THREE.MeshStandardMaterial();
        const mesh = new THREE.Mesh(shapeGeometry(m.shape), mat);
        mesh.userData.zronOwnMaterial = true;
        n.visual = mesh;
        n.obj.add(mesh);
      }
      (n as any).matKey = '';
    }
    const v = n.visual as THREE.Mesh | undefined;
    if (!v || !(v as any).isMesh) return;
    const matKey = `${m.color}|${m.metalness}|${m.roughness}|${m.emissive}|${m.emissiveIntensity}|${m.map}|${m.uvScale}|${m.castShadow}|${m.receiveShadow}`;
    if ((n as any).matKey === matKey) return;
    (n as any).matKey = matKey;
    const mat = v.material as THREE.MeshStandardMaterial;
    mat.color.set(m.color);
    mat.metalness = m.metalness;
    mat.roughness = m.roughness;
    mat.emissive.set(m.emissive);
    mat.emissiveIntensity = m.emissiveIntensity;
    v.castShadow = m.castShadow;
    v.receiveShadow = m.receiveShadow;
    if (m.map) {
      this.assets.load<THREE.Texture>(m.map, 'texture').then((t) => {
        const tex = t.clone();
        tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
        tex.repeat.set(m.uvScale[0], m.uvScale[1]);
        tex.needsUpdate = true;
        mat.map = tex;
        mat.needsUpdate = true;
      });
    } else if (mat.map) {
      mat.map = null;
      mat.needsUpdate = true;
    }
  }

  private syncLight(world: World, e: Entity, n: Node) {
    const l = world.get(e, Light)!;
    if (n.lightKey?.split('|')[0] !== l.type) {
      if (n.light) { n.obj.remove(n.light); n.light.dispose(); }
      let light: THREE.Light;
      switch (l.type) {
        case 'directional': {
          const d = new THREE.DirectionalLight();
          // shines along the entity's local -Z axis (its target sits 1 m ahead); the shadow box is centred on the entity
          d.target.position.set(0, 0, -1);
          d.add(d.target);
          light = d;
          break;
        }
        case 'spot': {
          const s = new THREE.SpotLight();
          s.target.position.set(0, 0, -1);
          s.add(s.target);
          light = s;
          break;
        }
        case 'hemisphere': light = new THREE.HemisphereLight(); break;
        case 'ambient': light = new THREE.AmbientLight(); break;
        default: light = new THREE.PointLight();
      }
      n.light = light;
      n.obj.add(light);
      n.lightKey = l.type;
    }
    const key = `${l.type}|${l.color}|${l.groundColor}|${l.intensity}|${l.range}|${l.angle}|${l.castShadow}|${l.shadowSize}|${this.renderer.settings.shadowMapSize}`;
    if (n.lightKey === key) return;
    n.lightKey = key;
    const L: any = n.light!;
    L.color.set(l.color);
    L.intensity = l.intensity;
    if (L.isHemisphereLight) L.groundColor.set(l.groundColor);
    if (L.isPointLight || L.isSpotLight) { L.distance = l.range; L.decay = 2; }
    if (L.isSpotLight) { L.angle = l.angle * D2R; L.penumbra = 0.4; }
    if (L.shadow) {
      L.castShadow = l.castShadow;
      const size = L.isDirectionalLight ? this.renderer.settings.shadowMapSize : 1024;
      L.shadow.mapSize.set(size, size);
      L.shadow.bias = -0.0004;
      L.shadow.normalBias = 0.02;
      if (L.isDirectionalLight) {
        const c = L.shadow.camera as THREE.OrthographicCamera;
        const h = l.shadowSize / 2;
        c.left = -h; c.right = h; c.top = h; c.bottom = -h; c.near = 0.5; c.far = l.shadowSize * 4;
        c.updateProjectionMatrix();
      }
      L.shadow.map?.dispose();
      L.shadow.map = null;
    }
  }

  dispose() {
    for (const f of this.removeListeners) f();
    for (const e of [...this.nodes.keys()]) this.drop(e);
  }
}
