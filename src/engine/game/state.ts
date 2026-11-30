import * as THREE from 'three';
import type { Entity, World } from '../ecs/world';
import type { CharacterBody, Physics } from '../physics/physics';

/** What a player controller tells the game rules about itself. */
export interface PlayerHandle {
  entity: Entity;
  body: CharacterBody;
  /** Where to put the player after a hit or a fall. */
  spawn: THREE.Vector3;
  /** Camera yaw in radians (for the HUD compass). */
  yaw(): number;
}

/** Per-world game state shared by the built-in game scripts (service name `game`). */
export interface GameState {
  player: PlayerHandle | null;
  /** Multipliers set by powerups. */
  speedMul: number;
  jumpMul: number;
  /** False until the title card is dismissed (and after the game ends): controllers ignore input then. */
  playing: boolean;
  /** When true, a simple bot drives the player towards the objectives (tests, demos, recordings). */
  autopilot: boolean;
  /** Seconds left of invulnerability after a hit. */
  safe: number;
  /** World positions the compass and the bot head for, best first. */
  objectives: THREE.Vector3[];
  /** Enemy positions the bot keeps away from. */
  threats: THREE.Vector3[];
  /** Hazard positions near the player (the bot steers round or jumps over them). */
  hazards: THREE.Vector3[];
  /** Room grid of a `rooms` layout, so the bot can go through doorways. */
  rooms?: { n: number; R: number } | null;
  /** 'side' worlds are played on the X axis only. */
  layout: 'open' | 'side';
}

export function gameState(world: World): GameState {
  let g = world.services.get('game') as GameState | undefined;
  if (!g) {
    g = { player: null, speedMul: 1, jumpMul: 1, playing: true, autopilot: false, safe: 0, objectives: [], threats: [], hazards: [], layout: 'open' };
    world.services.set('game', g);
  }
  return g;
}

export const SPEED_TABLE = { slow: { walk: 3.0, run: 4.6 }, normal: { walk: 4.2, run: 6.6 }, fast: { walk: 5.4, run: 8.2 } };

interface BotMemory {
  /** Where the target was last step (a running animal is chased flat out, not approached slowly). */
  prevTarget?: THREE.Vector3;
  last: THREE.Vector3; stuck: number; side: number; t: number; jumpT: number;
  /** Progress towards the current target: best distance so far and how long since it improved. */
  key: string; best: number; noGain: number; fails: number;
  /** A short sidestep after getting stuck. */
  detour: THREE.Vector3 | null; detourT: number;
  /** Targets given up on for a while (seen as unreachable), by rounded position, until world time. */
  skip: Map<string, number>; clock: number;
}
const bots = new WeakMap<object, BotMemory>();

/**
 * True when what the low ray hit is a stair step the character can walk up: the floor just ahead is
 * a little higher than the feet (not a wall), so the bot keeps going instead of turning away.
 */
function isStep(physics: Physics, pos: THREE.Vector3, dir: THREE.Vector3, exclude: Entity): boolean {
  const feet = pos.y - 0.95;
  for (const ahead of [0.5, 0.9]) {
    const from = new THREE.Vector3(pos.x + dir.x * ahead, feet + 1.2, pos.z + dir.z * ahead);
    const down = physics.raycast(from, new THREE.Vector3(0, -1, 0), 1.6, exclude);
    if (!down) return false;
    const rise = from.y - down.distance - feet;
    if (rise > 0.5) return false;
  }
  return true;
}

/** Forgets what the bot learnt (stuck spots, skipped targets): call when a new game starts. */
export function resetBot(g: GameState) { bots.delete(g); }

/**
 * Clears everything one game leaves in the per-world state, so the next game loaded into the same world
 * starts clean (layout, room grid, objectives, the bot's memory of skipped targets, powerups).
 */
export function resetGameState(world: World) {
  const g = gameState(world);
  bots.delete(g);
  g.speedMul = 1; g.jumpMul = 1; g.safe = 0;
  g.objectives = []; g.threats = []; g.hazards = [];
  g.rooms = null;
  g.layout = 'open';
}

/**
 * The bot: given the player's position, a world-space direction (xz, unit) to walk, whether to jump, and
 * whether to run. It heads for the nearest objective, steers round obstacles it can see with a ray, keeps
 * away from close threats when there is nothing to collect, and jumps when stuck or when the floor ahead
 * ends (side-scrolling worlds). It is deliberately simple: good enough to prove a level can be finished.
 */
export function botSteer(world: World, g: GameState, pos: THREE.Vector3, dt: number, exclude: Entity): { dir: THREE.Vector3; jump: boolean; run: boolean; speed: number } {
  const physics = world.services.get('physics') as Physics | undefined;
  let m = bots.get(g);
  if (!m) { m = { last: pos.clone(), stuck: 0, side: 1, t: 0, jumpT: 0, key: '', best: Infinity, noGain: 0, fails: 0, detour: null, detourT: 0, skip: new Map(), clock: 0 }; bots.set(g, m); }
  m.clock += dt;
  m.t += dt;
  m.jumpT -= dt;
  const keyOf = (v: THREE.Vector3) => `${Math.round(v.x)},${Math.round(v.y)},${Math.round(v.z)}`;
  for (const [k, until] of m.skip) if (until < m.clock) m.skip.delete(k);
  let target = g.objectives.find((o) => !m!.skip.has(keyOf(o))) ?? g.objectives[0];
  // no progress for a while: sidestep, and after a few tries give the target up for twenty seconds
  if (target) {
    const k = keyOf(target), d = Math.hypot(target.x - pos.x, target.z - pos.z) + (g.layout === 'side' ? Math.abs(target.y - pos.y) : 0);
    if (k !== m.key) { m.key = k; m.best = d; m.noGain = 0; m.fails = 0; }
    if (d < m.best - 0.5) { m.best = d; m.noGain = 0; } else m.noGain += dt;
    if (m.noGain > 2.5) {
      m.noGain = 0; m.fails++; m.side = -m.side;
      if (m.fails >= 4) { m.skip.set(k, m.clock + 20); m.key = ''; }
      else if (g.layout !== 'side') {
        const to = new THREE.Vector3(target.x - pos.x, 0, target.z - pos.z).normalize();
        m.detour = pos.clone().addScaledVector(new THREE.Vector3(-to.z, 0, to.x), m.side * (3 + m.fails * 2)).addScaledVector(to, -1.5);
        m.detourT = 1.4 + m.fails * 0.4;
      }
    }
  }
  if (m.detour && m.detourT > 0) { m.detourT -= dt; target = m.detour; if (Math.hypot(m.detour.x - pos.x, m.detour.z - pos.z) < 0.8) m.detourT = 0; }
  // rooms: head for the doorway towards the target's room (every inner wall has a door in its middle)
  if (target && g.rooms) {
    const { n, R } = g.rooms, half = (n * R) / 2;
    const cell = (v: number) => Math.max(0, Math.min(n - 1, Math.floor((v + half) / R)));
    const ci = cell(pos.x), cj = cell(pos.z), ti = cell(target.x), tj = cell(target.z);
    const centre = (i: number) => -half + (i + 0.5) * R;
    if (ci !== ti) target = new THREE.Vector3(-half + (ci + (ti > ci ? 1 : 0)) * R + (ti > ci ? 1.5 : -1.5), target.y, centre(cj));
    else if (cj !== tj) target = new THREE.Vector3(centre(ci), target.y, -half + (cj + (tj > cj ? 1 : 0)) * R + (tj > cj ? 1.5 : -1.5));
    // line up with the doorway before going through it
    if ((ci !== ti && Math.abs(pos.z - centre(cj)) > 1.0) || (ci === ti && cj !== tj && Math.abs(pos.x - centre(ci)) > 1.0)) {
      const wallX = ci !== ti, door = wallX ? new THREE.Vector3(target.x - (ti > ci ? 2.5 : -2.5), target.y, centre(cj)) : new THREE.Vector3(centre(ci), target.y, target.z - (tj > cj ? 2.5 : -2.5));
      target = door;
    }
  }
  // open ground: leave a pickup that a hunter is standing over for later, if another is free
  if (target && g.layout !== 'side' && !g.rooms && !(m.detour && m.detourT > 0) && g.threats.length) {
    const guarded = (o: THREE.Vector3) => g.threats.some((t) => Math.hypot(t.x - o.x, t.z - o.z) < 3.5);
    if (guarded(target)) target = g.objectives.find((o) => !m!.skip.has(keyOf(o)) && !guarded(o)) ?? target;
  }
  const dir = new THREE.Vector3();
  if (target) dir.set(target.x - pos.x, 0, target.z - pos.z);
  else dir.set(-pos.x, 0, -pos.z); // drift back to the middle
  for (const h of g.hazards) {
    const d = new THREE.Vector3(pos.x - h.x, 0, pos.z - h.z);
    const l = d.length();
    if (g.layout !== 'side' && l < 2.6 && l > 0.01) dir.addScaledVector(d.normalize(), 2.6 - l);
  }
  let nearest = Infinity;
  if (g.layout === 'side') {
    for (const t of g.threats) {
      const d = new THREE.Vector3(pos.x - t.x, 0, pos.z - t.z);
      const l = d.length();
      nearest = Math.min(nearest, l);
      if (l < 5 && l > 0.01) dir.addScaledVector(d.normalize(), (target ? 1.2 : 3) * (5 - l));
    }
  } else {
    // open ground: the pull to the target is one unit whatever its distance (a far target used to drown out
    // every wolf), and hunters push from 7 m
    if (dir.lengthSq() > 1e-6) dir.normalize();
    for (const t of g.threats) {
      const d = new THREE.Vector3(pos.x - t.x, 0, pos.z - t.z);
      const l = d.length();
      nearest = Math.min(nearest, l);
      if (l < 7 && l > 0.01) dir.addScaledVector(d.normalize(), (target ? 0.45 : 1.2) * (7 - l));
    }
  }
  if (g.layout === 'side') { dir.z = 0; dir.x = Math.sign(dir.x || 1); }
  if (dir.lengthSq() < 0.01) dir.set(1, 0, 0);
  dir.normalize();
  let jump = false, hold = false;
  if (physics) {
    const eye = new THREE.Vector3(pos.x, pos.y - 0.4, pos.z);
    const hit = physics.raycast(eye, dir, 1.4, exclude);
    if (hit && !(target && hit.distance > eye.distanceTo(target))) {
      if (g.layout === 'side') jump = true;
      else if (!isStep(physics, pos, dir, exclude)) dir.applyAxisAngle(new THREE.Vector3(0, 1, 0), m.side * 1.2);
    }
    if (g.layout === 'side') {
      const down = new THREE.Vector3(0, -1, 0);
      const floorAt = (dx: number, depth: number) => !!physics.raycast(new THREE.Vector3(pos.x + dx, pos.y, pos.z), down, depth, exclude);
      const vy = g.player?.body.velocity.y ?? 0;
      // coming down past the edge it took off from (a long bounce off an enemy, say) with nothing ahead to land on:
      // steer back onto that platform instead of dropping into the gap, then jump again from its edge
      const turned = vy < -0.5 && !floorAt(0, 1.6) && !floorAt(dir.x * 0.8, 8) && floorAt(-dir.x * 1.2, 4);
      if (turned) dir.x = -dir.x;
      // a jump comes down on a walker of our level when it is this far ahead: nearer from a standstill (the run-up
      // speed builds in the air), further at a run
      const vx = Math.abs(g.player?.body.velocity.x ?? 0);
      const [w0, w1] = vx < 3 ? [2.2, 3.7] : [3.6, 5];
      const walkers = (dy: number) => g.threats.filter((h) => Math.abs(h.y - (pos.y - 0.9)) < dy).map((h) => (h.x - pos.x) * dir.x);
      const grounded = floorAt(0, 1.2);
      const ledge = !turned && !floorAt(dir.x * 0.9, 3.5);
      const mm = m as typeof m & { holdT?: number };
      if (ledge) {
        // jump over the gap close to the edge, so the whole arc is used for it; with a walker on the far side, wait
        // until the fall would land on it (a stomp) rather than in front of it (6 s at most)
        const far = walkers(2.5).filter((dx) => dx > 0.3 && dx < 9);
        hold = grounded && far.length > 0 && !far.some((dx) => dx >= w0 && dx <= w1);
        mm.holdT = hold ? (mm.holdT ?? 0) + dt : 0;
        if (mm.holdT > 6) hold = false;
        jump = !hold;
      } else if (!turned) {
        mm.holdT = 0;
        // a walker on open floor ahead: jump when the fall lands on it; nearer than that, back off first (a hop from
        // close by comes down on its side, which is a hit)
        for (const dx of walkers(1.2)) {
          if (dx >= w0 && dx <= w1) jump = true;
          else if (dx > -0.5 && dx < w0 && grounded) {
            if (floorAt(-dir.x * 0.9, 3.5)) { dir.x = -dir.x; jump = false; } else jump = true;
            break;
          }
        }
      }
      if (target && target.y > pos.y + 0.8 && Math.abs(target.x - pos.x) < 4) jump = true;
      // hop over hazards just ahead
      for (const h of g.hazards) { const dx = (h.x - pos.x) * dir.x; if (dx > 0.2 && dx < 2.4 && Math.abs(h.y - (pos.y - 0.9)) < 1.2) jump = true; }
    }
  }
  // stuck: nudge sideways and hop
  if (m.t > 1.2) {
    if (m.last.distanceTo(pos) < 0.5 && target && !hold) { m.stuck++; m.side = -m.side; jump = true; }
    else m.stuck = 0;
    m.last.copy(pos);
    m.t = 0;
  }
  if (m.stuck > 1 && g.layout !== 'side') dir.applyAxisAngle(new THREE.Vector3(0, 1, 0), m.side * 1.6);
  if (jump && m.jumpT > 0) jump = false;
  if (jump) m.jumpT = 0.5;
  // slow down when close, or it circles a pickup it keeps turning towards and never reaches
  const near = target && !(m.detour && m.detourT > 0) ? Math.hypot(target.x - pos.x, target.z - pos.z) : 99;
  // with a hunter close, run and do not slow down for the pickup
  const chased = g.layout !== 'side' && nearest < 8;
  // a target that runs away (pigs, chickens) is chased at full speed: slowing down near it let it get away
  const fleeing = !!(target && m.prevTarget && dt > 0 && Math.hypot(target.x - m.prevTarget.x, target.z - m.prevTarget.z) / dt > 1 && Math.hypot(target.x - m.prevTarget.x, target.z - m.prevTarget.z) < 1);
  m.prevTarget = target ? target.clone() : undefined;
  const speed = hold ? 0 : g.layout === 'side' || chased || fleeing ? 1 : near < 3.5 ? Math.max(0.3, near / 3.5) : 1;
  return { dir, jump, run: near > 3.5 || chased || fleeing, speed };
}
