# Physics

Physics is [Rapier](https://rapier.rs) compiled to WebAssembly. It runs in the fixed phase (60 Hz by default) with a fixed timestep, so it behaves the same on a 60 Hz laptop and a 144 Hz monitor.

## Bodies and colliders

```ts
w.add(e, Z.RigidBody, { type: 'dynamic', mass: 2, linearDamping: 0.1 });
w.add(e, Z.Collider, { shape: 'auto', friction: 0.7, restitution: 0.2 });
```

- `dynamic` bodies are simulated and write their pose back to `Transform`.
- `kinematic` bodies follow their `Transform` (move it from a script; things standing on it are pushed).
- `fixed` bodies are level geometry. A `Collider` without a `RigidBody` is fixed.
- `shape: 'auto'` fits the built-in shape and the entity's scale. Or set `box` with `size`, `sphere` with `radius`, `capsule` or `cylinder` with `radius` and `height`.
- `sensor: true` makes a trigger: it reports contacts but does not block.

Bodies belong on root entities (no parent). Changing a body's `Transform` from outside and calling `world.changed(e, Transform)` teleports it.

## Queries and forces

```ts
const physics = app.physics!;
const hit = physics.raycast(origin, direction, 50, ignoreEntity);
if (hit) console.log(hit.entity, hit.point, hit.normal, hit.distance);
physics.applyImpulse(e, { x: 0, y: 5, z: 0 });
physics.setVelocity(e, { x: 1, y: 0, z: 0 });
```

## Contacts

```ts
physics.onContact(({ a, b, started, sensor }) => { /* ... */ });
```

Scripts get a `contact(ctx, other, started)` callback.

## Character controller

`CharacterBody` wraps Rapier's kinematic character controller: it climbs steps up to 35 cm, slides along walls, snaps to the ground, handles slopes up to 50 degrees and pushes dynamic bodies. The built-in `ThirdPerson` script uses it and adds coyote time, jump buffering, variable jump height and moving-platform riding (platforms tagged `platform`).

```ts
const body = new Z.CharacterBody(physics, entity, new THREE.Vector3(0, 1, 0));
body.velocity.set(2, body.velocity.y, 0);
body.move(dt);           // gravity is applied inside
body.grounded;           // true on the ground
```
