# Rendering

The renderer is three.js's `WebGLRenderer` (WebGL2) with a post chain. Settings live on `app.renderer.settings`; call `app.renderer.apply()` after changing them. Scenes saved from the editor carry their render settings.

```ts
const app = await Z.createApp({
  canvas,
  render: {
    toneMapping: 'agx',          // 'aces' | 'agx' | 'neutral' | 'none'
    exposure: 1,
    environment: 'sky',          // 'sky' (procedural), 'room' (studio) or a URL to an .hdr
    sky: { sun: [215, 24], zenith: '#3f6fb5', horizon: '#f2d6b0', sunIntensity: 60 },
    shadows: true,
    shadowMapSize: 2048,
    bloom: { enabled: true, strength: 0.4, radius: 0.5, threshold: 0.9 },
    ao: { enabled: true, radius: 0.5, intensity: 1 },
    grade: { contrast: 1.05, saturation: 1.05, temperature: 0.2, tint: 0, vignette: 0.25, lift: 0 },
    fog: { enabled: true, color: '#d9c7ad', near: 40, far: 140 },
  },
});
```

## Materials

`MeshRenderer` is a physically based material (three's `MeshStandardMaterial`): `color`, `metalness`, `roughness`, `emissive` and `emissiveIntensity`, and an optional texture `map` with `uvScale`. Emissive values above 1 glow through bloom. glTF models keep the materials they were authored with.

## Environment light

Image-based lighting comes from the environment. The default `sky` is a procedural HDR sky (gradient and sun disc) turned into a prefiltered environment map with no download. Pass an `.hdr` URL for captured light. `envIntensity` scales it.

`sunDirection(sky)` gives the sun's direction so a directional light can match the sky.

## Shadows

Directional and spot lights cast shadows when `castShadow` is on. A directional light shines along its entity's local -Z axis and its shadow box (`shadowSize` metres across) is centred on the entity: move the light with the player for sharp shadows over a big level (both samples do this).

## Post chain

Render → GTAO ambient occlusion → bloom → tonemapping and sRGB output → colour grade. When every effect is off the chain is skipped and the scene renders straight to the screen.

## WebGPU

`createWebGPURenderer(canvas)` returns a three.js `WebGPURenderer` when the browser supports WebGPU. It draws the same scene with lights, shadows and the environment, but the post chain above is WebGL-only for now. Moving the post chain to node-based effects so both backends match is on the roadmap. Until then WebGL2 is the default and the one the editor and samples use.
