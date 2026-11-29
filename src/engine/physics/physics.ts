import RAPIER from '@dimforge/rapier3d-compat';
import * as THREE from 'three';
import type { Entity, System, World } from '../ecs/world';
import { Collider, MeshRenderer, RigidBody, Transform } from '../components';

const D2R = Math.PI / 180;
let ready: Promise<void> | null = null;

/** Loads the Rapier WASM module once (it is embedded in the JS bundle, no extra request). */
export function initPhysics(): Promise<void> {
  ready ??= RAPIER.init();
  return ready;
}

export interface Hit {
  entity: Entity;
  point: THREE.Vector3;
  normal: THREE.Vector3;
  distance: number;
}

export interface ContactEvent {
  a: Entity;
  b: Entity;
  started: boolean;
  sensor: boolean;
}

interface BodyRec {
  body: RAPIER.RigidBody;
  colliders: RAPIER.Collider[];
  key: string;
}

/**
 * Rapier physics for entities with RigidBody and Collider components. Runs in the fixed phase.
 * Dynamic bodies write their pose back to Transform; kinematic bodies follow Transform; fixed bodies
 * are static level geometry. A Collider without a RigidBody becomes a fixed collider.
 * Bodies are expected on root entities (no parent), which is how levels are usually built.
 */
export class Physics implements System {
  name = 'physics';
  phase = 'fixed' as const;
  order = 0;
  world!: RAPIER.World;
  readonly R = RAPIER;
  /** Height of walkable ground under (x, z) from a heightfield source such as a terrain, or null (set by the terrain system). */
  surfaceAt?: (x: number, z: number) => number | null;
  private recs = new Map<Entity, BodyRec>();
  private byHandle = new Map<number, Entity>();
  private queue!: RAPIER.EventQueue;
  private listeners = new Set<(e: ContactEvent) => void>();
  gravity = new THREE.Vector3(0, -9.81, 0);
  private off: (() => void)[] = [];

  constructor() {
    if (!ready) throw new Error('call await initPhysics() before creating Physics');
  }

  init(w: World) {
    this.world = new RAPIER.World(this.gravity);
    this.queue = new RAPIER.EventQueue(true);
    this.off.push(
      w.on('entity:destroyed', (e: Entity) => this.drop(e)),
      w.on('component:removed', ({ entity, type }: any) => {
        if (type === RigidBody || type === Collider) this.drop(entity);
      }),
      w.on('component:changed', ({ entity, type }: any) => {
        // editor or save load moved something: teleport the body
        if (type === Transform) this.teleport(w, entity);
      }),
    );
  }

  /** Subscribes to contact and trigger events. Returns an unsubscribe function. */
  onContact(fn: (e: ContactEvent) => void) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  body(e: Entity): RAPIER.RigidBody | undefined {
    return this.recs.get(e)?.body;
  }
  entityOfCollider(c: RAPIER.Collider): Entity | 0 {
    return this.byHandle.get(c.handle) ?? 0;
  }

  private drop(e: Entity) {
    const r = this.recs.get(e);
    if (!r) return;
    for (const c of r.colliders) this.byHandle.delete(c.handle);
    this.world.removeRigidBody(r.body);
    this.recs.delete(e);
  }

  private keyOf(w: World, e: Entity) {
    return JSON.stringify([w.get(e, RigidBody) ?? null, w.get(e, Collider), w.get(e, Transform)!.scale]);
  }

  private build(w: World, e: Entity) {
    const t = w.get(e, Transform)!;
    const rb = w.get(e, RigidBody);
    const col = w.get(e, Collider)!;
    const type = rb?.type ?? 'fixed';
    const desc =
      type === 'dynamic'
        ? RAPIER.RigidBodyDesc.dynamic()
        : type === 'kinematic'
          ? RAPIER.RigidBodyDesc.kinematicPositionBased()
          : RAPIER.RigidBodyDesc.fixed();
    const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(t.rotation[0] * D2R, t.rotation[1] * D2R, t.rotation[2] * D2R));
    desc.setTranslation(t.position[0], t.position[1], t.position[2]).setRotation(q);
    if (rb) {
      desc.setLinearDamping(rb.linearDamping).setAngularDamping(rb.angularDamping).setGravityScale(rb.gravityScale).setCcdEnabled(rb.ccd);
      if (rb.lockRotation) desc.lockRotations();
      // 2D: move in the XY plane, turn about Z only
      if (rb.plane2d) { desc.enabledTranslations(true, true, false); if (!rb.lockRotation) desc.enabledRotations(false, false, true); }
    }
    const body = this.world.createRigidBody(desc);
    const s = t.scale;
    let cd: RAPIER.ColliderDesc;
    let shape = col.shape;
    if (shape === 'auto') {
      const m = w.get(e, MeshRenderer);
      shape = m && ['sphere', 'capsule', 'cylinder'].includes(m.shape) ? (m.shape as any) : 'box';
      // auto sizes match the built-in shapes, which are 1 m before scale
      if (shape === 'box') cd = RAPIER.ColliderDesc.cuboid(0.5 * s[0], 0.5 * s[1], 0.5 * s[2]);
      else if (shape === 'sphere') cd = RAPIER.ColliderDesc.ball(0.5 * Math.max(s[0], s[1], s[2]));
      else if (shape === 'capsule') cd = RAPIER.ColliderDesc.capsule(0.5 * s[1], 0.5 * Math.max(s[0], s[2]));
      else cd = RAPIER.ColliderDesc.cylinder(0.5 * s[1], 0.5 * Math.max(s[0], s[2]));
    } else if (shape === 'box') cd = RAPIER.ColliderDesc.cuboid(col.size[0] / 2, col.size[1] / 2, col.size[2] / 2);
    else if (shape === 'sphere') cd = RAPIER.ColliderDesc.ball(col.radius);
    else if (shape === 'capsule') cd = RAPIER.ColliderDesc.capsule(col.height / 2, col.radius);
    else cd = RAPIER.ColliderDesc.cylinder(col.height / 2, col.radius);
    cd.setTranslation(col.offset[0], col.offset[1], col.offset[2])
      .setFriction(col.friction)
      .setRestitution(col.restitution)
      .setSensor(col.sensor)
      .setActiveEvents(RAPIER.ActiveEvents.COLLISION_EVENTS);
    if (rb && type === 'dynamic') cd.setMass(rb.mass);
    const c = this.world.createCollider(cd, body);
    this.byHandle.set(c.handle, e);
    this.recs.set(e, { body, colliders: [c], key: this.keyOf(w, e) });
  }

  private teleport(w: World, e: Entity) {
    const r = this.recs.get(e);
    const t = w.get(e, Transform);
    if (!r || !t) return;
    r.body.setTranslation({ x: t.position[0], y: t.position[1], z: t.position[2] }, true);
    const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(t.rotation[0] * D2R, t.rotation[1] * D2R, t.rotation[2] * D2R));
    r.body.setRotation(q, true);
    if (r.body.isDynamic()) {
      r.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
      r.body.setAngvel({ x: 0, y: 0, z: 0 }, true);
    }
  }

  run(w: World, dt: number) {
    // create bodies for new entities, rebuild ones whose settings changed
    for (const e of w.query([Transform, Collider])) {
      const r = this.recs.get(e);
      if (!r) this.build(w, e);
      else if (w.frame % 30 === e % 30 && r.key !== this.keyOf(w, e)) {
        this.drop(e);
        this.build(w, e);
      }
    }
    const eul = new THREE.Euler();
    const q = new THREE.Quaternion();
    // kinematic bodies follow their Transform
    for (const [e, r] of this.recs) {
      if (!r.body.isKinematic()) continue;
      const t = w.get(e, Transform);
      if (!t) continue;
      r.body.setNextKinematicTranslation({ x: t.position[0], y: t.position[1], z: t.position[2] });
      q.setFromEuler(eul.set(t.rotation[0] * D2R, t.rotation[1] * D2R, t.rotation[2] * D2R));
      r.body.setNextKinematicRotation(q);
    }
    this.world.gravity = this.gravity;
    this.world.timestep = dt;
    this.world.step(this.queue);
    this.queue.drainCollisionEvents((h1, h2, started) => {
      const a = this.byHandle.get(h1), b = this.byHandle.get(h2);
      if (!a || !b) return;
      const c1 = this.world.getCollider(h1), c2 = this.world.getCollider(h2);
      const ev = { a, b, started, sensor: c1.isSensor() || c2.isSensor() };
      for (const fn of this.listeners) fn(ev);
      w.emit('physics:contact', ev);
    });
    // dynamic bodies write back
    for (const [e, r] of this.recs) {
      if (!r.body.isDynamic() || r.body.isSleeping()) continue;
      const t = w.get(e, Transform);
      if (!t) continue;
      const p = r.body.translation();
      const rq = r.body.rotation();
      t.position[0] = p.x; t.position[1] = p.y; t.position[2] = p.z;
      eul.setFromQuaternion(q.set(rq.x, rq.y, rq.z, rq.w));
      t.rotation[0] = eul.x / D2R; t.rotation[1] = eul.y / D2R; t.rotation[2] = eul.z / D2R;
    }
  }

  /** Casts a ray and returns the first solid hit, skipping trigger colliders and anything belonging to `exclude`. */
  raycast(origin: THREE.Vector3, dir: THREE.Vector3, maxDist = 100, exclude?: Entity): Hit | null {
    const ray = new RAPIER.Ray(origin, dir.clone().normalize());
    const pred = (c: RAPIER.Collider) => !c.isSensor() && (!exclude || this.byHandle.get(c.handle) !== exclude);
    const hit = this.world.castRayAndGetNormal(ray, maxDist, true, undefined, undefined, undefined, undefined, pred);
    if (!hit) return null;
    const pt = ray.pointAt(hit.timeOfImpact);
    return {
      entity: this.byHandle.get(hit.collider.handle) ?? 0,
      point: new THREE.Vector3(pt.x, pt.y, pt.z),
      normal: new THREE.Vector3(hit.normal.x, hit.normal.y, hit.normal.z),
      distance: hit.timeOfImpact,
    };
  }

  /** @internal lets helper bodies (characters) map their colliders to an entity. */
  registerCollider(c: RAPIER.Collider, e: Entity) {
    this.byHandle.set(c.handle, e);
  }

  applyImpulse(e: Entity, v: THREE.Vector3Like) {
    this.body(e)?.applyImpulse(v, true);
  }
  setVelocity(e: Entity, v: THREE.Vector3Like) {
    this.body(e)?.setLinvel(v, true);
  }
  velocity(e: Entity): THREE.Vector3 {
    const v = this.body(e)?.linvel();
    return v ? new THREE.Vector3(v.x, v.y, v.z) : new THREE.Vector3();
  }

  dispose() {
    for (const f of this.off) f();
    this.world.free();
    this.recs.clear();
  }
}

/**
 * A capsule character driven by Rapier's kinematic character controller: walks, climbs small steps,
 * slides along walls, snaps to the ground and rides moving platforms.
 */
export class CharacterBody {
  readonly controller: RAPIER.KinematicCharacterController;
  readonly body: RAPIER.RigidBody;
  readonly collider: RAPIER.Collider;
  velocity = new THREE.Vector3();
  grounded = false;
  /** Seconds since the character last touched ground (for coyote time). */
  airTime = 0;

  constructor(
    readonly physics: Physics,
    readonly entity: Entity,
    start: THREE.Vector3,
    readonly radius = 0.35,
    readonly halfHeight = 0.55,
  ) {
    const R = physics.R;
    this.body = physics.world.createRigidBody(R.RigidBodyDesc.kinematicPositionBased().setTranslation(start.x, start.y, start.z));
    this.collider = physics.world.createCollider(R.ColliderDesc.capsule(halfHeight, radius).setFriction(0), this.body);
    physics.registerCollider(this.collider, entity);
    this.controller = physics.world.createCharacterController(0.02);
    this.controller.enableAutostep(0.35, 0.2, true);
    this.controller.enableSnapToGround(0.3);
    this.controller.setMaxSlopeClimbAngle((50 * Math.PI) / 180);
    this.controller.setApplyImpulsesToDynamicBodies(true);
    this.controller.setCharacterMass(70);
  }

  get position(): THREE.Vector3 {
    const t = this.body.translation();
    return new THREE.Vector3(t.x, t.y, t.z);
  }

  /** Moves by velocity*dt (gravity is added here), resolving collisions. `carry` is extra movement this step (a platform underneath). */
  move(dt: number, gravity = -22, carry?: THREE.Vector3Like) {
    this.velocity.y += gravity * dt;
    const want = { x: this.velocity.x * dt, y: this.velocity.y * dt, z: this.velocity.z * dt };
    this.controller.computeColliderMovement(this.collider, want);
    const m = this.controller.computedMovement();
    const p = this.body.translation();
    const c = carry ?? { x: 0, y: 0, z: 0 };
    const next = { x: p.x + m.x + c.x, y: p.y + m.y + c.y, z: p.z + m.z + c.z };
    this.grounded = this.controller.computedGrounded();
    // a collider rebuilt under the character (a terrain after an edit) is not in the scene queries until the next
    // step, so the character can sink a little into it and then stick; lift it back onto the surface
    const ground = this.physics.surfaceAt?.(next.x, next.z);
    if (ground != null) {
      const feet = next.y - this.halfHeight - this.radius;
      if (feet < ground - 0.05 && feet > ground - 1.2) { next.y = ground + this.halfHeight + this.radius + 0.01; this.grounded = true; }
    }
    this.body.setNextKinematicTranslation(next);
    if (this.grounded) {
      this.airTime = 0;
      if (this.velocity.y < 0) this.velocity.y = 0;
    } else this.airTime += dt;
    // bumped a ceiling
    if (this.velocity.y > 0 && m.y < want.y * 0.5) this.velocity.y = 0;
  }

  teleport(p: THREE.Vector3) {
    this.body.setTranslation(p, true);
    this.body.setNextKinematicTranslation(p);
    this.velocity.set(0, 0, 0);
  }

  dispose() {
    this.physics.world.removeCharacterController(this.controller);
    this.physics.world.removeRigidBody(this.body);
  }
}
