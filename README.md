<p align="center"><img src="brand/logo-dark.svg" alt="Zron Engine" width="420"></p>

<p align="center"><b>Make web games that play in any browser.</b><br>
No API keys. No accounts. Runs entirely on your machine.<br>
A free, open-source 3D and 2D game engine and editor, written in TypeScript.<br>
<a href="https://megazron.github.io/zron-engine/">Website</a> ·
<a href="https://megazron.github.io/zron-engine/editor/">Editor</a> ·
<a href="https://megazron.github.io/zron-engine/samples/courtyard/">The Courtyard</a> ·
<a href="https://megazron.github.io/zron-engine/samples/vault/">The Vault</a> ·
<a href="https://megazron.github.io/zron-engine/docs/">Docs</a> ·
<a href="https://megazron.github.io/zron-engine/api/">API</a></p>

<p align="center">
<a href="https://github.com/megazron/zron-engine/actions/workflows/ci.yml"><img alt="CI" src="https://github.com/megazron/zron-engine/actions/workflows/ci.yml/badge.svg"></a>
<a href="LICENSE"><img alt="MIT licence" src="https://img.shields.io/badge/licence-MIT-3dfa9a"></a>
<img alt="Runs in the browser" src="https://img.shields.io/badge/runs%20in-the%20browser-2bb8ff">
<img alt="No account, no key" src="https://img.shields.io/badge/account%20or%20key-not%20needed-3dfa9a">
</p>

Zron Engine is for making 3D games that run in a web browser: nothing for players to install, and a build is just a folder of static files. It has a runtime, a visual editor that runs in a browser tab, and a small CLI.

<p align="center"><img src="brand/shot-courtyard.jpg" width="49%" alt="The Courtyard sample"> <img src="brand/editor-shot.jpg" width="49%" alt="The Zron editor"></p>

This is **v0.2**. It is young and solo-built, it is not a replacement for the large commercial engines, and the API will change before 1.0. What is here works and is tested; the [roadmap](https://megazron.github.io/zron-engine/#roadmap) says what is not here yet.

## What is in it

- **Entity-component-system**: schema-driven components, cached live queries, systems in phases, hierarchy, scenes as JSON, prefabs with overrides.
- **Rendering** on [three.js](https://threejs.org) (WebGL2): PBR materials, image-based lighting from a procedural sky or an `.hdr`, soft shadows, AgX/ACES tonemapping, MSAA, GTAO ambient occlusion, bloom and a colour grade. An experimental WebGPU path draws scenes without the post chain.
- **Physics** with [Rapier](https://rapier.rs) (WASM): rigid bodies, colliders, triggers, raycasts and a character controller (steps, slopes, moving platforms).
- **Animation**: glTF skinned clips, blend trees with phase sync, cross-fades, two-bone IK and a retarget helper. **Animation graphs**: layered state machines with transitions and exit times, edited in the Animator panel with live parameters. A built-in skinned robot character (idle, walk, run, jump, fall) for prototypes.
- **Navigation and AI**: navmesh baking from the level's colliders (Recast and Detour), path queries, steering with local avoidance, moving obstacles, off-mesh jump links, and ready behaviours: patrol, wander, chase, flee, guard.
- **Particles**: emitters with shapes, bursts, curves over life, forces, collisions, sub-emitters, trails and soft particles; presets for fire, smoke, sparks, rain, magic and explosions; one draw call per emitter.
- **Terrain**: sculpt, smooth, flatten, paint up to eight layers, cut holes and plant instanced foliage, with a collider that matches the ground.
- **Material editor**: node-graph materials compiled to GLSL that keep lights, shadows and fog, with a live preview and a starter library.
- **Big scenes**: generated LODs (meshoptimizer), instancing, distance and optional occlusion culling. The stress sample draws 50 000 trees and rocks.
- **Audio**: Web Audio buses with a limiter, HRTF spatial sources that follow entities, and a synth for effects without files.
- **Input**: keyboard, mouse, gamepad and touch through action maps.
- **Assets**: glTF/GLB, Draco, meshopt, KTX2/Basis, preloading with progress and priority streaming.
- **Shader prewarm**: compiles every material, shadow and post program behind the loading screen, so the first new effect does not freeze the game.
- **Saves** with slots, versions and migrations; **scripting** with hot reload; **performance tools** (F3): frame-time graph, draw calls and triangles, and a long-frame log that names the cause.
- **Editor**: hierarchy, inspector, asset browser, move/rotate/scale gizmos, undo/redo, play mode in the same tab, projects saved in IndexedDB and exported as one file, and one-click builds to a static zip.
- **CLI**: `zron new`, `zron dev`, `zron build`, `zron gen`, on top of Vite.
- **2D**: sprites and sprite sheets, frame animation, tilemaps with an editor tile palette, 2D physics (bodies held to the XY plane on the same solver), an orthographic follow camera, platformer and top-down movers, built-in pixel art drawn in code.
- **Game shell**: title menu, how to play, pause, end screen and local high scores, so a prototype feels like a game.
- **Text to Game**: describe a game ("a fox collects glowing berries in a misty forest before nightfall, avoid wolves") and get a playable project you can then edit. A declarative [game spec](https://megazron.github.io/zron-engine/docs/text-to-game.html) is filled in by a rule-based reader of your words that runs in your browser (free, no account, no key; it asks a few questions when something essential is unclear), validated against a closed schema, and built from a template library of genres, controls, primitive-built looks and safe behaviours. It never runs generated code, and it does not invent new kinds of games. Optionally a small open model (Qwen2.5 Instruct, Apache-2.0) can read the prompt instead, on your own GPU through WebGPU after a one-time download; its reading is checked against the prompt's words, and the [measured accuracy](docs/performance.md#text-to-game-accuracy-on-device-model) says why the offline reader stays the default.

## Example games

Six small games, each one readable file with a how-it's-made page, each with a menu, pause, high scores, touch controls and sound. Add `?bot=1` to watch a bot play.

| | game | what it shows |
| --- | --- | --- |
| [play](https://megazron.github.io/zron-engine/examples/explore/) | **Courtyard Lights** | 3D exploration: third-person robot, physics props, spatial audio |
| [play](https://megazron.github.io/zron-engine/examples/platformer/) | **Pixel Run** | 2D platformer: tilemap, sprite animation, stomping, checkpoints |
| [play](https://megazron.github.io/zron-engine/examples/arena/) | **Bug Swarm** | 2D top-down arena survival: waves, pooling, power-ups |
| [play](https://megazron.github.io/zron-engine/examples/topple/) | **Topple** | 2D physics puzzle: stacked rigid bodies, drag to fling |
| [play](https://megazron.github.io/zron-engine/examples/racer/) | **Neon Laps** | 3D kart racing, three laps, built from a game spec |
| [play](https://megazron.github.io/zron-engine/examples/generated/) | **Fox and the Berries** | made with Text to Game: one prompt, three refinements |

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
| `examples/` | the six example games, each with a how-it's-made README |
| `docs/` | guides (Markdown, turned into the docs site at build) |
| `brand/` | logo, mark, favicon and colours |

## How close is it to a big commercial engine?

Not close yet, and I would rather say so plainly. [The feature map](https://megazron.github.io/zron-engine/docs/parity.html) lists every area as done, partial or planned, with what is missing. In short: the runtime (ECS, rendering, physics, animation, audio, input, assets, saves, scripting) and web builds are solid; the editor has the basics (with single-scene projects, collapsible rather than dockable panels, and multi-selection without box select); 2D is new; navmesh, particles, terrain, a material editor, a UI layout system, LODs, a profiler panel and a plugin API are still to come.

## Roadmap

In order: navmesh and pathfinding, a particle system, an animation state machine, multiple scenes per project, a game UI layout system, terrain, a material editor, LODs and instancing, an import settings UI, a profiler panel, a plugin API, undo for every editor action, dockable panels. (Nested prefabs and project format migrations landed in v0.2.) Each lands in a small tagged release with a changelog entry.

## FAQ

**Is it free?** Yes, MIT. No account, no key, no payment, no telemetry. Text to Game runs in your browser.

**Does Text to Game use an AI service?** No. The default reader is rule-based and runs offline. The optional on-device model runs on your own GPU in the browser after a one-time download from the model's public page (Apache-2.0 weights); nothing you type is sent anywhere.

**Can I ship a game made with it?** Yes. A build is a folder of static files; host it anywhere (itch.io, GitHub Pages, your own server). Your game is yours.

**Is it on npm?** Not yet; it installs from this repository. Publishing needs the owner's npm account and will come with a stable API.

**Which browsers?** I test in current Chrome and Edge on Windows (and headless Chromium in CI). It needs WebGL2, which current Firefox and Safari also have, but I have not tested those yet. The on-device model needs WebGPU.

**Is any of the art AI-generated?** No. The built-in looks, textures, pixel art and music are made in code, in this repository.

## Credits and licence

Zron Engine is [MIT](LICENSE) licensed. It is built on three.js (MIT), Rapier (Apache-2.0), Draco (Apache-2.0), Basis Universal (Apache-2.0), meshoptimizer (MIT), Recast and Detour (zlib, through recast-navigation-js, MIT) and Vite (MIT).
