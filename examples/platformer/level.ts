// Pixel Run's level as text, and the test bot that plays it. Kept apart from main.ts (no three.js, no DOM) so a
// unit test can run the bot through the whole level and prove every jump on the way to the flag can be made.
//
// The bot does not guess with "jump when something is near". Each frame it simulates the hero's own movement rules
// (the Platformer2D numbers: run 7.5 m/s, jump 13.5 m/s, gravity 40, falling x1.55) a second ahead: keep running,
// a full jump, a short hop. It takes the first choice that lands on safe ground, and in the air it steers so the
// landing is safe. Spikes, holes and slimes are what "safe" means.

// # ground   = grass top   < > grass edges   S stone   B brick   P plank   ^ spikes   f flowers   b bush
// o coin   s slime   k crate (physics)   C checkpoint   F flag   @ start
export const ROWS = [
  '',
  '',
  '                                                                   o o o',
  '                                    o o o                         <=====>                                   o o o',
  '                                   <=====>                                          o   o                  <=====>',
  '                                                       o o                         SSS SSS',
  '                        o o         s                 <===>   BBBBB                                                  o o',
  '    o o o              <===>       <=====>                                             s           o o o            <===>  SS',
  '  <=======>      o                                  C                               <=====>       <=====>      C           SS',
  '               o   o                         <=========>     k      <=========>                                          F SS',
  // the spike strip sits in the open between the two low platforms (it was under the first one, cols 82-85: the
  // platform two tiles up cut every jump short, so no jump could clear four spikes there; the bot died in them),
  // and this stretch's slime waits where you drop off the high block, out from under the low platforms
  // (a slime walking at you under a two-tile ceiling cannot be jumped or stomped). The flag stands on the last
  // block: it was up on the high platform behind a stone post that left a one-tile slot under that platform, a
  // trap the hero could climb into and not get out of. The bricks over the crates are a row higher for the same
  // reason: two stacked crates under them left the hero one tile of room, and it was stuck on the crates
  '  @     b                f   s        k     #############  k k  b  ###########   s      f    ^^^    b   f  k   ###########SS  f',
  '<==============>   <================>  <====#############=========###########=============================================SS====>',
  '################   ##################  ##################################################################################SS#####',
  '################   ##################  ########################################################################################',
];

/** Slimes pace at most this far either side of where they start. */
export const SLIME_BEAT = 3;

/** Characters that are solid tiles (crates are physics bodies, handled separately). */
export const SOLID_CHARS = '#=<>SBP';

/** Movement numbers of the Platformer2D script with its default props (the hero uses the defaults). */
export const MOVE = { speed: 7.5, accel: 70, airAccel: 40, jump: 13.5, gravity: 40, fallFaster: 1.55, radius: 0.32, halfHeight: 0.2, coyote: 0.1 };
/** Body centre above the feet (capsule: radius + half height). */
export const FOOT = MOVE.radius + MOVE.halfHeight;

export interface BotSlime { x: number; y: number; dir: number; x0: number; x1: number; alive: boolean }
export interface BotWorld {
  /** Solid tile or crate at a point (level units, y up). */
  solid(x: number, y: number): boolean;
  /** Spike tile at a point. */
  spike(x: number, y: number): boolean;
  slimes: BotSlime[];
  flag: { x: number; y: number };
}
export interface BotBody { x: number; y: number; vx: number; vy: number; grounded: boolean }
/** What the bot presses this frame (same shape as Drive2D). */
export interface BotDrive { x: number; y: number; jump: boolean; held: boolean }

export interface Sim { x: number; f: number; vx: number; vy: number; g: boolean; jumping: boolean }
type Outcome = { dead: boolean; win: boolean; landed: boolean; x: number; t: number };

const DT = 1 / 60;
const approach = (v: number, to: number, d: number) => (v < to ? Math.min(to, v + d) : Math.max(to, v - d));

/** One fixed step of the hero (feet position f), the same rules as Platformer2D with a box for the capsule. */
export function step(w: BotWorld, s: Sim, dir: number, jump: boolean, held: boolean) {
  const M = MOVE, r = M.radius - 0.04;
  s.vx = approach(s.vx, dir * M.speed, (s.g ? M.accel : M.airAccel) * DT);
  if (jump && s.g) { s.vy = M.jump; s.jumping = true; s.g = false; }
  if (s.jumping && !held && s.vy > 0) { s.vy *= 0.5; s.jumping = false; }
  if (s.vy <= 0) s.jumping = false;
  s.vy -= (s.vy < 0 ? M.gravity * M.fallFaster : M.gravity) * DT;
  s.vy = Math.max(s.vy, -30);
  // across: stopped by anything between knee and head
  const nx = s.x + s.vx * DT, edge = nx + Math.sign(s.vx) * r;
  if (s.vx !== 0 && [0.2, 0.55, 2 * FOOT - 0.02].some((h) => w.solid(edge, s.f + h))) s.vx = 0;
  else s.x = nx;
  // up and down
  const nf = s.f + s.vy * DT;
  const under = (y: number) => w.solid(s.x - r, y) || w.solid(s.x + r, y) || w.solid(s.x, y);
  if (s.vy <= 0) {
    const top = Math.floor(s.f + 1e-6);
    if (nf <= top && under(top - 0.01)) { s.f = top; s.vy = 0; s.g = true; }
    else { s.f = nf; s.g = false; }
  } else {
    if (under(nf + 2 * FOOT)) { s.vy = 0; s.jumping = false; }
    else s.f = nf;
  }
}

/** Is the hero hurt at this point, time t from now (spikes under the feet, a fall, a slime that is not stomped)? */
function hurtAt(w: BotWorld, s: Sim, t: number): boolean {
  if (w.spike(s.x, s.f + 0.02)) return true;
  if (s.f + FOOT < -3) return true;
  for (const sl of w.slimes) {
    if (!sl.alive) continue;
    // where the slime will be: it walks 1.6 m/s and turns at the ends of its patrol
    const span = sl.x1 - sl.x0;
    let p = sl.x - sl.x0 + sl.dir * 1.6 * t;
    if (span > 0) { p = ((p % (2 * span)) + 2 * span) % (2 * span); if (p > span) p = 2 * span - p; }
    const dx = sl.x0 + p - s.x, dy = s.f + FOOT - 0.4 - sl.y;
    if (Math.abs(dx) < 0.85 && dy > -0.6 && dy < 0.9 && !(s.vy < -1 && dy > 0.05)) return true;
  }
  return false;
}

/** Body state for a plan to start from. */
const fromBody = (b: BotBody, held: boolean): Sim => ({ x: b.x, f: b.y - FOOT, vx: b.vx, vy: b.vy, g: b.grounded, jumping: !b.grounded && b.vy > 0 && held });

/**
 * Runs one plan from a state: run right for `delay` seconds, then jump (full or short hop, or not at all), then in
 * the air hold `airDir`; it ends a moment after the landing (braking: a landing only counts if the hero can stand
 * there) or at `horizon`. Returns where it ended, alive or not, and the end state for the next plan.
 */
function plan(w: BotWorld, s0: Sim, t0: number, delay: number, kind: 'none' | 'full' | 'hop', airDir: number, horizon: number) {
  const s: Sim = { ...s0 };
  let t = 0, jumped = kind === 'none', airborne = !s.g, landedAt = -1;
  while (t < horizon) {
    const go = !jumped && t >= delay - 1e-6 && s.g;
    if (go) jumped = true;
    const dir = landedAt >= 0 ? 0 : s.g ? 1 : airDir;
    step(w, s, dir, go, kind === 'full' ? go || s.jumping : kind === 'none' ? s.jumping : false);
    t += DT;
    if (hurtAt(w, s, t0 + t)) return { dead: true, win: false, s, t };
    if (Math.abs(w.flag.x - s.x) < 1 && Math.abs(w.flag.y - (s.f + FOOT)) < 2) return { dead: false, win: true, s, t };
    if (!s.g) airborne = true;
    if (airborne && jumped && s.g && landedAt < 0) landedAt = t;
    if (landedAt >= 0 && t - landedAt > 0.1) break;
  }
  // a jump that never came down inside the horizon is not a plan
  if (kind !== 'none' && landedAt < 0) return { dead: true, win: false, s, t };
  return { dead: false, win: false, s, t };
}

const DELAYS = [0, 0.05, 0.1, 0.15, 0.2, 0.3, 0.45, 0.6];
const KINDS = ['full', 'hop'] as const;
const WIN = 1e6;

/** How far right the hero can get safely from a state with one more plan (the second step of the look-ahead). */
function reach(w: BotWorld, s: Sim, t0: number): number {
  let best = -Infinity;
  const r = plan(w, s, t0, 0, 'none', 1, 0.7);
  if (r.win) return WIN;
  if (!r.dead) best = r.s.x;
  for (const k of KINDS)
    for (const dl of [0, 0.15, 0.3, 0.5]) {
      const o = plan(w, s, t0, dl, k, 1, 1.8);
      if (o.win) return WIN;
      if (!o.dead && o.s.g) best = Math.max(best, o.s.x);
    }
  return best;
}

/** Value of a first plan: the furthest safe x after it and one more (a dead end scores below every way on). */
function value(w: BotWorld, o: ReturnType<typeof plan>, t0: number): number {
  if (o.dead) return -Infinity;
  if (o.win) return WIN;
  const r = o.s.g ? reach(w, o.s, t0 + o.t) : -Infinity;
  return r > -Infinity ? r : o.s.x - 1000;
}

/**
 * The bot's choice for this frame. `mem` keeps whether the current jump is held and the stuck timer (pass the
 * same object every frame). Returns a word for logs.
 */
export function botChoose(w: BotWorld, b0: BotBody, d: BotDrive, mem: { held: boolean; stuckX: number; stuckT: number; back: number; px?: number }, dt: number) {
  d.y = 0;
  // plan from the speed it really moves at: a character body pressed against a wall still reports the speed it
  // wants (the bot then waited at a step for ever, sure it was about to arrive)
  const vx = mem.px === undefined ? b0.vx : Math.abs(b0.x - mem.px) / dt < Math.abs(b0.vx) - 1 ? (b0.x - mem.px) / dt : b0.vx;
  mem.px = b0.x;
  const b: BotBody = { ...b0, vx };
  // stuck means not moving at all (backing off for a run-up is moving)
  if (Math.abs(b.x - mem.stuckX) > 0.3) { mem.stuckX = b.x; mem.stuckT = 0; } else mem.stuckT += dt;
  if (b.grounded) {
    mem.held = false;
    if (mem.back > 0) { mem.back -= dt; d.x = -1; d.jump = false; d.held = false; return 'back'; }
    const s = fromBody(b, false);
    // the common case: running on is safe for a while
    const run = plan(w, s, 0, 0, 'none', 1, 0.7);
    if (run.win || (!run.dead && run.s.x - b.x > 0.5 && mem.stuckT < 0.8 && reach(w, run.s, run.t) > run.s.x - 0.5)) { d.x = 1; d.jump = false; d.held = false; return 'run'; }
    // otherwise look two plans ahead: run on (a later take-off) or jump now, full or a hop
    let best = -Infinity, pick: { delay: number; kind: 'none' | 'full' | 'hop' } = { delay: 0, kind: 'none' };
    // not getting anywhere: only take-offs from here count (waiting is what got it stuck)
    for (const k of KINDS)
      for (const dl of mem.stuckT > 0.8 ? [0] : DELAYS) {
        const v = value(w, plan(w, s, 0, dl, k, 1, 1.8 + dl), 0);
        // prefer waiting when it is as good: a later take-off keeps more choices open
        if (v > best + 0.3 || (v > best - 0.3 && dl > 0 && pick.delay === 0 && v > -Infinity && mem.stuckT < 0.25)) { if (v > best) best = v; pick = { delay: dl, kind: k }; }
      }
    if (best > -500 || best === WIN) {
      if (pick.delay > 0) { d.x = 1; d.jump = false; d.held = false; return 'wait'; }
      d.x = 1; d.jump = true; d.held = mem.held = pick.kind === 'full'; return pick.kind === 'full' ? 'jump' : 'hop';
    }
    if (mem.stuckT > 2.5) { d.x = 1; d.jump = true; d.held = mem.held = true; mem.stuckT = 0; return 'force'; }
    // no way on from here: back off for a run-up
    mem.back = 0.35; d.x = -1; d.jump = false; d.held = false; return 'back';
  }
  // in the air: keep a full jump held through the rise, and steer for the landing with the best way on
  d.jump = false;
  d.held = mem.held && b.vy > 0;
  const s = fromBody(b, d.held);
  let best = -Infinity, dirBest = 1;
  for (const dir of [1, 0, -1]) {
    const pl = plan(w, s, 0, 0, 'none', dir, 1.6);
    const v = value(w, pl, 0);
    if (v > best + 0.2) { best = v; dirBest = dir; }
  }
  d.x = dirBest;
  return best > -Infinity ? 'air' + dirBest : 'air!';
}
