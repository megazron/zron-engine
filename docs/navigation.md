# Navigation and AI

Zron bakes a navigation mesh from the scene's static colliders, answers path queries on it, moves agents along it with steering and local avoidance, cuts holes in it for moving obstacles, links separate areas with jumps, and has ready behaviours (patrol, wander, chase, flee, guard) on top.

The baking and the queries are [Recast and Detour](https://github.com/recastnavigation/recastnavigation) (zlib licence), compiled to WebAssembly by [recast-navigation-js](https://github.com/isaac-mason/recast-navigation-js) (MIT). The library is loaded the first time a scene uses navigation, so scenes without it download nothing extra. What Zron adds: the components, collecting geometry from colliders, the crowd system wired to transforms, obstacle carving as entities move, jump arcs over links, behaviours, the editor window, debug drawing and a path service for scripts.

## How a bake works

1. Every enabled, solid collider on a fixed body (or a collider with no body) becomes triangles in the shape the physics engine uses. Moving bodies, triggers, agents, obstacles and anything tagged `nav-ignore`, `player`, `enemy` or `pickup` are left out.
2. Recast voxelises those triangles into columns of cells (`cellSize` across, `cellHeight` up), keeps the spans an agent can stand in (enough head room, slope under `maxSlope`, steps under `maxClimb`), shrinks them by the agent radius, splits them into regions, traces region contours and turns them into convex polygons.
3. The mesh is built in tiles (`tileSize` cells square) with a tile cache, so an obstacle only rebuilds the tiles it touches.

## Components

| Component | What it does |
|---|---|
| `NavMeshSurface` | Bake settings for the scene: agent radius, height, step height, slope, cell size, tile size, whether to include plain meshes, bake on play, draw the mesh in play. |
| `NavAgent` | Moves along the mesh with Detour's crowd: speed, acceleration, radius, separation, avoidance quality, turn speed, stopping distance. Its target is set by a NavBrain or by code. |
| `NavObstacle` | A box or cylinder carved out of the mesh where the entity is. When it moves further than `moveThreshold`, the hole moves with it. |
| `NavLink` | A link between two points with no walkable ground between them (a gap, a drop, a ledge). Agents path across it; `jumpHeight` gives the crossing an arc. |
| `NavBrain` | Behaviour on top of a NavAgent (see below). |

## Baking

A scene with a `NavMeshSurface` (with bake on play on) or any `NavAgent` bakes while the loading screen shows: `app.prewarm()` waits for it. From code:

```ts
const report = await app.nav.bake();      // loads the library the first time
// { ok, polygons, tiles, triangles, ms } or { ok: false, error }
```

When colliders are added while the game runs (a new level loaded into the same world), the system bakes again once they settle.

## Path queries

```ts
const path = app.nav.path([0, 0, 0], [12, 0, 8]);   // corner points, or null when there is no way
const p = app.nav.closest([3, 5, 1]);                // nearest point on the mesh
const r = app.nav.randomPoint([0, 0, 0], 6);         // a random reachable point nearby
app.nav.mesh.pathLength(a, b);                       // metres, Infinity when unreachable
```

Paths are A* over the mesh polygons, then string-pulled into the shortest line of corners. A path that would end short of the goal (the goal is somewhere unreachable) comes back as `null`, so code can tell "far" from "impossible".

## Agents

```ts
w.add(e, Z.NavAgent, { speed: 4, radius: 0.4 });
app.nav.setDestination(e, [10, 0, -4]);
if (app.nav.arrived(e)) { /* ... */ }
```

Agents avoid each other (velocity obstacles plus separation), slow down for corners, take links, and face where they walk. Their Transform is written each frame, so models and children follow.

## Behaviours

| Behaviour | What it does |
|---|---|
| `patrol` | Walks its waypoints (`loop`, `pingpong` or `once`), waiting `wait` seconds at each. Waypoints are world points or entity names. |
| `wander` | Walks to random reachable points within `range` of where it started, pausing between. |
| `chase` | Patrols (or wanders without waypoints) until it sees the target, then runs at it. Out of sight, it goes to where it last saw the target and searches for `memory` seconds before going back. |
| `guard` | Holds its post; chases a target that comes within `range` of the post and is seen, then returns. |
| `flee` | Runs from the target when it is within `range`, choosing the reachable point that ends farthest away; wanders otherwise. |

Seeing means: within `sight`, inside the field of view `fov` around the way it faces, and (with `lineOfSight`) a physics ray from eye height reaches the target. The target is `tag:player` by default, or any entity name. `NavBrain.mode` says what it is doing right now (patrol, chase, search, return, flee, wait).

## Scripts that move things themselves

Game code that moves entities by hand can still route around walls:

```ts
const next = app.nav.steer(entity, position, goal);  // the next corner to head for, or null
```

Text to Game enemies use this: walkers head for the next corner on the mesh instead of straight at the player, and fall back to their old steering where no mesh path exists (flying enemies and 2D games do not use it). If a scene has no `NavMeshSurface`, the first call bakes the static colliders with default settings in the background.

## Editor

The **Nav** button (Alt+N) opens the Navigation window: add a surface, change its settings, **Bake**, show or hide the mesh in the view, **Test a path** (click a start and an end point in the view; the path and its length show), add an agent, a patrolling enemy, an obstacle or a jump link at the view's centre, and add waypoints to a selected brain. While playing, it lists each agent's behaviour mode and speed.

## Debug drawing

`new Z.NavDebug()` draws the mesh (filled and edges), links as arcs and each agent's current corners. The Navigation window uses it in the editor; `NavMeshSurface.showDebug` turns it on in a running game.

## Sample

[AI and navigation](../samples/ai/index.html): a walled yard with a maze, a ramp to a ledge, a raised deck reached by a jump link and a sliding gate that carves the mesh. Click to send a squad of eight; guards patrol and chase the squad leader; critters flee. Press N to see the mesh.

## Limits

- One navmesh per scene, for one agent size. Agents of very different sizes share it.
- Agents walk; they do not fly or swim. A NavLink's crossing is a straight move with an arc, not a physics jump.
- Obstacles carve boxes and cylinders, upright only (a yaw angle for boxes).
- Moving platforms are not walkable in the mesh (they are left out of the bake).
