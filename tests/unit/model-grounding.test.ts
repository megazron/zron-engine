// Grounding the on-device model's reading against the prompt's own words (intent.ts, groundIntent).
// The model intents below are rebuilt from the GPU run of 2026-11-30 (Qwen2.5 1.5B, the spec summaries in
// docs/performance.md): the wrong readings it really gave, so the test checks that each one is now caught.
import { describe, expect, test } from 'vitest';
import bench from '../data/model-bench.json';

type T = { name: string; role: string; look: string; count: number; behaviour?: string };
const intent = (o: { player: string; name?: string; camera?: string; place: string; goal: string; timeLimit?: number; lives?: number; things: T[]; genre?: string; time?: string }) => ({
  summary: '', genre: o.genre ?? 'collect', camera: o.camera ?? 'third-person', player: { look: o.player, name: o.name ?? '' }, place: o.place, time: o.time ?? 'day', weather: 'clear', mood: 'natural', size: 'medium',
  goal: o.goal, thenReach: false, timeLimit: o.timeLimit ?? 0, lives: o.lives ?? 3, title: 'Test', question: '', options: [],
  things: o.things.map((t) => ({ behaviour: 'idle', speed: 'normal', near: '', says: '', ...t })),
});
const MEASURED = [
  intent({ player: 'mouse', name: 'Squirrel', place: 'meadow', goal: 'collect', things: [{ name: 'Acorns', role: 'collect', look: 'berry', count: 10 }, { name: 'Owl', role: 'avoid', look: 'bird', count: 1, behaviour: 'chase' }, { name: 'Trees', role: 'scenery', look: 'tree', count: 14 }] }),
  intent({ player: 'goblin', name: 'Girl', place: 'forest', goal: 'collect', things: [{ name: 'Flowers', role: 'collect', look: 'flower', count: 12 }] }),
  intent({ player: 'knight', name: 'Knight', place: 'dungeon', goal: 'reach', genre: 'stealth', things: [{ name: 'Treasure chest', role: 'goal', look: 'chest', count: 1 }, { name: 'Dragons', role: 'avoid', look: 'dragon', count: 2, behaviour: 'guard' }, { name: 'Ghost', role: 'friend', look: 'ghost', count: 1 }] }),
  intent({ player: 'hovercraft', name: 'Hovercraft', camera: 'vehicle', place: 'beach', goal: 'race', genre: 'race', timeLimit: 60, lives: 5, things: [] }),
  intent({ player: 'deer', name: 'Unicorn', place: 'forest', goal: 'collect', things: [{ name: 'Gems', role: 'collect', look: 'gem', count: 25 }, { name: 'Snakes', role: 'avoid', look: 'spider', count: 1 }] }),
  intent({ player: 'hovercraft', camera: 'vehicle', place: 'dungeon', goal: 'defeat', genre: 'survival', timeLimit: 180, lives: 5, things: [{ name: 'Zombies', role: 'fight', look: 'zombie', count: 4 }] }),
  intent({ player: 'robot', name: 'Robot', camera: 'top-down', place: 'lab', goal: 'collect', timeLimit: 60, things: [{ name: 'Bugs', role: 'collect', look: 'crystal', count: 10 }] }),
  intent({ player: 'knight', place: 'dungeon', goal: 'reach', things: [{ name: 'Dragon', role: 'avoid', look: 'dragon', count: 2 }, { name: 'Chest', role: 'goal', look: 'chest', count: 1 }] }),
  intent({ player: 'penguin', name: 'Penguin', place: 'snow', goal: 'collect', things: [{ name: 'Fish', role: 'collect', look: 'shell', count: 12 }, { name: 'Seals', role: 'avoid', look: 'beacon', count: 4 }] }),
  intent({ player: 'goblin', camera: 'side-scroller', place: 'cave', goal: 'collect', genre: 'platformer', timeLimit: 60, things: [{ name: 'Gems', role: 'powerup', look: 'gem', count: 10 }, { name: 'Bats', role: 'avoid', look: 'bat', count: 2 }, { name: 'Spikes', role: 'hazard', look: 'spikes', count: 8 }] }),
];

type B = { prompt: string; vague?: boolean; player?: string; ctl?: string; ctlNot?: string; biome?: string; goal?: string; timeLimit?: number; has?: string[]; not?: string[]; hasKind?: string[]; notKind?: string[] };
function checks(b: B, s: any): [string, boolean][] {
  const kl = s.entities.map((e: any) => e.kind + ':' + e.look), kinds = s.entities.map((e: any) => e.kind);
  const out: [string, boolean][] = [];
  if (b.player) out.push([`player ${s.player.look}`, s.player.look === b.player]);
  if (b.ctl) out.push([`ctl ${s.player.controller}`, s.player.controller === b.ctl]);
  if (b.ctlNot) out.push([`ctl ${s.player.controller}`, s.player.controller !== b.ctlNot]);
  if (b.biome) out.push([`biome ${s.world.biome}`, s.world.biome === b.biome]);
  if (b.goal) out.push([`goal ${s.rules.goal}`, s.rules.goal === b.goal]);
  if (b.timeLimit !== undefined) out.push([`timeLimit ${s.rules.timeLimit}`, s.rules.timeLimit === b.timeLimit]);
  for (const h of b.has ?? []) out.push([`has ${h}`, kl.includes(h)]);
  for (const h of b.not ?? []) out.push([`not ${h}`, !kl.includes(h)]);
  for (const h of b.hasKind ?? []) out.push([`kind ${h}`, kinds.includes(h)]);
  for (const h of b.notKind ?? []) out.push([`no kind ${h}`, !kinds.includes(h)]);
  return out;
}

describe('the model reading is checked against the prompt words', () => {
  test('every measured wrong reading on the ten bench prompts is caught', async () => {
    const { specFromIntent, parseIntent, validateSpec } = await import('../../src/engine/game/index');
    const prompts = (bench as { prompts: B[] }).prompts;
    let ok = 0, all = 0;
    const lines: string[] = [];
    prompts.forEach((b, i) => {
      const r = specFromIntent(b.prompt, parseIntent(JSON.stringify(MEASURED[i]))!);
      expect(validateSpec(r.spec).repairs, b.prompt).toEqual([]);
      if (b.vague) { expect(r.spec.entities.some((e) => e.look === 'dragon'), 'a vague prompt keeps the model\'s game').toBe(true); return; }
      const c = checks(b, r.spec);
      ok += c.filter((x) => x[1]).length; all += c.length;
      lines.push(`${i} ${c.filter((x) => x[1]).length}/${c.length} ${c.filter((x) => !x[1]).map((x) => x[0]).join(', ')}`);
    });
    console.log('grounded bench\n' + lines.join('\n') + `\nchecks ${ok}/${all}`);
    expect(ok).toBe(all);
  });
  test('the offline reader alone on the same prompts (for comparison)', async () => {
    const { generateOffline } = await import('../../src/engine/game/index');
    const lines: string[] = [];
    let ok = 0, all = 0;
    for (const [i, b] of (bench as { prompts: B[] }).prompts.entries()) {
      if (b.vague) continue;
      const c = checks(b, generateOffline(b.prompt).spec);
      ok += c.filter((x) => x[1]).length; all += c.length;
      lines.push(`${i} ${c.filter((x) => x[1]).length}/${c.length} ${c.filter((x) => !x[1]).map((x) => x[0]).join(', ')}`);
    }
    console.log('offline bench\n' + lines.join('\n') + `\nchecks ${ok}/${all}`);
    expect(all).toBeGreaterThan(0);
  });
  test('a girl is an explorer; a treasure chest is a goal, not coins', async () => {
    const { generateOffline } = await import('../../src/engine/game/index');
    expect(generateOffline('a girl picks 12 flowers in a garden').spec.player.look).toBe('explorer');
    const k = generateOffline('a knight sneaks into a castle where two dragons guard the treasure chest').spec;
    expect(k.entities.some((e) => e.kind === 'pickup' && e.look === 'coin')).toBe(false);
    expect(k.entities.find((e) => e.look === 'dragon')?.near).toBe(k.entities.find((e) => e.look === 'chest')?.name);
  });
});

test('"no other enemies" keeps the enemies already named', async () => {
  const { generateOffline } = await import('../../src/engine/game/index');
  const s = generateOffline('a knight sneaks into a castle where two dragons guard the treasure chest, a friendly ghost gives hints, no other enemies').spec;
  expect(s.entities.filter((e) => e.kind === 'enemy').map((e) => e.look)).toEqual(['dragon']);
  expect(generateOffline('a calm walk in a meadow, no enemies, collect 5 flowers').spec.entities.some((e) => e.kind === 'enemy')).toBe(false);
});

test('holding out for a set time is surviving, not defeating (the model read a defended tower as "defeat")', async () => {
  const { specFromIntent, parseIntent, generateOffline } = await import('../../src/engine/game/index');
  // the model's answer from the GPU run of 2026-11-30, as logged
  const wizard = intent({ player: 'wizard', name: 'Wizard', place: 'dungeon', goal: 'defeat', genre: 'arena', timeLimit: 120, things: [{ name: 'Goblins', role: 'fight', look: 'goblin', count: 8 }, { name: 'Tower', role: 'scenery', look: 'tower', count: 1 }, { name: 'Wizard', role: 'powerup', look: 'wizard', count: 1 }] });
  const r = specFromIntent('a wizard defends a tower from goblins for 2 minutes', parseIntent(JSON.stringify(wizard))!);
  expect(r.spec.rules.goal).toBe('survive');
  expect(r.spec.rules.timeLimit).toBe(120);
  for (const p of ['defend the castle from orcs for 90 seconds', 'protect the village until dawn', 'hold the fort against zombies for 3 minutes', 'keep the farm safe from wolves for 2 minutes', 'last 3 minutes against the zombies'])
    expect(generateOffline(p).spec.rules.goal, p).toBe('survive');
  // and not when nothing is held for a time
  for (const p of ['two dragons guard the treasure chest', 'collect the last 5 gems in 90 seconds', 'defeat 4 goblins that guard the gate'])
    expect(generateOffline(p).spec.rules.goal, p).not.toBe('survive');
});

test('the held-out prompts, offline reader alone (printed for docs/performance.md; never tuned on)', async () => {
  const { generateOffline } = await import('../../src/engine/game/index');
  const hold = (await import('../data/model-bench-holdout.json')).default as { prompts: (B & { set: string })[] };
  for (const set of ['holdout6', 'after7']) {
    let ok = 0, all = 0, full = 0, n = 0;
    const lines: string[] = [];
    for (const b of hold.prompts.filter((p) => p.set === set)) {
      const c = checks(b, generateOffline(b.prompt).spec);
      const good = c.filter((x) => x[1]).length;
      ok += good; all += c.length; n++; if (good === c.length) full++;
      lines.push(`${good}/${c.length} ${b.prompt} ${c.filter((x) => !x[1]).map((x) => x[0]).join(', ')}`);
    }
    console.log(`offline reader, ${set}: checks ${ok}/${all}, prompts fully right ${full}/${n}\n` + lines.join('\n'));
    expect(all).toBeGreaterThan(0);
  }
});
