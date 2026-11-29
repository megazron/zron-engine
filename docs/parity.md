# Feature map

Where Zron Engine stands, area by area, against the feature areas a mature general-purpose engine covers (the list follows the areas of the big engines' public manuals; the wording, names and design here are Zron's own). Status: **done**, **partial**, **planned**, or **out of scope** (for a web-first engine). Updated with each release; if a row says done, there is code, a test and a doc page for it.

| Area | Status | Notes |
|---|---|---|
| Editor: scene view, hierarchy, inspector, gizmos, undo/redo | partial | Single selection only; undo covers scene edits, not every action yet. Panels collapse, not dock. |
| Play mode in the editor, scene restored on stop | done | Same tab, same renderer. |
| Projects: save, export, import | partial | IndexedDB + one-file export. No versioned migrations of the project format yet; no autosave. |
| Scenes and prefabs | partial | Scenes as JSON, prefabs with root overrides. No nested prefabs, no multiple scenes per project, no additive scene loading. |
| Components and scripting | done | Schema-driven ECS, TypeScript/JS scripts with hot reload, built-in script library. |
| Text to Game (describe a game, get a project) | partial | Offline rule-based generator, clarifying questions, refine with undo. On-device language model planned. |
| 3D physics | done | Rapier: rigid bodies, colliders, triggers, raycasts, character controller. No joints UI, no cloth. |
| 2D: sprites, tilemaps, 2D physics | planned | Not in yet. Side-scrolling games currently use 3D physics on a line. |
| Animation: skinned clips, blending | done | glTF clips, 1D blend trees, cross-fades, two-bone IK, retarget helper; procedural animation for built-in looks. |
| Animation state machine editor | planned | Blend trees exist in code; no graph editor. |
| Sequencing / cutscene timeline | planned | |
| Rendering: PBR, IBL, shadows, post (AO, bloom, grade) | done | WebGL2 is the full path; WebGPU draws without post. |
| Shader / material graph editor | planned | Materials are parameter-based (standard PBR). |
| Lighting: baked GI, light probes | planned | Real-time lights plus IBL only. |
| Terrain: sculpt, paint, foliage | planned | Text-to-game levels use flat ground plus scenery. |
| Navigation mesh and pathfinding | planned | Game AI today steers with raycasts. |
| Particles / VFX | partial | Point-based weather (rain, snow, dust, embers) for built games; no particle system editor. |
| Audio: mixer buses, spatial audio, synth | partial | Buses, limiter, HRTF sources, generated music; no mixer UI. |
| Input: action maps, gamepad, touch | done | Keyboard, mouse, gamepad and touch through one action map. |
| In-game UI system (layout, widgets, localisation) | planned | Games build HUDs in DOM today; the text-to-game HUD is built in. |
| Asset pipeline: glTF, Draco, meshopt, KTX2, streaming | partial | Loading and streaming done; no import settings UI or compression step in the build. |
| LODs and instancing | planned | |
| Profiler | partial | F3 overlay: frame-time graph, draws, triangles, long-frame log naming the cause. No profiler panel. |
| Builds: web | done | One-click static zip from the editor; CLI build. |
| Builds: mobile / desktop packaging | planned | Web builds run on mobile browsers with touch; no app store packaging. |
| Plugin / extension API | planned | |
| Testing | partial | The engine has unit and browser smoke tests; no test runner for game projects yet. |
| Networking / multiplayer | planned | WebRTC / WebTransport later. |
| XR | out of scope for now | WebXR could come later. |
| Collaboration | done (via git) | Projects and scenes are plain JSON files that diff and merge in git. No cloud service. |
| Accounts, payment, cloud services | out of scope by design | Free and runs in the browser. Nothing needs an account, a key or a payment. |

Zron is not a replacement for the big engines today. This table is the honest map of the gap, and the order in which I am closing it follows what game makers use most: 2D, multi-select, multiple scenes, nested prefabs, navmesh, particles, animation state machines, UI, terrain, material editor, then the rest.
