# Particles

A particle system for fire, smoke, sparks, rain, magic, explosions and anything in between: emitters with shapes, rates and bursts, curves and gradients over each particle's life, forces, collisions, sub-emitters, trails, soft particles and texture sheet animation. Each emitter is one instanced draw call. Every built-in sprite is drawn in code, so effects need no image files.

## Quick start

```ts
const e = w.create('Campfire');
w.add(e, Z.Transform, { position: [0, 0.2, 0] });
w.add(e, Z.ParticleEmitter, { preset: 'fire' });
```

Presets: `fire`, `smoke`, `sparks`, `rain`, `magic`, `explosion`, `embers`. To change one, put the parts you want different in `effect` (they are merged on top of the preset), or set `preset: 'custom'` and give a whole effect.

```ts
w.add(e, Z.ParticleEmitter, { preset: 'sparks', effect: { rate: 40, render: { intensity: 6 } } });
```

## What an effect has

| Part | Fields |
|---|---|
| Emission | `rate` per second, `rateOverDistance` per metre moved, `bursts` (time, count, repeats, interval), `duration`, `loop`, `prewarm`, `maxParticles`, `space` (world or local) |
| Shape | `point`, `sphere`, `hemisphere`, `cone` (radius, angle), `box` (size), `circle`, `edge`; emit from the surface, or push outward (`radial`) |
| Per particle | ranges for `life`, `speed`, `size`, `rotation`, `spin`; a start tint picked between two colours |
| Over life | `sizeOverLife` and `speedOverLife` curves, `color` gradient (colour stops plus an alpha curve) |
| Forces | `gravity` (multiplier), `drag`, `wind`, `noise` (strength, frequency, scroll), `attract` to the emitter, `orbit` (vortex) |
| Collision | `plane` (a ground height) or `world` (raycasts the physics colliders); bounce, friction, life lost per hit |
| Sub-emitters | another effect (preset name or full effect) fired when a particle is born, dies or hits something; count, chance, inherited velocity |
| Trails | a ribbon behind each particle: points, width, minimum step, fade |
| Render | `look` (soft, spark, smoke, flame, ring, drop, star, or `texture` with a URL), `blend` (additive or alpha), `align` (camera, velocity with `stretch`, horizontal), `intensity` (HDR, feeds bloom), `soft` fade distance, texture `sheet` (columns, rows, over life or at a frame rate, random start frame) |

Curves are keys of time (0 to 1 over the particle's life) and value, each segment linear, smooth or held. Gradients are colour stops plus an alpha curve. Both are plain JSON, so effects save with the scene and diff in git.

## How it runs

The simulation is on the CPU in flat typed arrays (positions, velocities, ages), with dead particles swapped out so live ones stay packed. Each frame the live range is copied into instanced buffers and drawn with one call per emitter (two with trails). Alpha-blended effects are sorted back to front; additive ones need no sorting. Over-life curves and gradients are baked into 64-entry tables when the effect is built.

Soft particles fade where they meet scene geometry. While a visible emitter uses them, the scene's depth is drawn once per frame into a shared texture (one extra depth-only pass, not one per emitter).

Prewarm means two things here: an effect with `prewarm: true` starts as if it had been running for a cycle (a fire that is already burning), and every particle material is registered for shader prewarm, so the first explosion does not hitch on a shader compile. For effects spawned later in play, call `Z.warmEffect('explosion')` before `app.prewarm()`.

## In code

```ts
Z.spawnEffect(w, 'explosion', [x, y, z]);       // one-shot; the entity removes itself when done
Z.burstEffect(w, emitter, 30);                  // 30 extra particles now
Z.restartEffect(w, emitter);
app.particles.sim(emitter)?.count;              // live particles
app.particles.stats();                          // { particles, emitters } over the whole world
```

`ParticleSim` also runs on its own (no three.js), for tools and tests.

## Editor

The **FX** button (Alt+P) opens the Particles window. Pick a preset, then change anything: every field above has a control, curves have a curve editor (drag keys; double-click adds a key or changes its ease; right-click deletes) and colours a gradient editor (click the bar to add a stop, drag stops, right-click deletes, plus an alpha curve). Emitters play in the editor without pressing Play (turn **preview in edit** off to freeze one). Play, pause, restart and burst buttons, a live particle count, and **Copy JSON** for sharing an effect. Edits are one undo step each.

## Sample

[Particles](../samples/particles/index.html): every preset on its own plinth, with a camera tour. Keys 1 to 5 jump to an effect, Space fires an extra explosion.

## Limits

- Simulation is on the CPU. Tens of thousands of particles are fine on desktops; for hundreds of thousands, a GPU compute path would be needed (not there yet).
- World collisions raycast the physics world, capped at 1500 rays per frame across all emitters (particles past the cap skip collision that frame).
- Soft particles need a perspective camera.
- Particles are not lit by scene lights (they are emissive sprites), and they do not cast shadows.
