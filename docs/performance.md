# Performance

Press **F3** in any Zron game (or the editor) for the overlay:

- a frame-time graph with 16.7 ms and 33.3 ms lines, coloured by budget;
- fps, average, 95th percentile and worst frame;
- draw calls, triangles, shader programs, geometries and textures;
- the last long frames.

Note: a light added or removed mid-game changes the light count, and three.js recompiles every lit material for it. Keep lights in the scene and set their intensity to 0 instead (the built-in `Pickup` script does this).

## Long-frame log

Every frame over `perf.longFrameMs` (50 ms by default) is logged with what was marked during it:

```ts
app.perf.mark('spawned wave 3');
app.perf.longFrames;   // [{ frame, ms, marks: ['spawned wave 3', '+2 shader program(s) compiled'], calls, programs }]
```

The engine marks new shader programs itself, which makes compile hitches obvious (see [shader prewarm](prewarm.html)).

## Budgets that work on the web

- Keep draw calls in the low hundreds on laptops. Reuse materials; the built-in shapes share geometry.
- One shadow-casting directional light, centred on the player, with a 2048 map is a good default.
- AO is the most expensive post effect. Both samples take `?q=low` to turn it off.
- Prewarm before play, and preload what the first minute needs.
