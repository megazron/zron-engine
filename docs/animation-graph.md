# Animation graphs

An animation graph is a set of layered state machines. Each state plays a clip or a blend tree; transitions move between states when parameter conditions hold or a clip reaches its exit time, with a cross-fade. Layers stack: an override layer can take over some bones (an arm waving while the legs walk), an additive layer adds on top (a lean, a breath). Clips can fire events, carry root motion, and two-bone IK can be aimed after the pose.

It runs on three.js's `AnimationMixer`, so it works with any glTF character and with the built-in robot.

## Quick start

```ts
w.add(hero, Z.MeshRenderer, { shape: 'model', model: 'hero.glb' });
w.add(hero, Z.AnimGraphComponent, { graph: Z.locomotionGraph(['idle', 'walk', 'run', 'jump', 'fall']) });

// in a script
const anim = Z.animGraph(world, hero);
anim?.set('speed', currentSpeed);
if (jumped) anim?.trigger('jump');
anim?.set('grounded', onGround);
```

`locomotionGraph` builds idle, walk and run in a blend tree by `speed`, a jump on the `jump` trigger and a fall while `grounded` is false, from whatever clips the model has. Use `AnimGraph` instead of `Animator` on an entity (if both are present, the graph wins).

## Parameters

`float`, `int`, `bool` and `trigger`. A trigger stays set until a transition uses it, then clears, so a jump pressed for one frame still fires.

## States

| Field | Meaning |
|---|---|
| `motion` | `{ type: 'clip', clip }`, a 1D blend tree `{ type: 'blend1d', param, points: [{ clip, at }] }`, or a 2D one `{ type: 'blend2d', x, y, points: [{ clip, x, y }] }` |
| `speed`, `speedParam` | playback speed, optionally times a parameter |
| `loop` | loops by default; a non-looping state holds its last frame |
| `events` | `{ time, name }` with time as a fraction of the cycle |

1D trees weight the two neighbours of the parameter value. 2D trees use gradient-band interpolation over freely placed points: exact at each point, smooth between them, no triangulation. In both, every clip of the tree runs at the same normalised time, so walk and run cycles stay in step and feet do not slide.

## Transitions

| Field | Meaning |
|---|---|
| `from`, `to` | state names; `from: '*'` is any state (it never re-enters the state it goes to) |
| `conditions` | all must hold: `true`, `false`, `trigger`, or compare (`gt`, `lt`, `eq`, `neq`) with a value |
| `exitTime` | the source state's normalised time after which it may fire. Below 1 on a looping state: the next time the cycle passes it. 1 on a non-looping clip: when it ends |
| `duration` | cross-fade seconds (smoothstep) |
| `offset` | where the target starts, as normalised time |
| `interruptible` | a newer transition may cut in while this one blends |

## Layers

Each layer has a weight, a blend mode and an optional bone mask (a bone includes its children).

- **Override** with a mask replaces the layers below on those bones only. three's mixer averages everything on a bone by weight, so the player splits each clip by bone region and scales the lower layers by (1 - layer weight) where the upper layer applies. The result is a real override, not a half-and-half mix.
- **Additive** clips are made relative to their first frame and added on top.

Change a layer's weight at run time with `anim.runtime.setLayerWeight(i, w)` to fade it in and out.

## Events

```ts
world.on('anim:event', (e) => { if (e.name === 'step') playFootstep(e.entity); });
// or on one player:
anim.on((e) => ...);
```

Events fire each time the cycle passes their time, also when one frame passes several loops.

## Root motion

Set `graph.rootMotion = { bone: 'hips', enabled: true }`. The root bone's horizontal travel in each clip is taken out of the mesh and applied to the entity (rotated and scaled by the model), blended by the same weights as the clips. In-place clips can be given travel with `Z.withRootTravel(clip, 'hips', metresPerCycle)`. The editor shows the pose without moving the entity; play moves it. Turn **move entity** off to read `player.rootDelta` yourself (for a character controller).

## IK

List chains in `graph.ik` (`upper`, `lower`, `end` bone names, optional pole) and aim them:

```ts
anim.setIKTarget('reach', new THREE.Vector3(x, y, z), 1);   // weight 0..1
anim.setIKTarget('reach', null);                              // let go
anim.onIK = (p) => { /* your own procedural tweaks after the pose */ };
```

IK runs after the pose each frame, using the engine's analytic two-bone solver.

## Editor

The **Animator** button (Alt+M) opens the graph window for the selected entity:

- the graph: states as nodes, transitions as arrows. Double-click empty space for a new state, drag the dot on a node to another node for a transition, double-click a node to make it the entry, Delete removes the selection, drag the background to pan, wheel to zoom, **Fit** to frame it all;
- layer tabs, and per layer: name, weight, blend mode, bone mask;
- parameters: add, rename (references follow), type, default, and a live control that pushes a value into the running graph;
- the selected state: motion (clip or blend tree with a plot you can drag on to preview), speed, loop, events;
- the selected transition: conditions, exit time, blend, start offset, interruption;
- warnings for anything broken (missing states, clips or parameters, transitions that can never fire).

The graph runs while editing, so the current state lights up and the progress bar moves without pressing Play. **New robot character** makes a ready example.

## Sample

[Character animation](../samples/character/index.html): the built-in robot with locomotion, jump, a masked wave layer, an additive lean, footstep dust from clip events, root motion, and the left hand reaching for an orb with IK. It plays a demo until you press a key.

## Limits

- Masks are per bone, not per track or with weights.
- 2D blending is one method (gradient band, freeform); there is no separate directional mode.
- No sub-state machines yet, and no transition sync groups beyond the normalised-time sync inside blend trees.
- IK is two-bone only (legs, arms); no full-body or look-at solver yet.
