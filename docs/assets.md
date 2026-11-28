# Assets

`app.assets` loads and caches everything. Each URL is fetched once; later calls share the result.

```ts
const gltf = await app.assets.load('models/tower.glb');
const tex = await app.assets.load('textures/stone.ktx2');
const buf = await app.assets.load('sfx/door.ogg');
const { root, animations } = await app.assets.instance('models/hero.glb');   // a copy with its own skeleton
```

## Formats

| Format | Notes |
| --- | --- |
| glTF / GLB | The main model format. Skins, morph targets, animations, PBR materials. |
| Draco | Compressed meshes inside glTF; decoded in a worker. |
| meshopt | `EXT_meshopt_compression` meshes; decoded with WASM. |
| KTX2 / Basis | GPU-compressed textures; transcoded to what the GPU supports. |
| PNG, JPEG, WebP | Plain textures. |
| MP3, OGG, WAV | Decoded to `AudioBuffer`. |
| JSON | Scenes, prefabs, data. |

Decoders are served from `zron-libs/` (the CLI copies them into builds). Point `libPath` in `createApp` elsewhere if you host them yourself.

## Preloading

```ts
await app.assets.preload(['level.glb', 'music.ogg', 'sky.hdr'], (p) => bar.style.width = p.ratio * 100 + '%');
```

A failed file is reported in the result instead of throwing, so one bad asset does not stop a game from starting.

## Streaming

```ts
const s = app.assets.stream([
  { url: 'district-a.glb', priority: 10 },
  { url: 'district-b.glb', priority: 1 },
], (url, asset) => placeInWorld(url, asset));
s.bump('district-b.glb');   // the player is heading that way
await s.finished;
```

Streaming loads a few files at a time, highest priority first, while the game runs.

## Preparing assets

Zron loads what tools like `gltf-transform` produce: `gltf-transform optimize in.glb out.glb --compress meshopt --texture-compress ktx2` gives small files that load fast. A build step that does this for you is on the roadmap.
