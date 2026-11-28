# Getting started

There are two ways in. Use the editor if you want to build a scene by hand and download a finished web build; use the CLI if you want a code project with hot reload.

## Option 1: the editor, nothing to install

Open the [editor](../editor/index.html). It starts with a small scene that already has a playable character.

1. Press **Play** (or Ctrl+P). Click the view to capture the mouse, move with WASD, jump with Space. Press **Esc** to stop: the scene goes back to how it was.
2. Use **Add** to put in shapes, lights and cameras. Drag a `.glb` file onto the view to import a model.
3. Select something and change it in the inspector. Ctrl+Z undoes.
4. **Project > Save** keeps the project in this browser. **Export project file** downloads it as one `.zron.json` file.
5. **Build** downloads a zip with your game as static files. Unzip it and upload the folder to any static host.

## Option 2: a code project with the CLI

You need Node.js 20 or newer. The engine is not on npm yet, so it installs from GitHub:

```sh
npx github:megazron/zron-engine new my-game
cd my-game
npm install
npx zron dev
```

Open the address it prints. Edit `src/scripts/hover.ts` while it runs: the orb picks up the change without the page reloading.

When you are ready to publish:

```sh
npx zron build
```

The `dist/` folder is the whole game. See [CLI and deploying](cli.html).

## The smallest game

```ts
import * as Z from 'zron-engine';

const app = await Z.createApp({ canvas: document.querySelector('canvas')! });
const w = app.world;

const sun = w.create('Sun');
w.add(sun, Z.Transform, { position: [5, 10, 5], rotation: [-50, 40, 0] });
w.add(sun, Z.Light, { type: 'directional', intensity: 3, castShadow: true });

const floor = w.create('Floor');
w.add(floor, Z.Transform, { scale: [20, 1, 20] });
w.add(floor, Z.MeshRenderer, { shape: 'plane' });
w.add(floor, Z.Collider, { shape: 'box', size: [20, 0.2, 20], offset: [0, -0.1, 0] });

const crate = w.create('Crate');
w.add(crate, Z.Transform, { position: [0, 4, 0] });
w.add(crate, Z.MeshRenderer, { shape: 'box', color: '#d08b4a' });
w.add(crate, Z.RigidBody, { type: 'dynamic' });
w.add(crate, Z.Collider, {});

await app.prewarm();   // compile shaders now, not mid-game
app.start();
```

`createApp` sets up the renderer, physics, audio, input, scripts and the frame loop. Everything in the scene is an entity with components.

## Next

- [Entities and components](ecs.html)
- [Scripting](scripting.html)
- The two samples in the repo, `samples/courtyard/main.ts` and `samples/vault/main.ts`, are complete small games.
