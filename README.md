<p align="center"><img src="brand/logo-dark.svg" alt="Zron Engine" width="420"></p>

<p align="center"><b>A browser-first 3D game engine and editor, written in TypeScript.</b><br>
<a href="https://megazron.github.io/zron-engine/">Website</a> ·
<a href="https://megazron.github.io/zron-engine/editor/">Editor</a> ·
<a href="https://megazron.github.io/zron-engine/samples/courtyard/">The Courtyard</a> ·
<a href="https://megazron.github.io/zron-engine/samples/vault/">The Vault</a> ·
<a href="https://megazron.github.io/zron-engine/docs/">Docs</a> ·
<a href="https://megazron.github.io/zron-engine/api/">API</a></p>

Zron Engine is for making 3D games that run in a web browser: nothing for players to install, and a build is just a folder of static files. It has a runtime, a visual editor that runs in a browser tab, and a small CLI.

<p align="center"><img src="brand/shot-courtyard.jpg" width="49%" alt="The Courtyard sample"> <img src="brand/editor-shot.jpg" width="49%" alt="The Zron editor"></p>

This is **v0.1**. It is young and solo-built, it is not a replacement for the large commercial engines, and the API will change before 1.0. What is here works and is tested; the [roadmap](https://megazron.github.io/zron-engine/#roadmap) says what is not here yet.

## What is in it

- **Entity-component-system**: schema-driven components, cached live queries, systems in phases, hierarchy, scenes as JSON, prefabs with overrides.
- **Rendering** on [three.js](https://threejs.org) (WebGL2): PBR materials, image-based lighting from a procedural sky or an `.hdr`, soft shadows, AgX/ACES tonemapping, MSAA, GTAO ambient occlusion, bloom and a colour grade. An experimental WebGPU path draws scenes without the post chain.
- **Physics** with [Rapier](https://rapier.rs) (WASM): rigid bodies, colliders, triggers, raycasts and a character controller (steps, slopes, moving platforms).
- **Animation**: glTF skinned clips, 1D blend trees with phase sync, cross-fades, two-bone IK and a retarget helper. A built-in skinned robot character for prototypes.
- **Audio**: Web Audio buses with a limiter, HRTF spatial sources that follow entities, and a synth for effects without files.
- **Input**: keyboard, mouse, gamepad and touch through action maps.
- **Assets**: glTF/GLB, Draco, meshopt, KTX2/Basis, preloading with progress and priority streaming.
- **Shader prewarm**: compiles every material, shadow and post program behind the loading screen, so the first new effect does not freeze the game.
- **Saves** with slots, versions and migrations; **scripting** with hot reload; **performance tools** (F3): frame-time graph, draw calls and triangles, and a long-frame log that names the cause.
- **Editor**: hierarchy, inspector, asset browser, move/rotate/scale gizmos, undo/redo, play mode in the same tab, projects saved in IndexedDB and exported as one file, and one-click builds to a static zip.
- **CLI**: `zron new`, `zron dev`, `zron build`, `zron gen`, on top of Vite.
- **Text to Game**: describe a game ("a fox collects glowing berries in a misty forest before nightfall, avoid wolves") and get a playable project you can then edit. A declarative [game spec](https://megazron.github.io/zron-engine/docs/text-to-game.html) is filled in by a rule-based reader of your words that runs in your browser (free, no account, no key; it asks a few questions when something essential is unclear), validated against a closed schema, and built from a template library of genres, controls, primitive-built looks and safe behaviours. It never runs generated code, and it does not invent new kinds of games.

## Try it

- Open the [editor](https://megazron.github.io/zron-engine/editor/) and press Play.
- Make a game from a sentence: the [Text to Game demo](https://megazron.github.io/zron-engine/#text-to-game), or **Text to Game** in the editor toolbar, or `npx zron gen "a kart race around a snowy track"`.
- Play [The Courtyard](https://megazron.github.io/zron-engine/samples/courtyard/) and [The Vault](https://megazron.github.io/zron-engine/samples/vault/), the two sample games.

## Use it

Node.js 20 or newer. The engine is not on npm yet; it installs from this repo.

```sh
npx github:megazron/zron-engine new my-game
cd my-game
npm install
npx zron dev     # dev server; scripts hot-reload in the running game
npx zron build   # static bundle in dist/
```

```ts
import * as Z from 'zron-engine';

const app = await Z.createApp({ canvas: document.querySelector('canvas')! });
const crate = app.world.create('Crate');
app.world.add(crate, Z.Transform, { position: [0, 4, 0] });
app.world.add(crate, Z.MeshRenderer, { shape: 'box' });
app.world.add(crate, Z.RigidBody, { type: 'dynamic' });
app.world.add(crate, Z.Collider, {});
await app.prewarm();
app.start();
```

See [Getting started](https://megazron.github.io/zron-engine/docs/getting-started.html).

## Working on the engine

```sh
npm install
npm run dev        # site, editor and samples with hot reload (http://localhost:5190)
npm test           # unit tests (vitest)
npm run build      # docs, API reference, and the whole site into dist/
npm run smoke      # headless check that both samples, the editor and the site start and run
```

| Path | What |
| --- | --- |
| `src/engine/` | the runtime (`zron-engine`) |
| `src/editor/` | the editor |
| `src/player/` | the player that editor builds ship |
| `cli/zron.mjs` | the CLI |
| `templates/basic/` | what `zron new` makes |
| `samples/` | The Courtyard and The Vault |
| `docs/` | guides (Markdown, turned into the docs site at build) |
| `brand/` | logo, mark, favicon and colours |

## Credits and licence

Zron Engine is [MIT](LICENSE) licensed. It is built on three.js (MIT), Rapier (Apache-2.0), Draco (Apache-2.0), Basis Universal (Apache-2.0), meshoptimizer (MIT) and Vite (MIT).
