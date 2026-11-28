# Shader prewarm

WebGL compiles a material's shader program the first time it is drawn. On many GPUs and drivers that takes tens to hundreds of milliseconds, and the game stops while it happens. The classic symptom: the game is smooth until the first explosion, pickup or new light, which freezes it for a moment.

Zron's answer is to compile everything before play starts, behind the loading screen:

```ts
await app.prewarm();
app.start();
```

`prewarm` does this:

1. Builds the three.js objects for every entity and waits for models that are still loading.
2. Makes hidden and off-screen objects visible for a moment, so their programs are included.
3. Draws any **registered variants**: materials that only show up later, such as effects that spawn during play.
4. Calls three's `compileAsync`, which uses `KHR_parallel_shader_compile` where the driver supports it.
5. Renders one frame with shadows, then runs every post pass once, including disabled ones.

```ts
const sparkMaterial = new THREE.MeshStandardMaterial({ emissive: '#ffaa00', emissiveIntensity: 8 });
Z.registerWarmMaterial(sparkMaterial);   // before prewarm
```

It returns a report: programs before and after, material count, and milliseconds.

## Things that still cause compiles

Programs depend on the lights in the scene. Adding a new light, or turning shadows on for one, changes the programs of every lit material, so do that before prewarm, or keep lights in the scene and change their intensity instead of adding and removing them. The [performance overlay](performance.html) logs a "shader program(s) compiled" mark whenever a new program appears mid-game, so these are easy to find.
