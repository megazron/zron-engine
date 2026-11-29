# Feature map

Where Zron Engine stands, area by area, against the feature areas a mature general-purpose engine covers (the list follows the areas of the big engines' public manuals; the wording, names and design here are Zron's own). Status: **done**, **partial**, **planned**, or **out of scope** (for a web-first engine). Updated with each release; if a row says done, there is code, a test and a doc page for it.

| Area | Status | Notes |
|---|---|---|
| Editor: scene view, hierarchy, inspector, gizmos, undo/redo | partial | Multi-selection (Shift or Ctrl click in the view or the hierarchy; the gizmo moves, rotates and scales the group; duplicate and delete act on all), no box select yet. Undo covers scene edits, not every action yet. Panels collapse, not dock. A 2D view for 2D scenes. |
| Play mode in the editor, scene restored on stop | done | Same tab, same renderer. |
| Projects: save, export, import | partial | IndexedDB + one-file export, autosave every 20 seconds while there are unsaved edits. Versioned project format with migrations (older files are brought up to date on open; files from a newer release are refused with a message). |
| Scenes and prefabs | partial | Scenes as JSON, prefabs with root overrides, nested prefabs (an inner prefab inside an outer one is kept as a reference; `updatePrefabInstances` pushes a changed prefab to every instance, nested ones included). No prefab editing mode in the editor yet, no multiple scenes per project, no additive scene loading. |
| Components and scripting | done | Schema-driven ECS, TypeScript/JS scripts with hot reload, built-in script library. |
| Text to Game (describe a game, get a project) | partial | Offline reader (negation, friend or foe, quantities in words, "guards the X" relations), clarifying questions, refine with undo. Optional on-device model (WebLLM, Qwen2.5 Instruct, Apache-2.0) reads prompts into a constrained form; needs WebGPU and a one-time download. It fills a spec from a template library; it does not invent new mechanics. |
| 3D physics | done | Rapier: rigid bodies, colliders, triggers, raycasts, character controller. No joints UI, no cloth. |
| 2D: sprites, sprite animation, tilemaps, 2D physics, 2D camera | partial | Sprites and sheets, frame-range animation, tilemaps with merged colliders and an editor tile palette, 2D bodies (the 3D solver held to the XY plane), orthographic follow camera, platformer and top-down movers. No sprite atlas packer, no 2D lights, no tile rules or auto-tiling yet. |
| Animation: skinned clips, blending | done | glTF clips, 1D blend trees, cross-fades, two-bone IK, retarget helper; procedural animation for built-in looks. |
| Animation state machine editor | partial | Animation graphs: layered state machines (parameters bool/float/int/trigger, transitions with conditions, exit times, cross-fades, offsets, interruption, any-state), 1D and 2D blend trees, override layers with bone masks, additive layers, clip events, root motion, two-bone IK hooks; graph editor window with live state display. No sub-state machines, no per-track mask weights, two-bone IK only. |
| Sequencing / cutscene timeline | planned | |
| Rendering: PBR, IBL, shadows, post (AO, bloom, grade) | done | WebGL2 is the full path; WebGPU draws without post. |
| Shader / material graph editor | partial | Node graph editor with live preview, about 60 node types, PBR and unlit outputs, vertex offset, parameters and material instances, 8 starter materials. Compiles to GLSL for the WebGL2 path (not WebGPU/TSL yet); no subgraphs, no custom-code node, no true refraction. |
| Lighting: baked GI, light probes | planned | Real-time lights plus IBL only. |
| Terrain: sculpt, paint, foliage | partial | Quadtree LOD terrain (one draw), 5 sculpt brushes, 8 splat layers with triplanar cliffs, holes, painted foliage with instancing, LODs, impostors and wind, heightfield collider, PNG/RAW heightmaps. No terrain streaming or multi-tile worlds, no detail-mesh collision, impostors do not relight. |
| Navigation mesh and pathfinding | partial | Recast/Detour (WASM, loaded on first use): navmesh baked from static colliders in tiles, A* path queries, crowd agents with steering and avoidance, carved moving obstacles, jump links, behaviours (patrol, wander, chase, flee, guard with sight and memory), debug drawing, Navigation window with path tester. Text to Game enemies follow the mesh. One agent size per mesh; no flying or swimming agents; links cross in a straight line with an arc. |
| Particles / VFX | partial | Instanced particle system: emitter shapes, rate, rate over distance, bursts, over-life curves (size, speed) and colour gradients, gravity, drag, wind, noise, attraction, vortex, plane and collider collisions, sub-emitters, trails, soft particles, texture sheets, prewarm; seven presets; Particles window with curve and gradient editors. CPU simulation (no GPU compute path), particles unlit, no mesh particles. Text to Game weather still uses its own point weather. |
| Audio: mixer buses, spatial audio, synth | partial | Buses, limiter, HRTF sources, generated music; no mixer UI. |
| Input: action maps, gamepad, touch | done | Keyboard, mouse, gamepad and touch through one action map. |
| In-game UI system (layout, widgets, localisation) | partial | GameShell gives menus, pause, HUD chips, end screen and local high scores. No general widget layout system or localisation. |
| Asset pipeline: glTF, Draco, meshopt, KTX2, streaming | partial | Loading and streaming done; no import settings UI or compression step in the build. |
| LODs and instancing | partial | Generated LODs (meshoptimizer) with screen-size switching and cross-fade, batching of repeated static meshes, instance fields with cell culling and impostors, optional CPU occlusion culling, counters in the overlay. No skinned-mesh LODs, no per-instance colours, no GPU occlusion queries. |
| Profiler | partial | F3 overlay: frame-time graph, draws, triangles, long-frame log naming the cause. No profiler panel. |
| Builds: web | done | One-click static zip from the editor; CLI build. |
| Builds: mobile / desktop packaging | planned | Web builds run on mobile browsers with touch; no app store packaging. |
| Plugin / extension API | planned | |
| Testing | partial | The engine has unit and browser smoke tests; no test runner for game projects yet. |
| Networking / multiplayer | planned | WebRTC / WebTransport later. |
| XR | out of scope for now | WebXR could come later. |
| Collaboration | done (via git) | Projects and scenes are plain JSON files that diff and merge in git. No cloud service. |
| Accounts, payment, cloud services | out of scope by design | Free and runs in the browser. Nothing needs an account, a key or a payment. |

Zron is not a replacement for the big engines today. This table is the honest map of the gap, and the order in which I am closing it follows what game makers use most: 2D, multi-select, multiple scenes, nested prefabs, navmesh, particles, animation state machines (those three now partial), UI, terrain, material editor, then the rest.
