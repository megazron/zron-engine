import { defineComponent } from '../ecs/component';

/**
 * Bakes a navigation mesh from the static colliders in the scene (one per scene is enough).
 * Agent sizes are in metres; the baker turns them into voxels.
 */
export const NavMeshSurface = defineComponent(
  'NavMeshSurface',
  {
    agentRadius: { kind: 'number', default: 0.4, min: 0.05, step: 0.05 },
    agentHeight: { kind: 'number', default: 1.8, min: 0.2, step: 0.1 },
    /** Highest step an agent walks up. */
    maxClimb: { kind: 'number', default: 0.4, min: 0, step: 0.05 },
    /** Steepest walkable slope, degrees. */
    maxSlope: { kind: 'number', default: 45, min: 0, max: 89, step: 1 },
    /** Voxel size across (smaller = more exact, slower to bake). */
    cellSize: { kind: 'number', default: 0.2, min: 0.05, max: 1, step: 0.05 },
    cellHeight: { kind: 'number', default: 0.1, min: 0.02, max: 1, step: 0.02 },
    /** Tile size in voxels (tiles rebuild alone when an obstacle moves). */
    tileSize: { kind: 'int', default: 48, min: 16, max: 256, step: 8 },
    /** Leave out small islands (m²). */
    minRegion: { kind: 'number', default: 2, min: 0, step: 0.5, label: 'min island (m²)' },
    /** Also bake MeshRenderer boxes and planes without colliders (decor you still want to walk on). */
    includeMeshes: { kind: 'boolean', default: false, label: 'include meshes without colliders' },
    /** Bake when play starts (off: bake from code or the Navigation panel). */
    autoBake: { kind: 'boolean', default: true },
    showDebug: { kind: 'boolean', default: false, label: 'draw navmesh in play' },
  },
  { category: 'Navigation' },
);

/** Moves along the navmesh with steering and local avoidance (Detour crowd). Set `target` or use NavBrain. */
export const NavAgent = defineComponent(
  'NavAgent',
  {
    speed: { kind: 'number', default: 3.5, min: 0, step: 0.1 },
    acceleration: { kind: 'number', default: 12, min: 0.1, step: 0.5 },
    radius: { kind: 'number', default: 0.4, min: 0.05, step: 0.05 },
    height: { kind: 'number', default: 1.8, min: 0.1, step: 0.1 },
    /** How hard agents keep apart (0 = ignore each other). */
    separation: { kind: 'number', default: 2, min: 0, step: 0.1 },
    avoidance: { kind: 'enum', default: 'high', options: ['off', 'low', 'medium', 'high'] },
    /** Height of the entity's origin above the navmesh (0 for feet at the origin). */
    baseOffset: { kind: 'number', default: 0, step: 0.05 },
    /** Turn to face the direction of travel (degrees per second, 0 = never). */
    turnSpeed: { kind: 'number', default: 540, min: 0, step: 10 },
    /** Where to go, in world space. Written by NavBrain or scripts; transient. */
    target: { kind: 'vec3', default: [0, 0, 0], transient: true, hidden: true },
    hasTarget: { kind: 'boolean', default: false, transient: true, hidden: true },
    stoppingDistance: { kind: 'number', default: 0.2, min: 0, step: 0.05 },
  },
  { category: 'Navigation' },
);

/** Cuts a hole in the navmesh where it stands (moving crates, doors). Re-carves when it moves. */
export const NavObstacle = defineComponent(
  'NavObstacle',
  {
    shape: { kind: 'enum', default: 'box', options: ['box', 'cylinder'] },
    /** Box size (scaled by the entity's scale) or cylinder [radius, height, -]. */
    size: { kind: 'vec3', default: [1, 1, 1], step: 0.1 },
    /** Re-carve when it has moved this far (m). */
    moveThreshold: { kind: 'number', default: 0.25, min: 0.01, step: 0.05 },
  },
  { category: 'Navigation' },
);

/**
 * A link between two navmesh points that are not connected by walkable ground: a jump, a drop,
 * a ladder, a gap. Agents path across it; `jumpHeight` gives the crossing an arc.
 */
export const NavLink = defineComponent(
  'NavLink',
  {
    /** Start, relative to the entity's position. */
    start: { kind: 'vec3', default: [0, 0, 0], step: 0.1 },
    end: { kind: 'vec3', default: [0, 0, 2], step: 0.1 },
    bidirectional: { kind: 'boolean', default: true },
    radius: { kind: 'number', default: 0.5, min: 0.05, step: 0.05 },
    jumpHeight: { kind: 'number', default: 0.8, min: 0, step: 0.1 },
  },
  { category: 'Navigation' },
);

export const NAV_BEHAVIOURS = ['idle', 'patrol', 'wander', 'chase', 'flee', 'guard'] as const;

/**
 * Behaviour on top of NavAgent. patrol: walk the waypoints; wander: random points around home;
 * chase: go for the target when seen, else patrol (if it has waypoints) or wander; flee: keep away
 * from the target; guard: hold home, chase intruders inside the range, then return.
 */
export const NavBrain = defineComponent(
  'NavBrain',
  {
    behaviour: { kind: 'enum', default: 'patrol', options: NAV_BEHAVIOURS },
    /** Entity name, or tag:<tag> (default the player). */
    target: { kind: 'string', default: 'tag:player' },
    /** World-space waypoints, or names of entities (patrol). */
    waypoints: { kind: 'json', default: [] },
    loop: { kind: 'enum', default: 'loop', options: ['loop', 'pingpong', 'once'] },
    /** Seconds to wait at each waypoint. */
    wait: { kind: 'number', default: 0.5, min: 0, step: 0.1 },
    sight: { kind: 'number', default: 12, min: 0, step: 0.5, label: 'sight range (m)' },
    /** Field of view, degrees (360 = all round). */
    fov: { kind: 'number', default: 140, min: 1, max: 360, step: 5 },
    /** Needs a clear line (physics ray) to see the target. */
    lineOfSight: { kind: 'boolean', default: true },
    /** Forget the target after this many seconds out of sight. */
    memory: { kind: 'number', default: 2.5, min: 0, step: 0.1 },
    /** wander radius, guard radius, flee distance (m). */
    range: { kind: 'number', default: 8, min: 0.5, step: 0.5 },
    /** Speed multiplier while chasing or fleeing. */
    runMultiplier: { kind: 'number', default: 1.5, min: 0.1, step: 0.1 },
    /** Read-only: what the brain is doing now (patrol, chase, search, return, flee, wait). */
    mode: { kind: 'string', default: '', transient: true, hidden: true },
  },
  { category: 'Navigation' },
);
