# LODs, instancing and culling

Three tools for drawing a lot: generated LODs for single objects, instancing for repeated meshes, and culling by view, distance and (optionally) occlusion. The F3 overlay shows what they do each frame.

Try it: the [Fifty Thousand sample](../samples/stress/index.html): 50 000 trees and rocks on a 1 km terrain, 600 batched crates and boulders with generated LODs. Add `?n=100000` for more, `?occlusion=1` to start with occlusion culling on.

## LOD groups

Add `LODGroup` to an entity with a Mesh Renderer (or press **Generate LODs** in the editor's **LOD** panel). The engine simplifies the mesh with [meshoptimizer](https://github.com/zeux/meshoptimizer) (MIT) into a chain of levels, by default 50 %, 20 % and 6 % of the triangles, and switches by **screen size**: the fraction of the screen height the object covers, so a bigger field of view or a smaller window switches sooner, the way it looks. Switches cross-fade with a dither over a quarter second instead of popping, with a little hysteresis so a level does not flicker at the threshold. Below the hide size the object is not drawn.

| Field | Meaning |
|---|---|
| ratios | Triangle fraction for each generated level |
| screenSizes | Switch to the next level below this screen size |
| cullScreenSize | Hide below this screen size |
| crossFade | Seconds a switch takes |
| error | Largest allowed shape error (fraction of the mesh size) |

```ts
const lods = Z.lodChain(geometry, [0.5, 0.2]);   // original + two simplified copies (cached)
await Z.initSimplifier();                        // the WASM loads once (the LOD system does this itself)
Z.simplifyGeometry(geometry, { ratio: 0.25, error: 0.02 });
```

## Batching and instance fields

Add `Batched` to repeated objects (same shape or model, same material; the **Batch N copies** button does all of them) and they are drawn as GPU instances instead of one draw each. Batching is for things that do not move; moving one rebuilds its batch.

Underneath is the `InstanceField`, which also draws terrain foliage and can be used directly for huge counts without entities:

```ts
const field = new Z.InstanceField({
  levels: [
    { geometry: tree, material, screenSize: 0, castShadow: true },
    { geometry: Z.lodChain(tree, [0.3])[1], material, screenSize: 0.1 },
  ],
  impostor: { frames: 8, size: 128 },   // far trees become camera-facing cards baked from level 0
  cullDistance: 1500, cellSize: 48, wind: 0.2,
});
for (const p of points) field.addInstance(p.x, p.y, p.z, rotY, scale);
field.build(app.renderer.three);       // the renderer is needed to bake the impostor
app.lod.addField(field);               // culled and updated every frame
```

How it works: instances are split into square cells. Each cell is one instanced draw per level. Every frame a cell is hidden when it is outside the camera's view, beyond the cull distance or behind an occluder; inside a visible cell every instance picks its own level on the GPU from its distance and scale, with a dithered cross-fade, so switches happen per tree, not per cell. Wind bends vertices by their height above the instance's base.

## Occlusion culling (optional)

Turn on **occlusion culling** in the LOD panel (it adds a `CullingSettings` component). Each frame a small software depth buffer (128 x 72) is filled with cheap occluders: a lower-bound copy of every terrain (so hills hide what is behind them) and every entity with an `Occluder` box (shrunk a little). Cells and boxes are hidden only if every pixel they could touch has an occluder in front. It runs on the main thread and costs about a millisecond. It is off by default because it only pays in scenes with big occluders.

## Profiler

The F3 overlay gains lines for LOD groups (how many at each level, how many hidden), instance fields (visible cells of all cells, draws, instances) and occlusion (hidden of tested, occluder triangles, cost). The LOD panel in the editor shows the same for the selected object, and can force one level everywhere to check how each looks.

## Budgets

Measured on 2026-11-30 on my laptop GPU (NVIDIA RTX A500 Laptop, 4 GB, Windows Chrome 158, 1280 x 720 canvas, a 60 Hz display with vsync, so 60 fps is the ceiling) with the Fifty Thousand sample flying its loop (`window.__zron.bench()`, 600 frames each, occlusion culling off):

| Run | Avg frame | p95 | Worst | Draw calls | Triangles drawn | Visible cells | Instances in fields |
|---|---|---|---|---|---|---|---|
| 1 (just after start) | 16.8 ms (59.6 fps) | 19.3 ms | 64.9 ms | 413 | 1.38 M | 124 of 1461 | 50 600 |
| 2 (30 s later) | 16.7 ms (60.0 fps) | 17.3 ms | 22.3 ms | 514 | 1.26 M | 206 of 1461 | 50 600 |

So 50 000 trees and rocks hold the display's 60 fps on this GPU, with one 65 ms hitch in the first 600 frames (shader and impostor warm-up). The headless tests only prove it works, not how fast; a weaker GPU will be slower, and the per-level counts drop most instances to the impostor level at a distance.

## Limits (honest list)

- LODs are generated for built-in shapes and the static meshes of glTF models; skinned (animated) meshes keep one level.
- Batched objects are static; per-instance colours are not supported yet (one material per batch).
- Impostors do not relight with the sun and have no normal maps.
- Occlusion culling is CPU-side and approximate; GPU occlusion queries are not used.
