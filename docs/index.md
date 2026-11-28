# Zron Engine documentation

Zron Engine is a browser-first 3D game engine written in TypeScript, with a visual editor that runs in a browser tab and a small CLI. This is v0.1: the core is in place and the API may still change before 1.0.

## Start here

- [Getting started](getting-started.html): make a project with the CLI, or use the editor without installing anything.
- [The editor](editor.html): scenes, the inspector, play mode, saving and one-click builds.
- [Entities and components](ecs.html): the core model everything else uses.

## Guides

| Topic | What it covers |
| --- | --- |
| [Rendering](rendering.html) | PBR materials, environment light, shadows, tonemapping, post effects, WebGPU status |
| [Physics](physics.html) | Rigid bodies, colliders, triggers, raycasts, the character controller |
| [Animation](animation.html) | glTF clips, blend trees, IK, retargeting, the built-in robot |
| [Audio](audio.html) | Buses, spatial sound, synthesised effects |
| [Input](input.html) | Action maps for keyboard, mouse, gamepad and touch |
| [Assets](assets.html) | glTF, Draco, meshopt, KTX2, preloading and streaming |
| [Shader prewarm](prewarm.html) | Why first-draw compiles freeze games and how Zron avoids it |
| [Saves](saves.html) | Slots, versions, migrations, storage backends |
| [Scripting](scripting.html) | Scripts, props, events and hot reload |
| [Performance](performance.html) | The overlay, counters and the long-frame log |
| [CLI and deploying](cli.html) | `zron new`, `zron dev`, `zron build`, hosting the output |

## API reference

The [API reference](../api/index.html) is generated from the source with TypeDoc on every build.

## What Zron is built on

Rendering is [three.js](https://threejs.org) (MIT). Physics is [Rapier](https://rapier.rs) (Apache-2.0), loaded as WASM. The CLI uses [Vite](https://vite.dev). Zron's own code is the entity system, scenes and prefabs, the systems that tie the libraries to it, the asset and prewarm layers, saves, input, audio mixing, scripting, the performance tools, the editor and the CLI.
