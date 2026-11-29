import * as THREE from 'three';
import { defineComponent } from '../ecs/component';
import type { Entity, System, World } from '../ecs/world';
import { Transform } from '../components';
import type { RenderSync } from '../render/sync';
import { createLook, type LookInstance } from './looks';
import { LOOKS } from './spec';

/** Extra looks the level builder uses for scenery (not offered to generators). */
export const SCENERY_LOOKS = ['hill', 'mountain', 'grass-tuft'] as const;
const NO_SHADOW = new Set(['hill', 'mountain', 'grass-tuft', 'berry', 'gem', 'coin', 'star', 'orb', 'key', 'crystal', 'flower', 'battery', 'apple', 'egg', 'shell', 'cell', 'heart', 'bolt', 'hourglass', 'lava', 'acid', 'mushroom']);

/**
 * A built-in procedural look (creature, vehicle, pickup, prop, goal, hazard). It shows in edit mode and in
 * play mode; creatures and vehicles animate from how fast the entity moves. `bob`, `spin` and `pulse` move
 * only the visual, so they never fight the entity's own scripts or physics.
 */
export const Look = defineComponent(
  'Look',
  {
    kind: { kind: 'enum', default: 'crate', options: [...LOOKS, ...SCENERY_LOOKS] },
    color: { kind: 'string', default: '', label: 'colour (hex, empty = own)' },
    glow: { kind: 'boolean', default: true, label: 'glow (pickups)' },
    seed: { kind: 'int', default: 1 },
    bob: { kind: 'number', default: 0, min: 0, max: 5, step: 0.05, label: 'bob height' },
    spin: { kind: 'number', default: 0, step: 5, label: 'spin (deg/s)' },
    pulse: { kind: 'number', default: 0, min: 0, max: 10, step: 0.1, label: 'pulse speed' },
  },
  { category: 'Rendering' },
);

interface Rec {
  key: string;
  look: LookInstance;
  holder: THREE.Group;
  last: THREE.Vector3;
  speed: number;
  air: boolean;
  t: number;
  glowBase?: Map<THREE.MeshStandardMaterial, number>;
}

export class LookSystem implements System {
  name = 'looks';
  phase = 'late' as const;
  order = 105;
  private recs = new Map<Entity, Rec>();
  private off: (() => void)[] = [];
  constructor(private sync: RenderSync) {}

  init(world: World) {
    const drop = (e: Entity) => this.drop(e);
    this.off.push(world.on('entity:destroyed', drop), world.on('component:removed', ({ entity, type }: any) => type === Look && drop(entity)));
  }

  /** The look instance of an entity (for scripts that want to animate it themselves). */
  get(e: Entity) {
    return this.recs.get(e)?.look;
  }

  private drop(e: Entity) {
    const r = this.recs.get(e);
    if (!r) return;
    r.holder.removeFromParent();
    r.holder.traverse((o: any) => o.isMesh && o.geometry.dispose());
    this.recs.delete(e);
  }

  run(world: World, dt: number) {
    for (const e of world.query([Transform, Look])) {
      const L = world.get(e, Look)!;
      const node = this.sync.object(e);
      if (!node) continue;
      const key = `${L.kind}|${L.color}|${L.glow}|${L.seed}`;
      let r = this.recs.get(e);
      if (r && r.key !== key) { this.drop(e); r = undefined; }
      if (!r) {
        const look = createLook(L.kind, { color: /^#[0-9a-f]{6}$/i.test(L.color) ? L.color : undefined, glow: L.glow, seed: L.seed });
        const holder = new THREE.Group();
        holder.add(look.root);
        holder.userData.zronLook = true;
        // small or distant scenery does not need to cast shadows
        if (NO_SHADOW.has(L.kind)) holder.traverse((o: any) => { if (o.isMesh) o.castShadow = false; });
        node.add(holder);
        const t = world.get(e, Transform)!;
        r = { key, look, holder, last: new THREE.Vector3(...t.position), speed: 0, air: false, t: Math.random() * 10 };
        this.recs.set(e, r);
      }
      if (r.holder.parent !== node) node.add(r.holder);
      const t = world.get(e, Transform)!;
      const p = new THREE.Vector3(...t.position);
      if (dt > 0) {
        const d = p.clone().sub(r.last);
        const hs = Math.hypot(d.x, d.z) / dt;
        // ignore teleports (respawns, editor moves)
        r.speed += ((hs > 40 ? 0 : hs) - r.speed) * Math.min(1, dt * 10);
        r.air = Math.abs(d.y / dt) > 1.5;
        r.t += dt;
      }
      r.last.copy(p);
      r.look.animate(dt, r.speed, r.air);
      r.holder.position.y = L.bob ? Math.sin(r.t * Math.PI * 0.8) * L.bob : 0;
      if (L.spin) r.holder.rotation.y += (L.spin * Math.PI) / 180 * dt;
      if (L.pulse) {
        const k = 0.65 + 0.35 * Math.sin(r.t * L.pulse * Math.PI * 2);
        r.holder.scale.setScalar(0.94 + k * 0.08);
      } else if (r.holder.scale.x !== 1) r.holder.scale.setScalar(1);
    }
  }

  dispose() {
    for (const e of [...this.recs.keys()]) this.drop(e);
    for (const f of this.off) f();
  }
}
