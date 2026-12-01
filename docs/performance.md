# Performance

Press **F3** in any Zron game (or the editor) for the overlay:

- a frame-time graph with 16.7 ms and 33.3 ms lines, coloured by budget;
- fps, average, 95th percentile and worst frame;
- draw calls, triangles, shader programs, geometries and textures;
- the last long frames.

Note: a light added or removed mid-game changes the light count, and three.js recompiles every lit material for it. Keep lights in the scene and set their intensity to 0 instead (the built-in `Pickup` script does this).

## Long-frame log

Every frame over `perf.longFrameMs` (50 ms by default) is logged with what was marked during it:

```ts
app.perf.mark('spawned wave 3');
app.perf.longFrames;   // [{ frame, ms, marks: ['spawned wave 3', '+2 shader program(s) compiled'], calls, programs }]
```

The engine marks new shader programs itself, which makes compile hitches obvious (see [shader prewarm](prewarm.html)).

## Budgets that work on the web

- Keep draw calls in the low hundreds on laptops. Reuse materials; the built-in shapes share geometry.
- One shadow-casting directional light, centred on the player, with a 2048 map is a good default.
- AO is the most expensive post effect. Both samples take `?q=low` to turn it off.
- Prewarm before play, and preload what the first minute needs.

## Text to Game timings

Measured 2026-11-30 in Chrome 158 on Windows, laptop GPU (NVIDIA RTX A500, 4 GB), editor at 1280 x 720, a build of 2026-11-29.

| Step | Time |
|---|---|
| Offline reader: prompt to built level (the fox and berries prompt, 186 entities) | 90 ms |
| On-device model, Qwen2.5 1.5B Instruct: first download (880 MB) plus start | 52.9 s on this connection (download speed decides most of it) |
| On-device model: reading one prompt (about 960 prompt tokens, 150 to 280 output tokens) | 11.4 to 20.7 s, median 15.4 s over 11 runs |
| On-device model: generation speed | 18.5 to 20.7 tokens per second |

The first prompt after the model starts took 20.7 s and the same prompt again took 11.4 s (the first run includes GPU warm-up). The time grows with the length of the answer: short prompts ("a girl picks 12 flowers in a garden") came back in about 12 s, prompts with several roles in 16 to 19 s. The editor shows the time it took under the Generate button.

## Text to Game accuracy (on-device model)

The bench is ten prompts in `tests/data/model-bench.json`. Each prompt has a few checks (who you play, the camera,
the place, the goal, the time limit, and the things that must or must not be in the level); "make a game" is left out
of the score because it is vague on purpose.

| Reader | Checks right | Prompts fully right |
|---|---|---|
| On-device model (Qwen2.5 1.5B), as measured on 2026-11-30 | 34 of 43 (79 %) | 4 of 9 |
| Offline reader alone (the default) | 41 of 43 (95 %) | 7 of 9 |

What the model got wrong: "a girl" became a goblin, "zaps 10 bugs" became 10 crystals to collect, "survive zombies in a
ruined city" made the player a hovercraft in a dungeon with a goal to defeat, the cave platformer's 10 gems became
power-ups, and it added a 60 s timer to three prompts that never asked for one.

Since then the model's reading is checked against the prompt's own words before the level is built
(`groundIntent` in `src/engine/game/intent.ts`): wherever the offline reader recognises a word (a known noun, a
number, a place, a time, a camera), that reading wins, and the model only fills in what the reader could not place.
On the model's measured answers this catches all of the errors above (43 of 43 in `tests/unit/model-grounding.test.ts`,
using answers rebuilt from the logged run).

Measured again on the GPU on 2026-11-30 with the check in place (same laptop, same model):

| Reader | Prompts | Checks right | Prompts fully right |
|---|---|---|---|
| On-device model with the check, run 1 | the ten bench prompts | 43 of 43 | 9 of 9 |
| On-device model with the check, run 2 | the ten bench prompts | 43 of 43 | 9 of 9 |
| On-device model with the check | six new prompts it was not tuned on | 24 of 25 (96 %) | 5 of 6 |

Be careful with the first two rows: the check was written from the errors on those same ten prompts, so they say the
errors are caught, not that the model is now right in general. The six new prompts are the fairer number; the one miss
was "a wizard defends a tower from goblins for 2 minutes", read as "defeat the goblins" where I expected "survive".
Reading a prompt took 11.1 to 17.5 s (median 14.6 s, 26 runs).
The look library has no seal, snake or unicorn, so those become the nearest look (unicorn: deer) or a stand-in.

### Held-out prompts, network off (2026-12-01)

Twenty more prompts (`tests/data/model-bench-holdout.json`, set `after7`) were written and committed before I tried
any fix on them, and nothing was tuned on them afterwards. All 26 prompts in that file (these 20 plus the six above,
which did shape the "defend for a set time" fix and so no longer count as held out) were read by the model in one GPU
session in Chrome with the network switched off in DevTools after the page and the model had loaded; a fetch to the
internet from the page failed before and after the run.

| Reader | Prompts | Checks right | Prompts fully right |
|---|---|---|---|
| On-device model with the check | the 20 held-out prompts | 74 of 77 (96 %) | 17 of 20 |
| Offline reader alone (the default) | the 20 held-out prompts | 72 of 77 (94 %) | 15 of 20 |
| On-device model with the check | the six prompts above (no longer held out) | 25 of 25 | 6 of 6 |

The model's misses: "hold off the zombie horde until help arrives" made the player a zombie and put no zombies in the
level; "find the golden key in a dark cave and reach the exit door" built a den, not a door; "an explorer collects 5
relics in a desert temple" was set in a dungeon. The offline reader's misses are different ones ("a knight protects the
village gate" plays a robot, "a spaceship races" is a kart, "an astronaut survives ... for 3 minutes" is a collect
game). They are left as they are so the set stays held out. Reading one prompt took 12.1 to 17.7 s (median 15.0 s,
26 runs, 15 to 19.7 tokens per second).

