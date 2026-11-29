import type * as RC from 'recast-navigation';
import type { NavGeometry } from './geometry';
import { geometryBounds } from './geometry';

/**
 * The navigation mesh, baked by Recast and queried by Detour (recast-navigation-js, MIT, compiled to
 * WebAssembly). Recast voxelises the scene, finds walkable spans, splits them into regions, traces
 * contours and builds convex polygons; Detour answers path queries with A* over those polygons and
 * runs the crowd (steering + local avoidance). The library loads on first use (~1.5 MB of JS with the
 * WASM inlined), so scenes without navigation pay nothing.
 */

type Core = typeof RC;
type Gen = typeof import('recast-navigation/generators');
let lib: { core: Core; gen: Gen } | null = null;
let loading: Promise<{ core: Core; gen: Gen }> | null = null;

/** Loads and initialises the WASM library once. */
export function loadRecast() {
  if (lib) return Promise.resolve(lib);
  loading ??= (async () => {
    const core = await import('recast-navigation');
    const gen = await import('recast-navigation/generators');
    await core.init();
    lib = { core, gen };
    return lib;
  })();
  // a failed fetch (network blip, server restart) must not stick: forget it so a later call can try again
  loading.catch(() => { loading = null; });
  return loading;
}

export const recastLoaded = () => !!lib;

export interface BakeSettings {
  agentRadius: number;
  agentHeight: number;
  maxClimb: number;
  maxSlope: number;
  cellSize: number;
  cellHeight: number;
  tileSize: number;
  minRegion: number;
}

export const defaultBakeSettings = (): BakeSettings => ({ agentRadius: 0.4, agentHeight: 1.8, maxClimb: 0.4, maxSlope: 45, cellSize: 0.2, cellHeight: 0.1, tileSize: 48, minRegion: 2 });

export interface OffMeshLink {
  start: [number, number, number];
  end: [number, number, number];
  radius: number;
  bidirectional: boolean;
  /** Arc height when agents cross (used by the system, not by Detour). */
  jumpHeight?: number;
}

export interface BakeReport {
  ok: boolean;
  error?: string;
  ms: number;
  triangles: number;
  polygons: number;
  tiles: number;
}

type V3 = { x: number; y: number; z: number };
const v = (a: ArrayLike<number>): V3 => ({ x: a[0], y: a[1], z: a[2] });

/** A baked navmesh with its tile cache (for carving obstacles), query object and links. */
export class NavMeshData {
  navMesh: RC.NavMesh | null = null;
  tileCache: RC.TileCache | null = null;
  query: RC.NavMeshQuery | null = null;
  links: OffMeshLink[] = [];
  settings: BakeSettings = defaultBakeSettings();
  report: BakeReport | null = null;
  private obstacles = new Map<number, RC.Obstacle>();
  private nextObstacle = 1;
  /** Half extents used to snap points onto the mesh. */
  halfExtents: V3 = { x: 2, y: 4, z: 2 };

  get ready() {
    return !!this.navMesh && !!this.query;
  }

  /** Bakes from world-space triangles. Requires `loadRecast()` to have finished. */
  bake(geo: NavGeometry, settings: Partial<BakeSettings> = {}, links: OffMeshLink[] = []): BakeReport {
    if (!lib) throw new Error('call loadRecast() before baking');
    const t0 = performance.now();
    this.dispose();
    const s = (this.settings = { ...defaultBakeSettings(), ...settings });
    this.links = links;
    if (!geo.indices.length) {
      this.report = { ok: false, error: 'nothing to bake: no static colliders found', ms: 0, triangles: 0, polygons: 0, tiles: 0 };
      return this.report;
    }
    const { core, gen } = lib;
    const cs = s.cellSize, ch = s.cellHeight;
    const [bmin, bmax] = geometryBounds(geo);
    // pad the bounds so link end points just outside geometry still land in a tile
    const pad = s.agentRadius * 2;
    const process = new core.TileCacheMeshProcess((params, areas, flags) => {
      for (let i = 0; i < params.polyCount(); ++i) { areas.set(i, 0); flags.set(i, 1); }
      if (links.length)
        params.setOffMeshConnections(links.map((l) => ({ startPosition: v(l.start), endPosition: v(l.end), radius: l.radius, bidirectional: l.bidirectional })));
    });
    const res = gen.generateTileCache(geo.positions, geo.indices, {
      cs, ch,
      tileSize: s.tileSize,
      walkableSlopeAngle: s.maxSlope,
      walkableHeight: Math.ceil(s.agentHeight / ch),
      walkableClimb: Math.floor(s.maxClimb / ch),
      walkableRadius: Math.ceil(s.agentRadius / cs),
      mergeRegionArea: 20,
      maxSimplificationError: 1.3,
      maxVertsPerPoly: 6,
      detailSampleDist: 6,
      detailSampleMaxError: 1,
      expectedLayersPerTile: 4,
      maxObstacles: 256,
      bounds: [[bmin[0] - pad, bmin[1] - 1, bmin[2] - pad], [bmax[0] + pad, bmax[1] + 1, bmax[2] + pad]],
      tileCacheMeshProcess: process,
    } as any);
    void s.minRegion; // tile caches merge small regions with mergeRegionArea; min area is a solo-mesh option
    const ms = performance.now() - t0;
    if (!res.success) {
      this.report = { ok: false, error: res.error, ms, triangles: geo.indices.length / 3, polygons: 0, tiles: 0 };
      return this.report;
    }
    this.navMesh = res.navMesh;
    this.tileCache = res.tileCache;
    this.query = new core.NavMeshQuery(res.navMesh);
    this.halfExtents = { x: Math.max(1, s.agentRadius * 4), y: Math.max(2, s.agentHeight * 2), z: Math.max(1, s.agentRadius * 4) };
    let polys = 0, tiles = 0;
    const max = res.navMesh.getMaxTiles();
    for (let i = 0; i < max; i++) {
      const tile = res.navMesh.getTile(i);
      const h = tile?.header();
      if (!h) continue;
      tiles++;
      polys += h.polyCount();
    }
    this.report = { ok: true, ms, triangles: geo.indices.length / 3, polygons: polys, tiles };
    return this.report;
  }

  /** Nearest point on the mesh (null when nothing is within the search box). */
  closest(p: ArrayLike<number>): [number, number, number] | null {
    if (!this.query) return null;
    const r = this.query.findClosestPoint(v(p), { halfExtents: this.halfExtents });
    if (!r.success || !r.polyRef) return null;
    return [r.point.x, r.point.y, r.point.z];
  }

  /**
   * Shortest path (A* over polygons, then string-pulled into corner points). Both ends snap to the mesh.
   * Returns null when either end is off the mesh or no path connects them.
   */
  path(from: ArrayLike<number>, to: ArrayLike<number>): [number, number, number][] | null {
    if (!this.query) return null;
    const r = this.query.computePath(v(from), v(to), { halfExtents: this.halfExtents, maxPathPolys: 1024, maxStraightPathPoints: 256 });
    if (!r.success || !r.path.length) return null;
    const out = r.path.map((p) => [p.x, p.y, p.z] as [number, number, number]);
    // a partial path (target unreachable) ends somewhere else: report it as no path
    const end = out[out.length - 1];
    const goal = this.closest(to);
    if (goal && Math.hypot(end[0] - goal[0], end[2] - goal[2]) > Math.max(0.5, this.settings.agentRadius * 2)) return null;
    return out;
  }

  /** Path length in metres (Infinity when there is no path). */
  pathLength(from: ArrayLike<number>, to: ArrayLike<number>) {
    const p = this.path(from, to);
    if (!p) return Infinity;
    let l = 0;
    for (let i = 1; i < p.length; i++) l += Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1], p[i][2] - p[i - 1][2]);
    return l;
  }

  /** A random reachable point within `radius` of `around`. */
  randomPoint(around: ArrayLike<number>, radius: number): [number, number, number] | null {
    if (!this.query) return null;
    const r = this.query.findRandomPointAroundCircle(v(around), radius, { halfExtents: this.halfExtents });
    if (!r.success) return null;
    return [r.randomPoint.x, r.randomPoint.y, r.randomPoint.z];
  }

  /** Walks a straight line along the mesh surface; returns how far it got before a wall (0..1). */
  raycast(from: ArrayLike<number>, to: ArrayLike<number>): number {
    if (!this.query) return 0;
    const start = this.query.findClosestPoint(v(from), { halfExtents: this.halfExtents });
    if (!start.success || !start.polyRef) return 0;
    const r = this.query.raycast(start.polyRef, start.point, v(to));
    return Math.min(1, (r as any).t ?? 1);
  }

  /** Carves an obstacle (box: half extents + yaw radians; cylinder: radius, height). Returns an id. */
  addObstacle(o: { shape: 'box'; center: ArrayLike<number>; half: ArrayLike<number>; yaw: number } | { shape: 'cylinder'; base: ArrayLike<number>; radius: number; height: number }): number {
    if (!this.tileCache || !this.navMesh) return 0;
    const r = o.shape === 'box' ? this.tileCache.addBoxObstacle(v(o.center), v(o.half), o.yaw) : this.tileCache.addCylinderObstacle(v(o.base), o.radius, o.height);
    if (!r.success) return 0;
    const id = this.nextObstacle++;
    this.obstacles.set(id, r.obstacle);
    return id;
  }

  removeObstacle(id: number) {
    const o = this.obstacles.get(id);
    if (!o || !this.tileCache) return;
    this.tileCache.removeObstacle(o);
    this.obstacles.delete(id);
  }

  /** Rebuilds tiles touched by obstacle changes (a few per call). True when everything is up to date. */
  updateObstacles(): boolean {
    if (!this.tileCache || !this.navMesh) return true;
    for (let i = 0; i < 8; i++) {
      const r = this.tileCache.update(this.navMesh);
      if (r.upToDate) return true;
    }
    return false;
  }

  /** Triangles of the baked mesh for debug drawing. */
  debugTriangles(): { positions: number[]; indices: number[] } {
    if (!this.navMesh || !lib) return { positions: [], indices: [] };
    const [positions, indices] = lib.core.getNavMeshPositionsAndIndices(this.navMesh);
    return { positions, indices };
  }

  /** Makes a Detour crowd on this mesh. */
  createCrowd(maxAgents: number, maxAgentRadius: number): RC.Crowd | null {
    if (!this.navMesh || !lib) return null;
    return new lib.core.Crowd(this.navMesh, { maxAgents, maxAgentRadius });
  }

  dispose() {
    this.query?.destroy();
    this.tileCache?.destroy();
    this.navMesh?.destroy();
    this.query = null;
    this.tileCache = null;
    this.navMesh = null;
    this.obstacles.clear();
  }
}
