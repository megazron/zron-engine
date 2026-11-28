# Scripting

A script is a plain object with lifecycle functions, registered under a name. Entities run it through the `Script` component.

```ts
import { defineScript } from 'zron-engine';

defineScript('Turret', {
  props: {
    range: { kind: 'number', default: 12 },
    fireEvery: { kind: 'number', default: 0.8 },
  },
  start(ctx) {
    ctx.state.cooldown = 0;
  },
  update(ctx, dt) {
    ctx.state.cooldown -= dt;
    const player = ctx.world.withTag('player')[0];
    if (!player || ctx.state.cooldown > 0) return;
    // ...aim, fire...
    ctx.state.cooldown = ctx.props.fireEvery;
  },
  fixedUpdate(ctx, dt) {},              // at the physics rate
  contact(ctx, other, started) {},      // physics contacts and triggers
  destroy(ctx) {},
});

w.add(turret, Z.Script, { name: 'Turret', props: { range: 20 } });
```

`ctx` has `entity`, `world`, `props`, `state` (yours, kept across hot reloads), `transform` (the entity's Transform) and `get(service)` for `renderer`, `physics`, `input`, `audio`, `assets`, `animation` and `perf`.

Props declared in `props` show up in the editor inspector, with the same field kinds as components.

## Hot reload

Calling `defineScript` again with the same name swaps the code in place. Running instances keep their `state` and use the new functions from their next frame. In a CLI project add this at the end of a script module:

```ts
if (import.meta.hot) import.meta.hot.accept();
```

Now saving the file re-runs it in the running game: no page reload, no restart, the game keeps going with the new behaviour. In the editor the same happens when you press Ctrl+S in the Scripts tab.

## Errors

An exception in one script is caught and logged with the script's name; other scripts keep running. The last errors are on `app.scripts.errors`.

## Built-in scripts

| Script | What it does |
| --- | --- |
| `Spin` | Rotates by `speed` degrees per second on each axis |
| `Bob` | Moves up and down |
| `Mover` | Moves between its start and `offset` and back, with pauses (platforms, doors) |
| `Pickup` | Collected when the player touches it; emits `pickup` |
| `ThirdPerson` | A full third-person character: controller, animated robot, orbit camera |
