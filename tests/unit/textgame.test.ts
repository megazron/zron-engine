import { describe, expect, test } from 'vitest';
import PROMPTS_JSON from '../data/prompts.json';
import SCHEMA_FILE from '../../schema/game-spec.schema.json';
import {
  gameSpecSchema, validateSpec, isValidSpec, defaultSpec, GENRES, SCRIPT_NAMES,
  generateOffline, buildGame, refineOffline, applyOps, diffSpecs, clarify, applyAnswers,
  type GameSpec,
} from '../../src/engine/game/index';

const PROMPTS: string[] = PROMPTS_JSON;
// every Script name a built game may use must be a built-in script
const BUILTIN = new Set(['ThirdPerson', 'FirstPerson', 'TopDown', 'SideScroller', 'Vehicle', 'GameRules', 'Collectible', 'Enemy', 'Npc', 'Hazard', 'Goal', 'Checkpoint', 'Weather', 'Mover', 'Projectile', 'Spin', 'Bob', 'Pickup']);

function walk(o: any, fn: (o: any, path: string) => void, path = '') {
  if (o && typeof o === 'object') { fn(o, path); for (const [k, v] of Object.entries(o)) walk(v, fn, path + '/' + k); }
}

describe('game spec schema', () => {
  test('uses only structured-output friendly JSON Schema', () => {
    walk(gameSpecSchema, (o, path) => {
      if (o.type === 'object') expect(o.additionalProperties, path).toBe(false);
      for (const bad of ['minimum', 'maximum', 'minLength', 'maxLength', 'minItems', 'maxItems', 'pattern', 'multipleOf']) expect(o[bad], path + ' ' + bad).toBeUndefined();
    });
  });
  test('published schema file is up to date (UPDATE_SCHEMA=1 rewrites it)', async () => {
    const want = { $schema: 'https://json-schema.org/draft/2020-12/schema', $id: 'https://megazron.github.io/zron-engine/game-spec.schema.json', ...gameSpecSchema };
    const g = globalThis as any;
    if (g.process?.env?.UPDATE_SCHEMA) { const fs = await import('node:' + 'fs' as string); fs.writeFileSync('schema/game-spec.schema.json', JSON.stringify(want, null, 2) + '\n'); }
    else expect(SCHEMA_FILE).toEqual(want);
  });
  test('templates for every genre are valid', () => {
    for (const g of GENRES) expect(validateSpec(defaultSpec(g)).repairs, g).toEqual([]);
  });
  test('any input is repaired into a valid spec', () => {
    for (const junk of [null, 42, 'text', [], {}, { genre: 'puzzle', world: { biome: 'jungle', time: 'evening' }, entities: [{ kind: 'monster', look: 'werewolf', count: 900 }], scripts: [{ use: 'eval', target: 'x' }, { use: 'spin', target: 'nobody' }] }, { rules: { goal: 'defeat' }, player: { controller: 'vehicle', look: 'fox' } }]) {
      const v = validateSpec(junk);
      expect(isValidSpec(v.spec)).toBe(true);
      expect(validateSpec(v.spec).repairs).toEqual([]);
    }
  });
  test('strips anything outside the library and markup in text', () => {
    const v = validateSpec({ title: '<script>alert(1)</script>Fox', scripts: [{ use: 'fetch', target: 'Gems' }], entities: [{ name: 'Gems', kind: 'pickup', look: 'gem', count: 3 }], hack: 'x' });
    expect(v.spec.title).toBe('alert(1)Fox');
    expect(v.spec.scripts).toEqual([]);
    expect(v.repairs.some((r) => /dropped script/.test(r))).toBe(true);
    expect(v.repairs.some((r) => /dropped unknown hack/.test(r))).toBe(true);
  });
  test('rules are made winnable', () => {
    const v = validateSpec({ rules: { goal: 'defeat' }, entities: [] });
    expect(v.spec.player.attack).toBe(true);
    expect(v.spec.entities.some((e) => e.kind === 'enemy')).toBe(true);
    const r = validateSpec({ genre: 'race', rules: { goal: 'race' }, entities: [] });
    expect(r.spec.entities.some((e) => e.kind === 'checkpoint') && r.spec.entities.some((e) => e.kind === 'goal')).toBe(true);
  });
});

describe('offline generator', () => {
  test('is deterministic', () => {
    expect(JSON.stringify(generateOffline(PROMPTS[0]).spec)).toBe(JSON.stringify(generateOffline(PROMPTS[0]).spec));
  });
  test('the owner example reads as intended', () => {
    const s = generateOffline(PROMPTS[0]).spec;
    expect(s.player.controller).toBe('third-person');
    expect(s.player.look).toBe('fox');
    expect(s.world.biome).toBe('forest');
    expect(s.world.weather).toBe('mist');
    expect(s.world.cycle).toBe('to-night');
    expect(s.rules.goal).toBe('collect');
    expect(s.rules.timeLimit).toBeGreaterThan(0);
    expect(s.entities.find((e) => e.kind === 'pickup')?.look).toBe('berry');
    expect(s.entities.find((e) => e.kind === 'pickup')?.glow).toBe(true);
    expect(s.entities.find((e) => e.kind === 'enemy')?.look).toBe('wolf');
  });
  test.each(PROMPTS.map((p, i) => [i, p]))('prompt %i builds a playable scene', (_i, p) => {
    const g = generateOffline(p as string);
    expect(validateSpec(g.spec).repairs).toEqual([]);
    const b = buildGame(g.spec);
    const ents = b.scene.entities;
    const scripts = ents.map((e) => e.components.Script?.name as string).filter(Boolean);
    for (const s of scripts) expect(BUILTIN.has(s), s).toBe(true);
    expect(ents.filter((e) => e.tags?.includes('player-start')).length).toBe(1);
    expect(scripts.filter((s) => s === 'GameRules').length).toBe(1);
    const has = (t: string) => ents.some((e) => e.tags?.includes(t));
    const goal = g.spec.rules.goal;
    if (goal === 'collect' || goal === 'score') expect(has('pickup')).toBe(true);
    if (goal === 'defeat') expect(has('enemy')).toBe(true);
    if (goal === 'reach' || g.spec.rules.thenReach) expect(has('goal')).toBe(true);
    if (goal === 'race') expect(has('checkpoint') && has('goal')).toBe(true);
    // every entity group placed as many as asked (placement found room)
    for (const e of g.spec.entities) {
      const n = ents.filter((x) => x.tags?.includes('group:' + e.name)).length;
      expect(n, `${e.name} placed ${n}/${e.count}`).toBeGreaterThanOrEqual(Math.ceil(e.count * 0.8));
    }
    expect(JSON.stringify(b.scene).length).toBeLessThan(400000);
  });
  test('genres spread across the prompt set', () => {
    const seen = new Set(PROMPTS.map((p) => generateOffline(p).spec.genre));
    expect(seen.size).toBeGreaterThanOrEqual(6);
    const ctl = new Set(PROMPTS.map((p) => generateOffline(p).spec.player.controller));
    expect(ctl.size).toBe(5);
  });
});

describe('refine', () => {
  const base = generateOffline(PROMPTS[0]).spec;
  test('offline refine edits the spec', () => {
    const wolves = base.entities.find((e) => e.look === 'wolf')!;
    const r = refineOffline(base, 'make it night, more wolves, no mist, add 5 red gems, 4 lives');
    const s = applyOps(base, r.ops).spec;
    expect(s.world.time).toBe('night');
    expect(s.world.weather).toBe('clear');
    expect(s.entities.find((e) => e.name === wolves.name)!.count).toBeGreaterThan(wolves.count);
    expect(s.entities.some((e) => e.look === 'gem' && e.count === 5 && e.color === '#e04848')).toBe(true);
    expect(s.rules.lives).toBe(4);
    // everything else kept
    expect(s.player.look).toBe('fox');
    expect(s.seed).toBe(base.seed);
  });
  test('remove and diff round trip', () => {
    const r = refineOffline(base, 'remove the rocks');
    const s = applyOps(base, r.ops).spec;
    expect(s.entities.some((e) => e.look === 'rock')).toBe(false);
    const ops = diffSpecs(base, s);
    expect(applyOps(base, ops).spec).toEqual(s);
  });
  test('unknown words change nothing', () => {
    expect(refineOffline(base, 'blorp zibble').ops).toEqual([]);
  });
});

describe('clarifying questions', () => {
  test('a vague prompt gets questions with a default picked', () => {
    const qs = clarify('make a game');
    expect(qs.length).toBeGreaterThan(0);
    expect(qs.length).toBeLessThanOrEqual(3);
    for (const q of qs) { expect(q.options.length).toBeGreaterThan(1); expect(q.options[q.choice]).toBeTruthy(); }
    // skipping (defaults) changes nothing
    expect(applyAnswers('make a game', qs)).toBe('make a game');
    const g = qs.find((q) => q.id === 'genre')!;
    g.choice = 2;
    expect(generateOffline(applyAnswers('make a game', qs)).spec.player.controller).toBe('side-scroller');
  });
  test('a clear prompt gets none', () => {
    expect(clarify(PROMPTS[0])).toEqual([]);
  });
});

test('script library names are stable', () => {
  expect(SCRIPT_NAMES).toEqual(['spin', 'bob', 'mover', 'pulse', 'spawner']);
});
