# Terrain

A `Terrain` component turns an entity into ground you can sculpt, paint, plant and walk on. One terrain is one draw call for the ground (a GPU-displaced quadtree), up to eight texture layers, painted foliage drawn with GPU instancing, holes, and a Rapier collider that matches the drawing.

Try it: the [Valley sample](../samples/terrain/index.html) (512 m, about 30 000 plants), or in the editor **Add > World > Terrain**.

## In the editor

Select a terrain and the terrain tool appears next to the inspector.

| Tool | What a left drag does |
|---|---|
| Raise / Lower | Adds or removes height, more in the middle of the brush |
| Smooth | Pulls each point towards its neighbours |
| Flatten | Levels to the height where the stroke started |
| Noise | Adds natural-looking bumps |
| Paint | Paints the selected splat layer (weights always add up to one) |
| Plant / Clear | Scatters the selected foliage layer by its density, or removes it |
| Hole / Fill | Cuts holes (for caves and tunnels) or closes them |

Radius, strength and softness are sliders; **Alt + wheel** changes the radius. A whole stroke is one undo step. **Auto paint by slope** fills the layers from height and slope rules; **Scatter over whole terrain** plants a layer everywhere its rules allow (slope limit, height range).

Heightmaps: **Import heightmap** reads PNG (8 or 16 bit, any colour type, not interlaced) and RAW (16-bit little endian or 8-bit, square). **Export** writes a 16-bit greyscale PNG or a 16-bit RAW; the file name carries the height range so a re-import is exact.

## From code

```ts
const e = world.create('Ground');
world.add(e, Z.Transform);
world.add(e, Z.Terrain, { size: 512, resolution: '513', generate: 'hills', height: 40 });
app.world.runPhase('late', 0);          // builds the terrain
const t = app.terrain.data(e)!;         // TerrainData: heights, splat, holes, foliage
Z.sculpt(t, 'raise', { x: 0, z: 0, radius: 20, strength: 3, falloff: 0.6 });
Z.paintSplat(t, 1, { x: 30, z: 0, radius: 10, strength: 1, falloff: 0.5 });
Z.paintFoliage(t, 0, { x: 0, z: 0, radius: 60, strength: 1, falloff: 0 }, { density: 1, minScale: 0.8, maxScale: 1.4, maxSlope: 32 });
Z.paintHoles(t, { x: 50, z: 50, radius: 3, strength: 1, falloff: 0 }, true);
app.terrain.commit(e);                  // writes the data into the component so it saves
app.terrain.heightAt(x, z);             // ground height in world space
app.terrain.raycast(ray);               // { entity, point, distance }
app.terrain.navGeometry(e, 2);          // world-space triangles without holes, for navmesh builders
```

`TerrainData` is plain typed arrays with no rendering in it, so the same brushes run in tools, tests and Node.

## How it works

- **LOD.** The ground is a quadtree of 32 x 32 patches. Each frame, patches near the camera split into four, patches outside the view are dropped, and every remaining patch becomes one instance of the same grid, so the whole terrain is one draw. Heights are read in the vertex shader from a float texture, so sculpting only re-uploads a texture. Skirts hide the cracks where patches of different sizes meet. **LOD detail** in the inspector sets how early patches split.
- **Layers.** Up to 8 layers, each a built-in procedural pattern (grass, rock, dirt, sand, snow, gravel, moss, mud) with two colours, or an image URL. Layers blend by weight and by texture height, so stones show through grass instead of a soft smear. A second, larger sample of each layer breaks up visible tiling. Layers marked **triplanar** are sampled from three sides, and **auto cliff** paints the cliff layer on slopes steeper than the set angle, so cliffs never stretch.
- **Foliage.** Six kinds built in code: pine, broadleaf, dead tree, bush, rock, grass, flower. Each layer is an [InstanceField](lod.html): cells culled by view and distance, per-instance LODs made by meshoptimizer with a dithered cross-fade, far trees as camera-facing impostors baked from the full mesh, and wind that sways vertices by their height (grass a lot, trees a little, rocks not at all).
- **Physics.** A Rapier heightfield with the same heights. Rapier's heightfield has no holes, so a terrain with holes uses a triangle-mesh collider instead (holes left out). Colliders and foliage rebuild a third of a second after a stroke stops.
- **Storage.** Heights (16-bit, delta coded), splat and hole maps (run-length coded) and foliage are packed into one string in the scene file: about 200 kB for a 257 x 257 terrain with paint and plants.

## Limits (honest list)

- Terrains ignore the entity's rotation and scale (heights are metres; colliders and drawing must match).
- One splat map resolution per terrain (up to 256 x 256 weights); very large terrains get coarse paint.
- Foliage has no collision; place rocks you need to stand on as entities.
- Impostors are baked under neutral light and do not change with the sun.
- No streaming of terrain tiles yet: a single terrain up to 1025 x 1025 heights is in memory at once.
- The textures in samples are procedural. CC0 photo textures (Poly Haven, ambientCG) work through a layer's image URL; none ship with the engine.
