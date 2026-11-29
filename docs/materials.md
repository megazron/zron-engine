# Material editor

Materials can be node graphs: inputs, textures, maths, noise, UV operations, time, fresnel, normals and a PBR or unlit output, compiled to GLSL for three.js. A graph material keeps everything the standard material does (lights, shadows, fog, environment reflections), because the graph is injected into the standard shader rather than replacing it.

Try it: the [Material Gallery sample](../samples/materials/index.html), or in the editor press **Materials** in the toolbar.

## The editor

- **Left:** the library. *This scene* holds the scene's own materials; *Starter library* has Stylised water, Lava, Glass, Foliage, Dissolve, Hologram, Toon ramp and Painterly. Editing a starter material saves a copy into the scene under the same name (the original stays available).
- **Middle:** the graph. Drag from an output dot to an input dot to connect; drag a connected input away to disconnect. **Right click** or **Space** opens the node search. **Delete** removes the selected node. Drag the background to pan, wheel to zoom. Unconnected number inputs can be typed into on the node.
- **Right:** a live preview (sphere, cube, plane or knot), the graph's **parameters**, and the compile result. **Apply to selection** puts the material on every selected object with a Mesh Renderer.

## Nodes

| Group | Nodes |
|---|---|
| Input | Number, Colour, Vector 2, Vector 3, Parameter, UV, Position (world, local), Normal, View direction, Time, Main light |
| Texture | Texture (image URL or built-in `proc:checker`, `proc:noise`, `proc:cells`, `proc:bricks`, `proc:stripes`), Triplanar texture |
| Math | Add, Subtract, Multiply, Divide, Power, Min, Max, Modulo, Step, Lerp, Clamp, Smoothstep, Remap, One minus, Absolute, Negate, Saturate, Sine, Cosine, Fraction, Floor, Square root |
| Vector | Dot, Cross, Length, Distance, Normalize, Split, Combine |
| Noise | Gradient noise, Fractal noise, Cells (distance, edge, id) |
| UV | Tiling and offset, Rotate UV, Panner, Polar |
| Surface | Fresnel, Normal from height, Normal map, Normal blend, Normal strength |
| Colour | Colour ramp (smooth or stepped), Posterize, Hue / saturation / value, Luminance |
| Output | PBR output (base colour, metallic, roughness, emissive, normal, alpha, alpha clip, vertex offset), Unlit output (colour, alpha, alpha clip, vertex offset) |

Maths nodes take any vector size and widen to the largest input (a colour times a number is a colour). The vertex offset input runs in the vertex shader; nodes that need screen derivatives or lights (Normal from height, Main light) can only feed the pixel outputs, and the compiler says so if you try.

## Instances

A **Parameter** node exposes a value (number, colour, vector). The `GraphMaterial` component on an entity names the material and holds **parameter overrides**:

```ts
world.add(e, Z.GraphMaterial, { material: 'Dissolve', params: { amount: 0.62, edge_colour: '#2bb8ff' } });
```

Every entity using the same graph shares one shader program; overrides only change uniforms, so a hundred differently coloured instances cost no extra compiles. In the editor, select an object that uses the material and the parameter panel edits that object's overrides (the reset button removes one).

## From code

```ts
const g = Z.MATERIAL_PRESETS['Lava'];            // or build one: Z.materialGraph(name, nodes, links)
const compiled = Z.compileGraph(g);              // { vertexBody, fragmentBody, uniforms, params, errors }
const mat = Z.createGraphMaterial(compiled, { params: { glow: 8 } });
mesh.material = mat;
Z.setMaterialParams(mat, { glow: 2 });           // no recompile
app.materials.graphs.set('My lava', g);          // make a graph available by name to GraphMaterial
```

Graphs are plain JSON (`format: "zron-material"`), stored in the scene's `MaterialLibrary` component, and **Export** in the editor writes one to a file.

## Limits (honest list)

- The output is GLSL for the WebGL2 renderer. It is not a TSL node material, so it does not run on the experimental WebGPU path yet.
- Glass is a fresnel-faded transparent surface with environment reflections, not true refraction.
- The toon and painterly looks use the unlit output with the main light's direction; they do not receive shadows.
- Vertex offset moves the drawing, not the collider, and shadows use the undisplaced shape.
- Position and normal inputs ignore skinning on animated characters.
