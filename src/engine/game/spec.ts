/**
 * The game spec: a declarative, versioned description of a small game. Text-to-game generators (the offline
 * parser and the optional AI path) only ever produce this JSON; `buildGame` turns it into a normal Zron scene
 * made of built-in components and built-in scripts. Nothing in a spec is ever run as code.
 *
 * Every list of names below is closed: a value outside it is repaired to the nearest known one (or dropped)
 * by `validateSpec`, so any JSON in, a playable spec out.
 */

export const SPEC_FORMAT = 'zron-game-spec';
export const SPEC_VERSION = 1;

export const GENRES = ['collect', 'survival', 'race', 'platformer', 'adventure', 'arena', 'escape', 'stealth'] as const;
export const WORLD_KINDS = ['open', 'arena', 'rooms', 'track', 'platforms'] as const;
export const SIZES = ['small', 'medium', 'large'] as const;
export const BIOMES = ['forest', 'meadow', 'desert', 'snow', 'beach', 'swamp', 'volcano', 'city', 'space', 'cave', 'dungeon', 'lab'] as const;
export const TIMES = ['dawn', 'day', 'dusk', 'night'] as const;
export const WEATHERS = ['clear', 'mist', 'fog', 'rain', 'snow', 'dust', 'embers'] as const;
export const PALETTES = ['natural', 'warm', 'cool', 'neon', 'pastel', 'dark', 'vivid'] as const;
export const CYCLES = ['none', 'to-night', 'to-day'] as const;
export const CONTROLLERS = ['third-person', 'first-person', 'top-down', 'side-scroller', 'vehicle'] as const;
export const SPEEDS = ['slow', 'normal', 'fast'] as const;

/** Built-in looks: every character, creature, vehicle, pickup and prop is made from primitives at run time. */
export const CREATURE_LOOKS = ['robot', 'fox', 'wolf', 'cat', 'dog', 'rabbit', 'deer', 'bear', 'boar', 'mouse', 'knight', 'wizard', 'explorer', 'goblin', 'skeleton', 'zombie', 'alien', 'penguin', 'ghost', 'slime', 'spider', 'bat', 'bird', 'bee', 'drone', 'dragon', 'chicken'] as const;
export const VEHICLE_LOOKS = ['car', 'kart', 'truck', 'hovercraft', 'spaceship'] as const;
export const PICKUP_LOOKS = ['berry', 'gem', 'coin', 'star', 'orb', 'key', 'crystal', 'mushroom', 'flower', 'battery', 'apple', 'egg', 'shell', 'cell', 'heart', 'bolt', 'hourglass'] as const;
export const PROP_LOOKS = ['pine', 'tree', 'dead-tree', 'palm', 'bush', 'rock', 'boulder', 'crate', 'barrel', 'pillar', 'ruin', 'lamp', 'house', 'tent', 'cactus', 'giant-mushroom', 'crystal-cluster', 'fence', 'statue', 'campfire', 'tower', 'sign', 'log', 'cone', 'ice', 'coral', 'antenna', 'machine'] as const;
export const GOAL_LOOKS = ['portal', 'flag', 'door', 'beacon', 'den', 'ship', 'chest', 'finish'] as const;
export const HAZARD_LOOKS = ['spikes', 'lava', 'fire', 'mine', 'saw', 'laser', 'thorns', 'acid'] as const;
export const CHECKPOINT_LOOKS = ['banner', 'lantern', 'ring'] as const;
export const LOOKS = [...CREATURE_LOOKS, ...VEHICLE_LOOKS, ...PICKUP_LOOKS, ...PROP_LOOKS, ...GOAL_LOOKS, ...HAZARD_LOOKS, ...CHECKPOINT_LOOKS] as const;

export const ENTITY_KINDS = ['pickup', 'enemy', 'npc', 'prop', 'hazard', 'goal', 'checkpoint', 'powerup'] as const;
export const BEHAVIOURS = ['idle', 'wander', 'patrol', 'chase', 'flee', 'shoot', 'guard'] as const;
export const PLACEMENTS = ['scattered', 'ring', 'line', 'cluster', 'edges', 'center', 'far', 'path'] as const;
export const POWERUPS = ['speed', 'health', 'shield', 'time', 'jump'] as const;

export const GOALS = ['collect', 'reach', 'survive', 'defeat', 'score', 'race'] as const;
export const HUD_ITEMS = ['score', 'timer', 'lives', 'counter', 'objective', 'compass'] as const;
export const MUSIC = ['calm', 'tense', 'upbeat', 'eerie', 'heroic', 'none'] as const;
export const AMBIENCE = ['wind', 'water', 'hum', 'none'] as const;
export const SFX_SETS = ['soft', 'arcade'] as const;

/** The small safe behaviour library a spec's `scripts` list may use, with each one's allowed params. */
export const SCRIPT_LIBRARY = {
  spin: { speed: { kind: 'number', default: 90, min: -720, max: 720 } },
  bob: { height: { kind: 'number', default: 0.3, min: 0, max: 5 }, speed: { kind: 'number', default: 1, min: 0, max: 10 } },
  mover: { distance: { kind: 'number', default: 4, min: 0, max: 40 }, axis: { kind: 'enum', default: 'x', options: ['x', 'y', 'z'] }, period: { kind: 'number', default: 3, min: 0.3, max: 30 } },
  pulse: { speed: { kind: 'number', default: 1, min: 0.1, max: 10 } },
  spawner: { every: { kind: 'number', default: 15, min: 3, max: 300 }, max: { kind: 'number', default: 6, min: 1, max: 20 } },
} as const;
export const SCRIPT_NAMES = Object.keys(SCRIPT_LIBRARY) as (keyof typeof SCRIPT_LIBRARY)[];

type U<T extends readonly string[]> = T[number];

export interface EntitySpec {
  /** Group name, shown in the editor hierarchy ("Glowing berries"). Scripts refer to groups by this name. */
  name: string;
  kind: U<typeof ENTITY_KINDS>;
  look: U<typeof LOOKS>;
  count: number;
  /** CSS hex colour; empty means the look's own colour. */
  color?: string;
  glow?: boolean;
  size?: number;
  behaviour?: U<typeof BEHAVIOURS>;
  speed?: U<typeof SPEEDS>;
  placement?: U<typeof PLACEMENTS>;
  /** Points per pickup or per enemy defeated. */
  value?: number;
  /** Powerups only. */
  effect?: U<typeof POWERUPS>;
  /** NPC lines, said in order when the player comes close. */
  lines?: string[];
  /** Another group's name: these are placed around that group ("a dragon guards the gold"). */
  near?: string;
}

export interface ScriptSpec {
  use: keyof typeof SCRIPT_LIBRARY;
  /** An entity group name. */
  target: string;
  params?: Record<string, number | string>;
}

export interface GameSpec {
  format: typeof SPEC_FORMAT;
  version: typeof SPEC_VERSION;
  title: string;
  /** The prompt the spec came from, kept for refining. */
  prompt?: string;
  /** Layout seed: the same spec and seed always build the same level. */
  seed: number;
  genre: U<typeof GENRES>;
  world: {
    kind: U<typeof WORLD_KINDS>;
    size: U<typeof SIZES>;
    biome: U<typeof BIOMES>;
    time: U<typeof TIMES>;
    weather: U<typeof WEATHERS>;
    palette: U<typeof PALETTES>;
    cycle: U<typeof CYCLES>;
  };
  player: {
    controller: U<typeof CONTROLLERS>;
    look: U<typeof CREATURE_LOOKS> | U<typeof VEHICLE_LOOKS>;
    name: string;
    color?: string;
    speed: U<typeof SPEEDS>;
    jump: boolean;
    /** Press E (or click) to zap enemies close by. */
    attack: boolean;
  };
  entities: EntitySpec[];
  rules: {
    goal: U<typeof GOALS>;
    /** Pickups to collect, enemies to defeat or score to reach; 0 means all / a sensible default. */
    target: number;
    /** After the main goal, reach the goal entity to win. */
    thenReach: boolean;
    /** Seconds; 0 for no timer. For `survive` it is how long to last. */
    timeLimit: number;
    lives: number;
    checkpoints: boolean;
    /** Race laps (1 to 9). */
    laps?: number;
  };
  ui: {
    title: string;
    subtitle: string;
    hud: U<typeof HUD_ITEMS>[];
    winText: string;
    loseText: string;
  };
  audio: {
    music: U<typeof MUSIC>;
    ambience: U<typeof AMBIENCE>;
    sfx: U<typeof SFX_SETS>;
  };
  scripts: ScriptSpec[];
}

export const LIMITS = { entityGroups: 24, perGroup: 40, total: 160, lines: 6, lineLength: 160, title: 60, text: 160, timeLimit: 1800, lives: 9, scripts: 16, target: 999 };

// ---------------- JSON Schema ----------------

const str = (description?: string) => ({ type: 'string', ...(description ? { description } : {}) });
const en = (values: readonly string[], description?: string) => ({ type: 'string', enum: [...values], ...(description ? { description } : {}) });
const obj = (properties: Record<string, unknown>, required: string[], description?: string) => ({ type: 'object', properties, required, additionalProperties: false, ...(description ? { description } : {}) });

/**
 * JSON Schema (draft 2020-12 subset) of a game spec. It only uses features that structured outputs accept
 * (no numeric or length limits: `validateSpec` enforces those), so the same schema constrains the AI path.
 */
export const gameSpecSchema = obj(
  {
    format: { type: 'string', const: SPEC_FORMAT },
    version: { type: 'integer', const: SPEC_VERSION },
    title: str('Short game title'),
    prompt: str('The prompt this spec came from'),
    seed: { type: 'integer', description: 'Layout seed' },
    genre: en(GENRES, 'Template the game is built on'),
    world: obj(
      { kind: en(WORLD_KINDS), size: en(SIZES), biome: en(BIOMES), time: en(TIMES), weather: en(WEATHERS), palette: en(PALETTES), cycle: en(CYCLES, 'Light changes over the timer') },
      ['kind', 'size', 'biome', 'time', 'weather', 'palette', 'cycle'],
    ),
    player: obj(
      { controller: en(CONTROLLERS), look: en([...CREATURE_LOOKS, ...VEHICLE_LOOKS]), name: str(), color: str('CSS hex colour or empty'), speed: en(SPEEDS), jump: { type: 'boolean' }, attack: { type: 'boolean' } },
      ['controller', 'look', 'name', 'speed', 'jump', 'attack'],
    ),
    entities: {
      type: 'array',
      items: obj(
        {
          name: str('Group name'),
          kind: en(ENTITY_KINDS),
          look: en(LOOKS),
          count: { type: 'integer' },
          color: str('CSS hex colour or empty'),
          glow: { type: 'boolean' },
          size: { type: 'number', description: 'Scale, 0.5 to 3' },
          behaviour: en(BEHAVIOURS),
          speed: en(SPEEDS),
          placement: en(PLACEMENTS),
          value: { type: 'integer' },
          effect: en(POWERUPS),
          lines: { type: 'array', items: str() },
          near: str('Name of another group to place these around, or empty'),
        },
        ['name', 'kind', 'look', 'count'],
      ),
    },
    rules: obj(
      { goal: en(GOALS), target: { type: 'integer' }, thenReach: { type: 'boolean' }, timeLimit: { type: 'integer', description: 'Seconds, 0 for none' }, lives: { type: 'integer' }, checkpoints: { type: 'boolean' }, laps: { type: 'integer', description: 'Race laps, 1 to 9' } },
      ['goal', 'target', 'thenReach', 'timeLimit', 'lives', 'checkpoints'],
    ),
    ui: obj({ title: str(), subtitle: str(), hud: { type: 'array', items: en(HUD_ITEMS) }, winText: str(), loseText: str() }, ['title', 'subtitle', 'hud', 'winText', 'loseText']),
    audio: obj({ music: en(MUSIC), ambience: en(AMBIENCE), sfx: en(SFX_SETS) }, ['music', 'ambience', 'sfx']),
    scripts: {
      type: 'array',
      items: obj({ use: en(SCRIPT_NAMES), target: str('Entity group name'), params: obj({ speed: { type: 'number' }, height: { type: 'number' }, distance: { type: 'number' }, axis: en(['x', 'y', 'z']), period: { type: 'number' }, every: { type: 'number' }, max: { type: 'number' } }, []) }, ['use', 'target']),
    },
  },
  ['format', 'version', 'title', 'seed', 'genre', 'world', 'player', 'entities', 'rules', 'ui', 'audio', 'scripts'],
  'A Zron Engine game spec',
);

// ---------------- defaults per genre ----------------

export function defaultSpec(genre: GameSpec['genre'] = 'collect'): GameSpec {
  const base: GameSpec = {
    format: SPEC_FORMAT,
    version: SPEC_VERSION,
    title: 'Untitled Game',
    seed: 1,
    genre,
    world: { kind: 'open', size: 'medium', biome: 'meadow', time: 'day', weather: 'clear', palette: 'natural', cycle: 'none' },
    player: { controller: 'third-person', look: 'robot', name: 'Player', speed: 'normal', jump: true, attack: false },
    entities: [],
    rules: { goal: 'collect', target: 0, thenReach: false, timeLimit: 0, lives: 3, checkpoints: false },
    ui: { title: 'Untitled Game', subtitle: '', hud: ['counter', 'objective', 'compass'], winText: 'You did it!', loseText: 'Try again' },
    audio: { music: 'calm', ambience: 'wind', sfx: 'soft' },
    scripts: [],
  };
  const T = GENRE_TEMPLATES[genre];
  return T(base);
}

type Tpl = (s: GameSpec) => GameSpec;
const ent = (e: Partial<EntitySpec> & Pick<EntitySpec, 'name' | 'kind' | 'look' | 'count'>): EntitySpec => e;

/** Genre templates: what a game of that kind has before the prompt says anything else. */
export const GENRE_TEMPLATES: Record<GameSpec['genre'], Tpl> = {
  collect: (s) => ({
    ...s,
    entities: [ent({ name: 'Gems', kind: 'pickup', look: 'gem', count: 10, glow: true, placement: 'scattered' }), ent({ name: 'Trees', kind: 'prop', look: 'tree', count: 18, placement: 'scattered' }), ent({ name: 'Rocks', kind: 'prop', look: 'rock', count: 10, placement: 'scattered' })],
    rules: { ...s.rules, goal: 'collect', timeLimit: 0 },
  }),
  survival: (s) => ({
    ...s,
    entities: [ent({ name: 'Hunters', kind: 'enemy', look: 'wolf', count: 4, behaviour: 'chase', placement: 'edges' }), ent({ name: 'Hearts', kind: 'powerup', look: 'heart', count: 3, effect: 'health', placement: 'scattered' }), ent({ name: 'Rocks', kind: 'prop', look: 'boulder', count: 14, placement: 'scattered' })],
    rules: { ...s.rules, goal: 'survive', timeLimit: 90, lives: 3 },
    ui: { ...s.ui, hud: ['timer', 'lives', 'objective'] },
    audio: { ...s.audio, music: 'tense' },
  }),
  race: (s) => ({
    ...s,
    world: { ...s.world, kind: 'track' },
    player: { ...s.player, controller: 'vehicle', look: 'kart', jump: false },
    entities: [ent({ name: 'Gates', kind: 'checkpoint', look: 'ring', count: 8, placement: 'path' }), ent({ name: 'Finish line', kind: 'goal', look: 'finish', count: 1, placement: 'path' }), ent({ name: 'Cones', kind: 'prop', look: 'cone', count: 16, placement: 'path' }), ent({ name: 'Boost', kind: 'powerup', look: 'bolt', count: 3, effect: 'speed', placement: 'path' })],
    rules: { ...s.rules, goal: 'race', timeLimit: 120, lives: 1, checkpoints: false },
    ui: { ...s.ui, hud: ['timer', 'counter', 'objective', 'compass'] },
    audio: { ...s.audio, music: 'upbeat', sfx: 'arcade' },
  }),
  platformer: (s) => ({
    ...s,
    world: { ...s.world, kind: 'platforms' },
    player: { ...s.player, controller: 'side-scroller' },
    entities: [ent({ name: 'Coins', kind: 'pickup', look: 'coin', count: 14, glow: true, placement: 'path' }), ent({ name: 'Spikes', kind: 'hazard', look: 'spikes', count: 4, placement: 'path' }), ent({ name: 'Slimes', kind: 'enemy', look: 'slime', count: 3, behaviour: 'patrol', placement: 'path' }), ent({ name: 'Flag', kind: 'goal', look: 'flag', count: 1, placement: 'far' })],
    rules: { ...s.rules, goal: 'reach', lives: 3, checkpoints: true },
    ui: { ...s.ui, hud: ['score', 'lives', 'objective'] },
    audio: { ...s.audio, music: 'upbeat', sfx: 'arcade' },
  }),
  adventure: (s) => ({
    ...s,
    entities: [ent({ name: 'Villager', kind: 'npc', look: 'explorer', count: 1, behaviour: 'idle', placement: 'center', lines: ['Hello, traveller!', 'Three keys are hidden around here.', 'Bring them to the old door.'] }), ent({ name: 'Keys', kind: 'pickup', look: 'key', count: 3, glow: true, placement: 'far' }), ent({ name: 'Old door', kind: 'goal', look: 'door', count: 1, placement: 'far' }), ent({ name: 'Trees', kind: 'prop', look: 'tree', count: 20, placement: 'scattered' })],
    rules: { ...s.rules, goal: 'collect', thenReach: true, lives: 3 },
  }),
  arena: (s) => ({
    ...s,
    world: { ...s.world, kind: 'arena', size: 'small' },
    player: { ...s.player, attack: true },
    entities: [ent({ name: 'Robots', kind: 'enemy', look: 'drone', count: 6, behaviour: 'chase', placement: 'edges', value: 10 }), ent({ name: 'Pillars', kind: 'prop', look: 'pillar', count: 6, placement: 'ring' }), ent({ name: 'Hearts', kind: 'powerup', look: 'heart', count: 2, effect: 'health', placement: 'scattered' })],
    rules: { ...s.rules, goal: 'defeat', lives: 3 },
    ui: { ...s.ui, hud: ['score', 'lives', 'counter', 'objective'] },
    audio: { ...s.audio, music: 'heroic', sfx: 'arcade' },
  }),
  escape: (s) => ({
    ...s,
    world: { ...s.world, kind: 'rooms', biome: 'dungeon', time: 'night' },
    entities: [ent({ name: 'Key', kind: 'pickup', look: 'key', count: 1, glow: true, placement: 'far' }), ent({ name: 'Exit', kind: 'goal', look: 'door', count: 1, placement: 'far' }), ent({ name: 'Skeletons', kind: 'enemy', look: 'skeleton', count: 3, behaviour: 'patrol', placement: 'scattered' }), ent({ name: 'Barrels', kind: 'prop', look: 'barrel', count: 10, placement: 'edges' })],
    rules: { ...s.rules, goal: 'collect', thenReach: true, timeLimit: 180, lives: 3 },
    ui: { ...s.ui, hud: ['timer', 'lives', 'objective', 'compass'] },
    audio: { ...s.audio, music: 'eerie', ambience: 'hum' },
  }),
  stealth: (s) => ({
    ...s,
    world: { ...s.world, time: 'night' },
    entities: [ent({ name: 'Guards', kind: 'enemy', look: 'knight', count: 4, behaviour: 'guard', placement: 'scattered' }), ent({ name: 'Treasure', kind: 'goal', look: 'chest', count: 1, placement: 'far' }), ent({ name: 'Crates', kind: 'prop', look: 'crate', count: 16, placement: 'scattered' })],
    rules: { ...s.rules, goal: 'reach', lives: 2, checkpoints: true },
    ui: { ...s.ui, hud: ['lives', 'objective', 'compass'] },
    audio: { ...s.audio, music: 'tense' },
  }),
};

// ---------------- validation and repair ----------------

export interface ValidationResult {
  spec: GameSpec;
  /** What was changed to make the input valid (empty when it was valid already). */
  repairs: string[];
}

/** Picks the closest allowed value: exact, case-insensitive, prefix, contains, then a fallback. */
export function nearest<T extends string>(v: unknown, options: readonly T[], fallback: T): T {
  if (typeof v !== 'string') return fallback;
  const s = v.trim().toLowerCase().replace(/[\s_]+/g, '-');
  if ((options as readonly string[]).includes(s)) return s as T;
  const hit = options.find((o) => o.startsWith(s) || s.startsWith(o)) ?? options.find((o) => s.includes(o) || o.includes(s));
  return hit ?? fallback;
}

const HEX = /^#[0-9a-f]{6}$/i;
function colour(v: unknown): string | undefined {
  if (typeof v !== 'string' || !v) return undefined;
  if (HEX.test(v)) return v.toLowerCase();
  if (/^#[0-9a-f]{3}$/i.test(v)) return ('#' + v.slice(1).split('').map((c) => c + c).join('')).toLowerCase();
  return undefined;
}

/** Plain text only: no markup, control characters or very long strings. */
export function cleanText(v: unknown, max: number, fallback = ''): string {
  if (typeof v !== 'string') return fallback;
  const s = v.replace(/<[^>]*>/g, '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim();
  return (s || fallback).slice(0, max);
}

const num = (v: unknown, lo: number, hi: number, def: number, int = true) => {
  const n = typeof v === 'number' ? v : typeof v === 'string' ? Number(v) : NaN;
  if (!Number.isFinite(n)) return def;
  const c = Math.min(hi, Math.max(lo, n));
  return int ? Math.round(c) : c;
};

/** Which looks make sense for each entity kind (anything else is swapped for the kind's first look). */
export const LOOKS_FOR: Record<EntitySpec['kind'], readonly string[]> = {
  pickup: [...PICKUP_LOOKS, ...CREATURE_LOOKS],
  powerup: PICKUP_LOOKS,
  enemy: [...CREATURE_LOOKS, ...VEHICLE_LOOKS],
  npc: CREATURE_LOOKS,
  prop: [...PROP_LOOKS, ...VEHICLE_LOOKS],
  hazard: HAZARD_LOOKS,
  goal: GOAL_LOOKS,
  checkpoint: CHECKPOINT_LOOKS,
};

/**
 * Turns any JSON into a valid spec: unknown keys dropped, enums snapped to known values, numbers clamped,
 * text stripped of markup, missing parts filled from the genre template, and the rules made winnable
 * (for example a `collect` goal with nothing to collect gets pickups). Never throws.
 */
export function validateSpec(input: unknown): ValidationResult {
  const repairs: string[] = [];
  const note = (m: string) => repairs.push(m);
  const src: any = input && typeof input === 'object' && !Array.isArray(input) ? input : (note('input was not an object'), {});
  const genre = nearest(src.genre, GENRES, 'collect');
  if (src.genre !== genre) note(`genre ${JSON.stringify(src.genre)} -> ${genre}`);
  const d = defaultSpec(genre);
  const pick = <T extends string>(path: string, v: unknown, opts: readonly T[], def: T): T => {
    const r = v === undefined ? def : nearest(v, opts, def);
    if (v !== undefined && v !== r) note(`${path} ${JSON.stringify(v)} -> ${r}`);
    return r;
  };
  const known = (path: string, o: any, keys: string[]) => {
    if (o && typeof o === 'object') for (const k of Object.keys(o)) if (!keys.includes(k)) note(`dropped unknown ${path}${k}`);
  };
  known('', src, Object.keys(gameSpecSchema.properties));
  const w = src.world ?? {};
  known('world.', w, Object.keys(d.world));
  const world: GameSpec['world'] = {
    kind: pick('world.kind', w.kind, WORLD_KINDS, d.world.kind),
    size: pick('world.size', w.size, SIZES, d.world.size),
    biome: pick('world.biome', w.biome, BIOMES, d.world.biome),
    time: pick('world.time', w.time, TIMES, d.world.time),
    weather: pick('world.weather', w.weather, WEATHERS, d.world.weather),
    palette: pick('world.palette', w.palette, PALETTES, d.world.palette),
    cycle: pick('world.cycle', w.cycle, CYCLES, d.world.cycle),
  };
  const p = src.player ?? {};
  known('player.', p, ['controller', 'look', 'name', 'color', 'speed', 'jump', 'attack']);
  const player: GameSpec['player'] = {
    controller: pick('player.controller', p.controller, CONTROLLERS, d.player.controller),
    look: pick('player.look', p.look, [...CREATURE_LOOKS, ...VEHICLE_LOOKS], d.player.look),
    name: cleanText(p.name, 40, d.player.name),
    speed: pick('player.speed', p.speed, SPEEDS, d.player.speed),
    jump: typeof p.jump === 'boolean' ? p.jump : d.player.jump,
    attack: typeof p.attack === 'boolean' ? p.attack : d.player.attack,
  };
  const pc = colour(p.color);
  if (pc) player.color = pc;
  // vehicles drive; anything else walks
  const isVehicle = (VEHICLE_LOOKS as readonly string[]).includes(player.look);
  if (player.controller === 'vehicle' && !isVehicle) { note(`player.look ${player.look} -> kart (vehicle controller)`); player.look = 'kart'; }
  if (player.controller !== 'vehicle' && isVehicle) { note(`player.controller ${player.controller} -> vehicle (look ${player.look})`); player.controller = 'vehicle'; }
  if (player.controller === 'vehicle') player.jump = false;
  if (player.controller === 'side-scroller' && world.kind !== 'platforms') { note(`world.kind ${world.kind} -> platforms (side-scroller)`); world.kind = 'platforms'; }

  const ents: EntitySpec[] = [];
  const list = Array.isArray(src.entities) ? src.entities : d.entities;
  if (src.entities !== undefined && !Array.isArray(src.entities)) note('entities was not a list; used the template');
  let total = 0;
  for (const raw of list.slice(0, LIMITS.entityGroups)) {
    if (!raw || typeof raw !== 'object') { note('dropped a non-object entity'); continue; }
    known('entities[].', raw, ['name', 'kind', 'look', 'count', 'color', 'glow', 'size', 'behaviour', 'speed', 'placement', 'value', 'effect', 'lines', 'near']);
    const kind = nearest(raw.kind, ENTITY_KINDS, 'prop');
    if (raw.kind !== kind) note(`entity kind ${JSON.stringify(raw.kind)} -> ${kind}`);
    const allowed = LOOKS_FOR[kind];
    let look = nearest(raw.look, LOOKS, allowed[0] as any);
    if (!allowed.includes(look)) { note(`${kind} look ${look} -> ${allowed[0]}`); look = allowed[0] as any; }
    else if (raw.look !== look) note(`look ${JSON.stringify(raw.look)} -> ${look}`);
    const max = kind === 'goal' ? 1 : LIMITS.perGroup;
    let count = num(raw.count, 1, max, 1);
    if (total + count > LIMITS.total) { count = Math.max(0, LIMITS.total - total); note(`entity total capped at ${LIMITS.total}`); }
    if (!count) continue;
    total += count;
    const e: EntitySpec = { name: cleanText(raw.name, 40, look.replace(/-/g, ' ')), kind, look, count };
    const c = colour(raw.color);
    if (c) e.color = c;
    if (typeof raw.glow === 'boolean') e.glow = raw.glow;
    if (raw.size !== undefined) e.size = num(raw.size, 0.4, 3, 1, false);
    if (kind === 'enemy' || kind === 'npc' || kind === 'pickup') {
      const defB = kind === 'enemy' ? 'chase' : 'idle';
      e.behaviour = raw.behaviour === undefined ? defB : pick('behaviour', raw.behaviour, BEHAVIOURS, defB);
    }
    if (raw.speed !== undefined) e.speed = pick('speed', raw.speed, SPEEDS, 'normal');
    e.placement = raw.placement === undefined ? (kind === 'goal' ? 'far' : 'scattered') : pick('placement', raw.placement, PLACEMENTS, 'scattered');
    if (raw.value !== undefined) e.value = num(raw.value, 0, 1000, 1);
    if (kind === 'powerup') e.effect = pick('effect', raw.effect, POWERUPS, 'health');
    if (kind === 'npc') {
      const lines = Array.isArray(raw.lines) ? raw.lines : [];
      const ls: string[] = lines.slice(0, LIMITS.lines).map((l: unknown) => cleanText(l, LIMITS.lineLength)).filter(Boolean);
      e.lines = ls.length ? ls : ['Hello!'];
    }
    if (typeof raw.near === 'string' && raw.near.trim()) e.near = cleanText(raw.near, 40);
    // unique group names (scripts address groups by name)
    let n = e.name, i = 2;
    while (ents.some((x) => x.name === n)) n = `${e.name} ${i++}`;
    e.name = n;
    ents.push(e);
  }
  // "near" must name another group (exact, then any case, then by look)
  for (const e of ents) {
    if (e.near === undefined) continue;
    const want = e.near.toLowerCase();
    const t = ents.find((x) => x !== e && x.name === e.near) ?? ents.find((x) => x !== e && x.name.toLowerCase() === want) ?? ents.find((x) => x !== e && (x.look === want || x.name.toLowerCase().includes(want)));
    if (t && !t.near) { if (t.name !== e.near) note(`entities ${e.name} near ${JSON.stringify(e.near)} -> ${t.name}`); e.near = t.name; }
    else { note(`entities ${e.name}: dropped near ${JSON.stringify(e.near)} (no such group)`); delete e.near; }
  }

  const r = src.rules ?? {};
  known('rules.', r, [...Object.keys(d.rules), 'laps']);
  const rules: GameSpec['rules'] = {
    goal: pick('rules.goal', r.goal, GOALS, d.rules.goal),
    target: num(r.target, 0, LIMITS.target, d.rules.target),
    thenReach: typeof r.thenReach === 'boolean' ? r.thenReach : d.rules.thenReach,
    timeLimit: num(r.timeLimit, 0, LIMITS.timeLimit, d.rules.timeLimit),
    lives: num(r.lives, 1, LIMITS.lives, d.rules.lives),
    checkpoints: typeof r.checkpoints === 'boolean' ? r.checkpoints : d.rules.checkpoints,
  };
  if (r.laps !== undefined) rules.laps = num(r.laps, 1, 9, 1);

  // ---- make the rules winnable ----
  const count = (k: EntitySpec['kind']) => ents.filter((e) => e.kind === k).reduce((a, e) => a + e.count, 0);
  const addGroup = (e: EntitySpec, why: string) => { ents.push(e); note(why); };
  if ((rules.goal === 'collect' || rules.goal === 'score') && !count('pickup')) addGroup({ name: 'Gems', kind: 'pickup', look: 'gem', count: 8, glow: true, placement: 'scattered', behaviour: 'idle' }, `added pickups so the ${rules.goal} goal has something to collect`);
  if (rules.goal === 'defeat' && !count('enemy')) addGroup({ name: 'Enemies', kind: 'enemy', look: 'slime', count: 5, behaviour: 'chase', placement: 'scattered' }, 'added enemies so the defeat goal has something to defeat');
  if (rules.goal === 'defeat' && !player.attack) { player.attack = true; note('player.attack -> true (defeat goal)'); }
  if (rules.goal === 'race' && !count('checkpoint')) addGroup({ name: 'Gates', kind: 'checkpoint', look: 'ring', count: 6, placement: 'path' }, 'added race gates');
  if ((rules.goal === 'reach' || rules.goal === 'race' || rules.thenReach) && !count('goal')) addGroup({ name: 'Goal', kind: 'goal', look: rules.goal === 'race' ? 'finish' : 'portal', count: 1, placement: rules.goal === 'race' ? 'path' : 'far' }, 'added a goal to reach');
  if (rules.goal === 'survive' && !rules.timeLimit) { rules.timeLimit = 90; note('rules.timeLimit -> 90 (survive needs a duration)'); }
  if (rules.goal === 'collect' && rules.target > count('pickup')) { rules.target = count('pickup'); note(`rules.target -> ${rules.target} (only that many pickups)`); }
  if (rules.goal === 'defeat' && rules.target > count('enemy')) { rules.target = count('enemy'); note(`rules.target -> ${rules.target} (only that many enemies)`); }
  if (rules.goal === 'score') {
    const most = ents.filter((e) => e.kind === 'pickup').reduce((a, e) => a + e.count * (e.value ?? 1), 0) + ents.filter((e) => e.kind === 'enemy').reduce((a, e) => a + e.count * (e.value ?? 10), 0) * (player.attack ? 1 : 0);
    if (!rules.target || rules.target > most) { rules.target = Math.max(1, Math.round(most * 0.8)); note(`rules.target -> ${rules.target} (reachable score)`); }
  }
  if (rules.goal === 'race' && player.controller !== 'vehicle' && world.kind !== 'track') world.kind = 'track';

  const u = src.ui ?? {};
  known('ui.', u, Object.keys(d.ui));
  const title = cleanText(src.title, LIMITS.title, cleanText(u.title, LIMITS.title, d.title));
  const hudIn = Array.isArray(u.hud) ? u.hud : d.ui.hud;
  const hud = [...new Set(hudIn.map((h: unknown) => nearest(h, HUD_ITEMS, 'objective')))] as GameSpec['ui']['hud'];
  if (rules.timeLimit && !hud.includes('timer')) hud.push('timer');
  if (!hud.includes('objective')) hud.push('objective');
  const ui: GameSpec['ui'] = {
    title: cleanText(u.title, LIMITS.title, title),
    subtitle: cleanText(u.subtitle, LIMITS.text, d.ui.subtitle),
    hud,
    winText: cleanText(u.winText, LIMITS.text, d.ui.winText),
    loseText: cleanText(u.loseText, LIMITS.text, d.ui.loseText),
  };
  const a = src.audio ?? {};
  known('audio.', a, Object.keys(d.audio));
  const audio: GameSpec['audio'] = {
    music: pick('audio.music', a.music, MUSIC, d.audio.music),
    ambience: pick('audio.ambience', a.ambience, AMBIENCE, d.audio.ambience),
    sfx: pick('audio.sfx', a.sfx, SFX_SETS, d.audio.sfx),
  };
  const scripts: ScriptSpec[] = [];
  for (const s of (Array.isArray(src.scripts) ? src.scripts : []).slice(0, LIMITS.scripts)) {
    const use = typeof s?.use === 'string' ? s.use.toLowerCase() : '';
    if (!(SCRIPT_NAMES as string[]).includes(use)) { note(`dropped script ${JSON.stringify(s?.use)}: not in the behaviour library`); continue; }
    const target = ents.find((e) => e.name === s.target) ?? ents.find((e) => typeof s.target === 'string' && e.name.toLowerCase() === s.target.toLowerCase());
    if (!target) { note(`dropped script ${use}: no entity group ${JSON.stringify(s.target)}`); continue; }
    const lib = SCRIPT_LIBRARY[use as keyof typeof SCRIPT_LIBRARY] as Record<string, any>;
    const params: Record<string, number | string> = {};
    for (const [k, f] of Object.entries(lib)) {
      const v = s.params?.[k];
      if (v === undefined) continue;
      params[k] = f.kind === 'enum' ? nearest(v, f.options, f.default) : num(v, f.min, f.max, f.default, false);
    }
    for (const k of Object.keys(s.params ?? {})) if (!(k in lib)) note(`dropped param ${use}.${k}`);
    scripts.push({ use: use as ScriptSpec['use'], target: target.name, params });
  }
  const spec: GameSpec = {
    format: SPEC_FORMAT,
    version: SPEC_VERSION,
    title,
    seed: num(src.seed, 0, 2 ** 31 - 1, 1),
    genre,
    world,
    player,
    entities: ents,
    rules,
    ui,
    audio,
    scripts,
  };
  const pr = cleanText(src.prompt, 600);
  if (pr) spec.prompt = pr;
  if (src.format !== undefined && src.format !== SPEC_FORMAT) note('format fixed');
  if (src.version !== undefined && src.version !== SPEC_VERSION) note(`version ${src.version} read as ${SPEC_VERSION}`);
  return { spec, repairs };
}

/** True when `validateSpec` would not change anything. */
export function isValidSpec(input: unknown): boolean {
  return validateSpec(input).repairs.length === 0;
}

/** Short plain-English summary of what the rules ask, used by the HUD and the panel. */
export function objectiveText(s: GameSpec): string {
  const g = (k: EntitySpec['kind']) => s.entities.filter((e) => e.kind === k);
  const nPick = g('pickup').reduce((a, e) => a + e.count, 0), nEnemy = g('enemy').reduce((a, e) => a + e.count, 0);
  const pickName = g('pickup')[0]?.name.toLowerCase() ?? 'items';
  const goalName = g('goal')[0]?.name.toLowerCase() ?? 'the goal';
  let t: string;
  switch (s.rules.goal) {
    case 'collect': t = `Collect ${s.rules.target && s.rules.target < nPick ? s.rules.target : 'all ' + nPick} ${pickName}`; break;
    case 'reach': t = `Reach ${goalName}`; break;
    case 'survive': t = `Survive for ${s.rules.timeLimit} seconds`; break;
    case 'defeat': t = `Defeat ${s.rules.target && s.rules.target < nEnemy ? s.rules.target : 'all ' + nEnemy} ${g('enemy')[0]?.name.toLowerCase() ?? 'enemies'}`; break;
    case 'score': t = `Score ${s.rules.target} points`; break;
    case 'race': t = `Drive through every gate, then cross ${goalName}`; break;
  }
  if (s.rules.thenReach && s.rules.goal !== 'reach' && s.rules.goal !== 'race') t += `, then reach ${goalName}`;
  if (s.rules.timeLimit && s.rules.goal !== 'survive') t += ` within ${s.rules.timeLimit} s`;
  const avoid = g('enemy').length && s.rules.goal !== 'defeat' ? `. Avoid the ${g('enemy')[0].name.toLowerCase()}` : '';
  return t + avoid + '.';
}
