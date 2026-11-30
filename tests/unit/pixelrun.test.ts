// Pixel Run: the test bot plays the whole level in the hero's movement rules (examples/platformer/level.ts) and
// must reach the flag without losing a life. This is what keeps every jump on the way fair: a level edit that
// puts spikes where a running jump lands, or a gap wider than a jump, fails here before anyone records it.
import { describe, expect, it } from 'vitest';
import { ROWS, SOLID_CHARS, SLIME_BEAT, FOOT, botChoose, step, type BotWorld, type BotSlime, type Sim } from '../../examples/platformer/level';

function world() {
  const H = ROWS.length;
  const at = (x: number, y: number) => { const r = H - 1 - Math.floor(y), c = Math.floor(x); return (ROWS[r] ?? '')[c] ?? ' '; };
  const crates: [number, number][] = [];
  const slimes: BotSlime[] = [];
  let flag = { x: 0, y: 0 }, start = { x: 0, y: 0 };
  ROWS.forEach((row, r) => [...row].forEach((ch, c) => {
    const x = c + 0.5, y = H - r - 0.5;
    if (ch === 'k') crates.push([x, y]);
    if (ch === 'F') flag = { x, y };
    if (ch === '@') start = { x, y };
  }));
  const tile = (x: number, y: number) => SOLID_CHARS.includes(at(x, y));
  ROWS.forEach((row, r) => [...row].forEach((ch, c) => {
    if (ch !== 's') return;
    const x = c + 0.5, y = H - r - 0.5;
    let x0 = x, x1 = x;
    while (x0 > 1 && x - x0 < SLIME_BEAT && !tile(x0 - 1, y) && tile(x0 - 1, y - 1)) x0--;
    while (x1 < 200 && x1 - x < SLIME_BEAT && !tile(x1 + 1, y) && tile(x1 + 1, y - 1)) x1++;
    slimes.push({ x, y: y - 0.15, dir: 1, x0: x0 - 0.2, x1: x1 + 0.2, alive: true });
  }));
  const w: BotWorld = {
    solid: (x, y) => tile(x, y) || crates.some(([cx, cy]) => Math.abs(cx - x) < 0.48 && Math.abs(cy - y) < 0.48),
    spike: (x, y) => at(x, y) === '^',
    slimes, flag,
  };
  return { w, start };
}

describe('Pixel Run', () => {
  it('the bot reaches the flag without losing a life', () => {
    const { w, start } = world();
    const s: Sim = { x: start.x, f: start.y - 0.5, vx: 0, vy: 0, g: true, jumping: false };
    const d = { x: 0, y: 0, jump: false, held: false };
    const mem: { held: boolean; stuckX: number; stuckT: number; back: number; px?: number } = { held: false, stuckX: s.x, stuckT: 0, back: 0 };
    let t = 0, hurt = 0, won = false, last = '';
    const log: string[] = [];
    while (t < 120 && !won) {
      // like the engine's character body, report the speed it is driving at even when a wall holds it
      const choice = botChoose(w, { x: s.x, y: s.f + FOOT, vx: s.g ? d.x * 7.5 : s.vx, vy: s.vy, grounded: s.g }, d, mem, 1 / 60);
      if (choice !== last) { log.push(`${t.toFixed(2)} x ${s.x.toFixed(1)} ${choice}`); last = choice; }
      step(w, s, d.x, d.jump, d.held);
      t += 1 / 60;
      for (const sl of w.slimes) {
        if (!sl.alive) continue;
        sl.x += sl.dir * 1.6 / 60;
        if (sl.x > sl.x1) sl.dir = -1;
        if (sl.x < sl.x0) sl.dir = 1;
        const dx = sl.x - s.x, dy = s.f + FOOT - 0.4 - sl.y;
        if (Math.abs(dx) < 0.75 && dy > -0.5 && dy < 0.8) {
          if (s.vy < -1 && dy > 0.05) { sl.alive = false; s.vy = 11; }
          else { hurt++; log.push(`${t.toFixed(2)} HURT slime at ${s.x.toFixed(1)}`); }
        }
      }
      if (w.spike(s.x, s.f + 0.02)) { hurt++; log.push(`${t.toFixed(2)} HURT spikes at ${s.x.toFixed(1)}`); break; }
      if (s.f + FOOT < -3) { hurt++; log.push(`${t.toFixed(2)} HURT fell at ${s.x.toFixed(1)}`); break; }
      if (Math.abs(w.flag.x - s.x) < 1 && Math.abs(w.flag.y - (s.f + FOOT)) < 2) won = true;
    }
    const tail = log.slice(-30).join('\n');
    expect(hurt, tail).toBe(0);
    expect(won, tail).toBe(true);
    expect(t).toBeLessThan(60);
  });
});
