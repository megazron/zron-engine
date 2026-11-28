# Entities and components

Everything in a Zron scene is an **entity**: a number. Data lives in **components** attached to entities. Behaviour lives in **systems** that run every frame over the entities that have the components they care about.

## Components are schemas

```ts
import { defineComponent } from 'zron-engine';

export const Health = defineComponent('Health', {
  hp: { kind: 'number', default: 100, min: 0 },
  regen: { kind: 'number', default: 2 },
  lastHit: { kind: 'number', default: 0, transient: true },
}, { category: 'Gameplay' });
```

The schema gives defaults, decides what is written to scene JSON (fields marked `transient` are not), and tells the editor inspector how to show each field. Field kinds: `number`, `int`, `boolean`, `string`, `color`, `vec2`, `vec3`, `quat`, `enum`, `asset`, `entity`, `json`.

## The world

```ts
const w = app.world;
const e = w.create('Goblin');
w.add(e, Transform, { position: [0, 0, 5] });
w.add(e, Health, { hp: 30 });

w.get(e, Health)!.hp -= 10;   // components are plain objects; change them directly
w.has(e, Health);             // true
w.remove(e, Health);
w.destroy(e);                 // also destroys its children
```

Ids are never reused, so an old id can never point at a new entity.

### Hierarchy, tags, enabled

```ts
const hand = w.create('Hand', body);   // parent at creation
w.setParent(sword, hand);
w.children(body); w.parent(hand); w.descendants(body);
w.tag(e, 'enemy'); w.withTag('enemy');
w.setEnabled(e, false);                // disables it and its children
```

## Queries

```ts
const movers = w.query([Transform, Velocity], [Frozen]);   // all of, none of
for (const e of movers) { /* ... */ }
```

Queries are cached and updated as components are added and removed, so holding one and iterating it every frame costs nothing extra.

## Systems

```ts
w.addSystem({
  name: 'regen',
  phase: 'update',        // 'fixed' | 'update' | 'late' | 'render'
  order: 10,
  run(world, dt) {
    for (const e of world.query([Health])) {
      const h = world.get(e, Health)!;
      h.hp = Math.min(100, h.hp + h.regen * dt);
    }
  },
});
```

Each frame runs `fixed` steps at the physics rate (60 Hz by default), then `update`, `late` and `render` once. Physics runs in `fixed`; scripts in `update`; the render sync, animation and audio in `late`.

For game code it is usually easier to write a [script](scripting.html) than a system.

## Events

```ts
w.on('pickup', ({ value }) => score += value);
w.emit('pickup', { value: 5 });
```

The engine emits `entity:created`, `entity:destroyed`, `component:added`, `component:removed`, `component:changed` and `physics:contact`.

## Scenes and prefabs

```ts
import { serializeScene, loadScene, makePrefab, registerPrefab, instantiate } from 'zron-engine';

const json = serializeScene(w, 'Level 1');          // plain JSON
loadScene(otherWorld, json);

registerPrefab(makePrefab(w, crate));               // save a subtree
const c = instantiate(w, 'Crate', { Transform: { position: [3, 0, 0] } });
```

Entity references inside components (`kind: 'entity'`) are remapped when a scene or prefab is loaded.

## Built-in components

| Component | Purpose |
| --- | --- |
| `Transform` | position (m), rotation (degrees, XYZ), scale |
| `MeshRenderer` | a built-in shape or a glTF model, with a PBR material |
| `Light` | directional, point, spot, hemisphere, ambient |
| `Camera` | perspective camera; `main` picks the one that renders |
| `RigidBody` | dynamic, fixed or kinematic |
| `Collider` | box, sphere, capsule, cylinder or `auto` (fits the shape) |
| `Script` | runs a registered script with props |
| `AudioSource` | clip or synthesised bed, spatial or not, on a bus |
| `Animator` | plays a clip or a blend tree from the model |
