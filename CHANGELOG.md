# Changelog

## 0.2.1 (unreleased)

### Changed
- A new logo: a browser tab whose top strip is the Z's top stroke (drawn in code, with mono, inverted, favicon, avatar, social preview and an animated reveal in `brand/`). The site and README now lead with what the engine is for: web games that play in any browser, with no API keys and no accounts, running on your machine.
- Night in Text to Game levels ends brighter (exposure 1.1, a brighter moon and sky), so a night game can be played. The particles sample's spark fountain sprays all the time instead of in bursts.

### Measured
- Text to Game, 20 new held-out prompts read with the network switched off (docs/performance.md): the on-device model with the check got 74 of 77 checks (17 of 20 prompts fully right), the offline reader alone 72 of 77 (15 of 20). The misses are listed and were not tuned on.

### Fixed
- Text to Game offline: the navigation library is a lazy chunk, so a game with chasing enemies built after the connection dropped could not fetch it (seen in an offline GPU take). The editor now fetches it once it is up.
- Particles: velocity-aligned particles (the spark fountain, rain, the explosion's sparks) were drawn mirrored, so every quad faced away from the camera and was culled. They show now; the parity smoke counts the spark fountain's pixels.
- Pixel Run: the spike strip sat under a platform two tiles up, so no jump over it could clear it; the flag sat behind a stone post that left a one-tile slot the hero could climb into and not leave; two stacked crates under the bricks did the same. The level is fixed, slimes pace a short beat, and the test bot plans its jumps by simulating the hero's own moves. A unit test plays it to the flag in those rules, and the examples smoke now needs a win in the real engine.
- Text to Game, wolves and other hunters: they tire after 7 s of running you down and the pack backs off for a few seconds after a catch (they used to wait at the respawn). The bot no longer lets a far pickup drown out a near wolf, runs when chased and leaves a pickup a wolf stands over for later. Measured over 8 layouts each: the fox games went from 8 of 24 bot wins to 24 of 24; standing still in a survive game still loses.
- Text to Game reader: holding out for a set time ("defends a tower for 2 minutes", "protect the village until dawn", "hold off the horde for 90 seconds") is a survive goal, in the offline reader and in the check on the on-device model's reading. A number belongs to the next noun only ("a tower from goblins" made one goblin); "fights", "zaps", "defeats" count as fighting words.

## 0.2.0 (2026-11-30)

### Fixed (found by watching GPU recordings, 2026-11-30)
- Text to Game: the optional on-device model's reading is checked against the prompt's own words (measured 34 of 43 checks before, 24 of 25 on six new prompts after; see docs/performance.md). Offline reader: "where two dragons", "a cave with spikes and bats", "zombies keep coming", "dragons guard the chest", "no other enemies" read correctly.
- Game rules: "Caught!" when out of lives (not "Night fell"); 2.5 s of grace when play starts; the title card names the real pickup count; survive games' hunters see 45 m.
- Editor: Add > Terrain sinks the new hills to the existing ground; the toolbar fits a 1280 px window; the material editor is opaque and below the toolbar; the F3 panel and the PLAYING label no longer cover the toolbar or the hierarchy; `?new` opens the Starter scene.
- LODs: a level is never bigger than the one before. Materials: the Hologram starter no longer blooms into a white blob. Weather: mist is the fog alone (the puff sprites read as grey blobs).
- Examples: Courtyard Lights with `?autostart` really starts; Pixel Run's bot jumps crates; the explosion preset no longer flashes the frame white.

### Known problems
- Particles sample: the spark fountain and rain stations look empty on a real GPU (cause not found yet).
- The built-in test bot dies in Pixel Run's ground spikes and loses to chasing wolves; it is a test helper, not an opponent.

### Added
- **Navigation and AI.** Navmesh baking from the scene's static colliders (Recast through recast-navigation-js, MIT, WASM loaded on first use), tiled with a tile cache; A* path queries (`app.nav.path`, `closest`, `randomPoint`); `NavAgent` crowd agents with steering, separation and avoidance; `NavObstacle` carving that follows moving entities; `NavLink` jumps and drops with an arc; `NavBrain` behaviours patrol, wander, chase, flee and guard (sight range, field of view, line of sight, memory); debug drawing; a Navigation window (bake, settings, path tester, quick-add); `steer()` for script movers. Text to Game enemies now route along the mesh. Sample: AI and navigation.
- **Particle system.** `ParticleEmitter` with shapes, rate, bursts, over-life curves and gradients, forces (gravity, drag, wind, noise, attract, vortex), plane and collider collisions, sub-emitters, trails, soft particles, texture sheet animation, prewarm; one instanced draw per emitter; procedural sprites; presets fire, smoke, sparks, rain, magic, explosion, embers; `spawnEffect`, `burstEffect`, `warmEffect`. A Particles window with curve and gradient editors that previews in edit mode. Sample: Particles.
- **Animation graphs.** `AnimGraph` component: layered state machines with float, int, bool and trigger parameters; transitions with conditions, exit times, cross-fades, offsets, interruption and any-state; 1D and 2D blend trees (phase-synced); override layers with bone masks and additive layers; clip events; root motion; two-bone IK targets; `locomotionGraph` from a model's clips. An Animator window with a node graph, live state display and parameter controls. Sample: Character animation.
- **Terrain** (`Terrain` component, editor terrain tool, Add > World > Terrain): heightmap terrain drawn as one GPU-displaced quadtree draw with skirts; sculpt brushes (raise, lower, smooth, flatten, noise); up to 8 splat layers with height blending, anti-tiling, triplanar layers and an auto-cliff layer; holes; foliage and tree painting (pine, broadleaf, dead tree, bush, rock, grass, flower, all procedural) drawn with GPU instancing, LODs, far impostors and wind; Rapier heightfield collider (triangle mesh when there are holes); 16-bit PNG and RAW heightmap import and export; `navGeometry` for navmesh builders. Sample: The Valley.
- **Material editor** (toolbar Materials): node graphs (inputs, textures, maths, noise, UV operations, time, fresnel, normal from height, normal blend, colour ramp, PBR output, unlit output, vertex offset) compiled to GLSL inside three.js's standard material, live preview, exposed parameters, material instances with per-entity overrides that share one shader program (`GraphMaterial`, `MaterialLibrary`). Starter library: stylised water, lava, glass, foliage, dissolve, hologram, toon ramp, painterly. Sample: Material Gallery.
- **LODs, instancing and culling**: `LODGroup` generates LOD meshes with meshoptimizer (MIT) and switches by screen size with a dithered cross-fade; `Batched` draws repeated static meshes as GPU instances; `InstanceField` for huge counts without entities (cells culled by frustum and distance, per-instance LOD on the GPU, impostors, wind); optional CPU occlusion culling (`CullingSettings`, `Occluder`, terrains occlude); LOD, instancing and occlusion counters in the F3 overlay; editor LOD panel. Sample: Fifty Thousand (50 000 trees and rocks).
- **Text to Game.** Describe a game, get a playable, editable project. A versioned game spec (`schema/game-spec.schema.json`) with closed lists; `validateSpec` repairs any input; `buildGame` turns a spec into ordinary scene JSON. Offline rule-based generator (free, deterministic, runs in the browser, no account or key) with clarifying multiple-choice questions when the prompt leaves essentials open. Refine as a diff with undo. Editor panel (toolbar **Text to Game**, Alt+G), `zron gen` on the CLI, a live offline demo on the site, docs page.
- Built-in procedural **looks** (`Look` component): 27 creatures and characters, 5 vehicles, pickups, props, goals, hazards; merged vertex-coloured meshes; procedural animation from movement. Shown in edit mode.
- Procedural textures through `proc:` URLs (grass, sand, snow, rock, tiles, metal, planks...).
- Controllers: first-person, top-down, side-scroller, vehicle (third-person existed).
- Game scripts: GameRules (goals, timer, lives, score, HUD, title and end cards, light over time, spawners), Collectible, Enemy (idle, wander, patrol, chase, flee, shoot, guard), Npc, Hazard, Goal, Checkpoint, Projectile, Weather. Generated background music.
- A simple bot (`gameState(world).autopilot`) used by tests and recordings to check levels can be finished.
- Player page: `?gen=`, `?bot=1`, `?autostart=1`.
- **2D.** `Sprite` (images and sheets, pivot, flip, order, crisp pixels, glow), `SpriteAnimator` (named frame ranges), `Tilemap` (one draw call per map, solid cells merged into few colliders, `tilesFromText`), `Camera2D` (orthographic, follow with dead zone, look-ahead, bounds, pixel snap), 2D bodies (`RigidBody.plane2d`), movers `Platformer2D` (coyote time, jump buffer, variable jump) and `TopDown2D`, built-in pixel art (six tilesets, sixteen sprite sheets, drawn in code). Editor: 2D view, tile palette with paint, erase and resize.
- **GameShell**: title menu, how to play, pause, HUD chips, end screen, local high scores.
- **Example games** in `examples/`: Courtyard Lights (3D exploration), Pixel Run (2D platformer), Bug Swarm (top-down arena), Topple (2D physics puzzle), Neon Laps (3-lap kart race), Fox and the Berries (made with Text to Game), each with a how-it's-made page.
- Text to Game reads more than single words: negation ("no wolves", "without enemies"), friend or foe from the words around a creature ("a friendly dragon", "hungry wolves roam"), quantities in words ("twenty-five", "half a dozen", "3 to 5"), and relations ("skeletons guard the gems" places them by the gems). New spec fields `entities[].near` and `rules.laps`.
- Optional **on-device model** for Text to Game: WebLLM runs Qwen2.5 Instruct (1.5B or 0.5B, Apache-2.0) on the GPU through WebGPU, after a one-time download from the model's public page. Its answer is grammar-constrained to a short intent form, which the deterministic builder turns into a spec. Without WebGPU, or before the download, the offline reader is used.
- Editor: multi-selection (Shift or Ctrl click in the view or hierarchy; the gizmo moves, rotates and scales the whole group; duplicate and delete act on all of it), autosave every 20 seconds while there are unsaved edits.
- Versioned project format with migrations (`migrateProject`): older files are brought up to date when opened or imported, newer ones are refused with a message. Projects now record the engine version that saved them.
- **Nested prefabs**: prefabs inside a prefab are stored as references with their root overrides; `updatePrefabInstances(world, name)` rebuilds every instance after a prefab changes, nested ones included.
- Race laps in `GameRules`; `hostUi` lets a host page show the menus instead of the rule's own cards. New synth sounds: hit, zap, boom, bounce, lose, select.

- Docs search: every docs page has a search box (press `/`); the index is built from the Markdown with the docs, matched in the page.
- Side view games: landing on a walking enemy from above defeats it and bounces the player.

### Fixed
- A game loaded into the same world after another one inherited its state: the side-view layout, the room grid and the bot's memory of skipped targets carried over, so after a side-scroller every later game was played on one axis (the bot won the first game and collected nothing after it). Each game now starts clean (`resetGameState`, `resetBot`).
- The bot turned away from stair steps as if they were walls; it now walks up them.
- Side view: walking enemies that chased the player walked off their platform into the air; they now stay on their own platform or stretch of ground.
- Topple: an orb knocked down to the floor still counted as standing.
- Pixel Run: two platforms hung low over gaps, so a jump hit the platform and fell short; moved.
- Bug Swarm: sprites were small for the screen; enlarged with matching hit sizes.

### Changed
- The bot walks straight along its steering direction and slows down near what it is heading for (it used to circle small pickups). Shooting enemies wait a few seconds before their first shot and fire less often.
- New look for the editor, site and docs: near-black, frosted-glass panels floating over a full-window viewport, one green accent, visible keyboard focus. Optional light theme. Panels collapse (Alt+1, Alt+2, Alt+3).
- The Vault sample: the jump pad moved to the foot of the upper deck (a straight-up launch from the corridor landed back on the pad and the recording bot looped) and glows less (it washed the screen green with bloom).

## v0.1 (2026-11-29)
First public version: runtime (ECS, rendering, physics, animation, audio, input, assets, prewarm, saves, scripting, perf tools), browser editor, CLI, two samples, site and docs.
