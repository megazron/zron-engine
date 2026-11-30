/**
 * The on-device model path. A small language model running in the browser (no server, no key) reads the
 * prompt and fills in an *intent*: a short JSON form with closed lists (who you play, where, the things in
 * the game and their roles, the goal). Its output is constrained to `intentSchema`, so it cannot answer with
 * anything else. The intent is then turned into a game spec by the same deterministic code the offline
 * generator uses, and checked by `validateSpec`. The model only reads; it never writes code or scene data.
 *
 * Why an intent and not the whole spec: the intent is about a tenth of the tokens, which is what makes a
 * 0.5 to 1.5 billion parameter model fast enough on a laptop GPU, and small models fill a short form far more
 * reliably than a long one. Everything a model is bad at (layout, numbers that must add up, HUD, sound) stays
 * in code.
 */
import {
  GENRES, CONTROLLERS, BIOMES, TIMES, WEATHERS, PALETTES, SIZES, GOALS, BEHAVIOURS, SPEEDS, LOOKS, CREATURE_LOOKS, VEHICLE_LOOKS,
  PICKUP_LOOKS, PROP_LOOKS, GOAL_LOOKS, HAZARD_LOOKS, validateSpec, LOOKS_FOR, nearest, cleanText, type GameSpec, type EntitySpec,
} from './spec';
import { generateOffline, holdsForATime, looksNamed, wordStems, type OfflineResult } from './offline';

export const INTENT_ROLES = ['collect', 'catch', 'avoid', 'fight', 'friend', 'goal', 'hazard', 'powerup', 'scenery'] as const;
type Role = (typeof INTENT_ROLES)[number];

export interface IntentThing {
  name: string;
  role: Role;
  look: string;
  count: number;
  behaviour: string;
  speed: string;
  /** Name of another thing these stay around ("guards the gold"), or empty. */
  near: string;
  /** What a friend says, or empty. */
  says: string;
}

export interface Intent {
  /** One sentence: the game as the model understood it (shown to the user). */
  summary: string;
  genre: string;
  camera: string;
  player: { look: string; name: string };
  place: string;
  time: string;
  weather: string;
  mood: string;
  size: string;
  goal: string;
  thenReach: boolean;
  /** Seconds, 0 for none. */
  timeLimit: number;
  lives: number;
  things: IntentThing[];
  title: string;
  /** A question to ask when the prompt is truly unclear, else empty. */
  question: string;
  /** Two to four short answers to the question (words to add to the prompt). */
  options: string[];
}

const en = (values: readonly string[]) => ({ type: 'string', enum: [...values] });
const str = { type: 'string' };
const obj = (properties: Record<string, unknown>) => ({ type: 'object', properties, required: Object.keys(properties), additionalProperties: false });

/** JSON Schema the model's answer is constrained to (grammar-constrained decoding, so always valid JSON). */
export const intentSchema = obj({
  summary: str,
  genre: en(GENRES),
  camera: en(CONTROLLERS),
  player: obj({ look: en([...CREATURE_LOOKS, ...VEHICLE_LOOKS]), name: str }),
  place: en(BIOMES),
  time: en(TIMES),
  weather: en(WEATHERS),
  mood: en(PALETTES),
  size: en(SIZES),
  goal: en(GOALS),
  thenReach: { type: 'boolean' },
  timeLimit: { type: 'integer' },
  lives: { type: 'integer' },
  things: {
    type: 'array',
    items: obj({ name: str, role: en(INTENT_ROLES), look: en(LOOKS), count: { type: 'integer' }, behaviour: en(BEHAVIOURS), speed: en(SPEEDS), near: str, says: str }),
  },
  title: str,
  question: str,
  options: { type: 'array', items: str },
});

/** The instructions the model gets (kept short: every token here is read on every request). */
export function intentSystemPrompt(): string {
  return [
    'You turn a short game description into a JSON form for a small 3D game engine. Answer with the JSON only.',
    'Rules:',
    '- Use only the allowed values. Pick the closest one for anything not listed (a squirrel is a "mouse", a unicorn is a "deer", a girl, boy or person is an "explorer", treasure to collect is "coin", a jungle is "forest", a castle is "dungeon").',
    '- player.look is who the player is. Never put the player in things.',
    '- things are the other parts of the game with a role: collect (pick up), catch (runs away, you grab it), avoid (an enemy that hurts you), fight (an enemy you defeat), friend (talks to you, give "says"), goal (where you finish), hazard (a trap or lava), powerup, scenery (trees, rocks, houses).',
    '- Respect negation: if the description says "no X" or "without X", leave X out. If it says no enemies, add no avoid or fight things.',
    '- "friendly", "helpful", "kind" creatures are friends, not enemies.',
    '- count: use the number given; otherwise 1 for a single thing, 8 to 12 for things to collect, 3 to 5 for enemies, 10 to 20 for scenery.',
    '- near: if one thing guards or sits by another, put the other thing\'s name; else "".',
    '- goal: collect (get all pickups), reach (get to the goal), survive (last the time), defeat (beat the enemies), race (gates then finish), score.',
    '- timeLimit in seconds (0 if none), lives 1 to 5 (3 if not said).',
    '- camera: third-person unless the description says first-person, top-down, side-scrolling (side-scroller) or a vehicle is driven (vehicle).',
    '- title: a short catchy game title.',
    '- question: only if the description is so vague that you cannot tell what the game is (for example "make a game"), ask one short question and give 2 to 4 short options; otherwise "" and [].',
  ].join('\n');
}

/** Two worked examples, sent as earlier turns; they teach the shape better than more rules would. */
export const INTENT_EXAMPLES: { user: string; intent: Intent }[] = [
  {
    user: 'a squirrel gathers 10 acorns in an autumn park while a hungry owl hunts it, no timer',
    intent: {
      summary: 'You are a squirrel collecting 10 acorns in a park in autumn while an owl hunts you.', genre: 'collect', camera: 'third-person',
      player: { look: 'mouse', name: 'Squirrel' }, place: 'meadow', time: 'day', weather: 'clear', mood: 'warm', size: 'medium', goal: 'collect', thenReach: false, timeLimit: 0, lives: 3,
      things: [
        { name: 'Acorns', role: 'collect', look: 'berry', count: 10, behaviour: 'idle', speed: 'normal', near: '', says: '' },
        { name: 'Owl', role: 'avoid', look: 'bird', count: 1, behaviour: 'chase', speed: 'normal', near: '', says: '' },
        { name: 'Trees', role: 'scenery', look: 'tree', count: 16, behaviour: 'idle', speed: 'normal', near: '', says: '' },
      ],
      title: 'Acorn Dash', question: '', options: [],
    },
  },
  {
    user: 'a knight sneaks into a castle where two dragons guard the treasure chest, a friendly ghost gives hints, no other enemies',
    intent: {
      summary: 'You are a knight sneaking through a castle to a chest guarded by two dragons; a friendly ghost helps.', genre: 'stealth', camera: 'third-person',
      player: { look: 'knight', name: 'Knight' }, place: 'dungeon', time: 'night', weather: 'clear', mood: 'dark', size: 'medium', goal: 'reach', thenReach: false, timeLimit: 0, lives: 3,
      things: [
        { name: 'Treasure chest', role: 'goal', look: 'chest', count: 1, behaviour: 'idle', speed: 'normal', near: '', says: '' },
        { name: 'Dragons', role: 'avoid', look: 'dragon', count: 2, behaviour: 'guard', speed: 'normal', near: 'Treasure chest', says: '' },
        { name: 'Ghost', role: 'friend', look: 'ghost', count: 1, behaviour: 'idle', speed: 'normal', near: '', says: 'The dragons sleep with one eye open. Go around the pillars.' },
        { name: 'Pillars', role: 'scenery', look: 'pillar', count: 10, behaviour: 'idle', speed: 'normal', near: '', says: '' },
      ],
      title: 'The Dragon Vault', question: '', options: [],
    },
  },
];

const ROLE_KIND: Record<Role, EntitySpec['kind']> = { collect: 'pickup', catch: 'pickup', avoid: 'enemy', fight: 'enemy', friend: 'npc', goal: 'goal', hazard: 'hazard', powerup: 'powerup', scenery: 'prop' };

/** Reads the model's text as an intent; anything missing or out of range is filled or snapped (never throws). */
export function parseIntent(text: string): Intent | null {
  let raw: any;
  try { raw = JSON.parse(text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1)); } catch { return null; }
  if (!raw || typeof raw !== 'object') return null;
  const int = (v: unknown, lo: number, hi: number, d: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.max(lo, Math.min(hi, Math.round(v))) : d);
  const things: IntentThing[] = (Array.isArray(raw.things) ? raw.things : []).slice(0, 16).filter((t: any) => t && typeof t === 'object').map((t: any) => ({
    name: cleanText(t.name, 40),
    role: nearest(t.role, INTENT_ROLES, 'scenery'),
    look: nearest(t.look, LOOKS, 'rock'),
    count: int(t.count, 1, 40, 1),
    behaviour: nearest(t.behaviour, BEHAVIOURS, 'idle'),
    speed: nearest(t.speed, SPEEDS, 'normal'),
    near: cleanText(t.near, 40),
    says: cleanText(t.says, 160),
  }));
  return {
    summary: cleanText(raw.summary, 200),
    genre: nearest(raw.genre, GENRES, 'collect'),
    camera: nearest(raw.camera, CONTROLLERS, 'third-person'),
    player: { look: nearest(raw.player?.look, [...CREATURE_LOOKS, ...VEHICLE_LOOKS], 'robot'), name: cleanText(raw.player?.name, 40) },
    place: nearest(raw.place, BIOMES, 'meadow'),
    time: nearest(raw.time, TIMES, 'day'),
    weather: nearest(raw.weather, WEATHERS, 'clear'),
    mood: nearest(raw.mood, PALETTES, 'natural'),
    size: nearest(raw.size, SIZES, 'medium'),
    goal: nearest(raw.goal, GOALS, 'collect'),
    thenReach: raw.thenReach === true,
    timeLimit: int(raw.timeLimit, 0, 1800, 0),
    lives: int(raw.lives, 1, 9, 3),
    things,
    title: cleanText(raw.title, 60),
    question: cleanText(raw.question, 160),
    options: (Array.isArray(raw.options) ? raw.options : []).map((o: unknown) => cleanText(o, 60)).filter(Boolean).slice(0, 4),
  };
}

/** The intent as a plain-words prompt in the phrasing the offline reader knows exactly (shown to the user, editable). */
export function intentToPrompt(it: Intent): string {
  const parts: string[] = [];
  const cam = { 'third-person': 'third-person', 'first-person': 'first-person', 'top-down': 'top-down', 'side-scroller': 'side-scrolling platformer', vehicle: '' }[it.camera as GameSpec['player']['controller']];
  if (cam) parts.push(cam);
  parts.push(`play as a ${it.player.look}`);
  parts.push(`in a ${it.size} ${it.place} at ${it.time}${it.weather !== 'clear' ? ', ' + it.weather : ''}`);
  for (const t of it.things) {
    const n = t.count > 1 ? `${t.count} ${t.look}s` : `the ${t.look}`;
    if (t.role === 'collect') parts.push(`collect ${n}`);
    else if (t.role === 'catch') parts.push(`catch ${n}`);
    else if (t.role === 'avoid') parts.push(`avoid ${n}`);
    else if (t.role === 'fight') parts.push(`defeat ${n}`);
    else if (t.role === 'friend') parts.push(`talk to the friendly ${t.look}`);
    else if (t.role === 'goal') parts.push(`reach the ${t.look}`);
  }
  if (it.timeLimit) parts.push(`${it.timeLimit} seconds`);
  parts.push(`${it.lives} lives`);
  return parts.join(', ');
}

const KIND_ROLE: Record<EntitySpec['kind'], Role> = { pickup: 'collect', enemy: 'avoid', npc: 'friend', goal: 'goal', hazard: 'hazard', powerup: 'powerup', prop: 'scenery', checkpoint: 'scenery' };

/**
 * Grounding. A small model reads loosely: on the test prompts "a girl" became a goblin, "zaps 10 bugs" became 10
 * crystals to collect, "survive zombies" made the player a hovercraft, gems to collect became power-ups, and it added
 * timers nobody asked for. So wherever the offline reader found something in the prompt's own words (a noun it knows,
 * a number, a place or time word, a camera), that reading wins. The model keeps what the reader could not place:
 * words it does not know, names, titles, what friends say. Every change is listed in `fixes`.
 */
export function groundIntent(prompt: string, it: Intent): { intent: Intent; fixes: string[] } {
  const g: Intent = JSON.parse(JSON.stringify(it));
  const fixes: string[] = [];
  const off = generateOffline(prompt);
  const d = off.detected;
  const named = looksNamed(prompt);
  const words = wordStems(prompt);
  const set = <K extends keyof Intent>(k: K, v: Intent[K], why: string) => { if (g[k] !== v) { fixes.push(`${String(k)}: ${String(g[k])} -> ${String(v)} (${why})`); g[k] = v; } };
  const sayWords = (name: string) => name.toLowerCase().split(/[^a-z0-9-]+/).filter((w) => w.length > 2 && words.has(w));

  const vehicle = (l: string) => (VEHICLE_LOOKS as readonly string[]).includes(l);
  // "make a game": the reader found nothing to check against, so the model's invention stands
  if (!d.playerLook && !d.entities.length && !d.biome && !d.controller) {
    if (vehicle(g.player.look)) set('camera', 'vehicle', 'the player drives');
    else if (g.camera === 'vehicle') set('camera', 'third-person', 'the player does not drive');
    return { intent: g, fixes };
  }
  // who you play
  const wantPlayer = d.playerLook ?? (named.has(g.player.look) ? g.player.look : off.spec.player.look);
  if (wantPlayer !== g.player.look) { fixes.push(`player: ${g.player.look} -> ${wantPlayer} (${d.playerLook ? 'the prompt names it' : 'the prompt does not name a ' + g.player.look})`); g.player.look = wantPlayer; if (!d.playerLook) g.player.name = ''; }
  if (d.controller) set('camera', d.controller, 'the prompt says so');
  else if (vehicle(g.player.look)) set('camera', 'vehicle', 'the player drives');
  else if (g.camera === 'vehicle') set('camera', 'third-person', 'the player does not drive');

  // where and when
  if (d.biome) set('place', d.biome, 'place word in the prompt');
  if (d.time) set('time', d.time, 'time word in the prompt');
  if (d.weather) set('weather', d.weather, 'weather word in the prompt');
  if (d.palette) set('mood', d.palette, 'mood word in the prompt');
  if (d.size) set('size', d.size, 'size word in the prompt');
  if (d.genre) set('genre', d.genre, 'the prompt\'s verbs');
  if (d.timeLimit !== undefined) set('timeLimit', d.timeLimit, 'the prompt gives the time');
  else if (g.timeLimit && !/\b(seconds?|secs?|minutes?|mins?|timer|time limit|clock|hurry|quick(ly)?|before|until|race against)\b/i.test(prompt)) set('timeLimit', 0, 'no time limit asked for');
  if (d.lives !== undefined) set('lives', d.lives, 'the prompt gives the lives');
  else if (!/\b(lives|life|hearts?)\b/i.test(prompt)) set('lives', 3, 'no lives asked for');

  // the things the reader recognised keep their look and role; the same thing is found by look or by its name
  const attack = !!off.spec.player.attack;
  for (const e of d.entities) {
    if (e.kind === 'prop' || e.kind === 'checkpoint') continue;
    // "a castle", "a jungle temple", "a cave" name the place far more often than a goal to reach: never add a goal
    // the model did not give (the measured run gained a door for "castle" and a den for "cave")
    if (e.kind === 'goal' && !g.things.some((x) => x.look === e.look)) continue;
    const t = g.things.find((x) => x.look === e.look) ?? g.things.find((x) => looksNamed(x.name).has(e.look));
    const role: Role = e.kind === 'enemy' ? (t?.role === 'fight' || (attack && t?.role !== 'avoid') ? 'fight' : 'avoid') : e.kind === 'pickup' ? (t?.role === 'catch' || e.behaviour === 'flee' ? 'catch' : 'collect') : KIND_ROLE[e.kind];
    if (!t) {
      g.things.push({ name: e.name, role, look: e.look, count: e.count, behaviour: e.behaviour ?? 'idle', speed: e.speed ?? 'normal', near: '', says: '' });
      fixes.push(`added ${e.name} (${role}, ${e.look} x${e.count}): the prompt names it`);
      continue;
    }
    if (t.look !== e.look) { fixes.push(`${t.name || t.look}: look ${t.look} -> ${e.look}`); t.look = e.look; }
    if (ROLE_KIND[t.role as Role] !== e.kind) { fixes.push(`${t.name || t.look}: ${t.role} -> ${role}`); t.role = role; }
  }
  // things the prompt never mentions, in name or look, are the model's invention (scenery may be added freely)
  g.things = g.things.filter((t) => {
    if (t.role === 'scenery' || named.has(t.look) || sayWords(t.name).length) return true;
    fixes.push(`dropped ${t.name || t.look} (${t.role}): not in the prompt`);
    return false;
  });
  if (d.peaceful) g.things = g.things.filter((t) => { const bad = t.role === 'avoid' || t.role === 'fight'; if (bad) fixes.push(`dropped ${t.name || t.look}: the prompt says no enemies`); return !bad; });

  // the goal follows what is left
  if (/\bsurviv/i.test(prompt) && g.goal !== 'survive') set('goal', 'survive', 'the prompt says survive');
  else if (holdsForATime(prompt) && g.goal !== 'survive') set('goal', 'survive', 'the prompt holds out for a set time');
  else if (g.goal === 'collect' && !g.things.some((t) => t.role === 'collect' || t.role === 'catch')) set('goal', off.spec.rules.goal, 'nothing to collect');
  else if (g.goal === 'defeat' && !g.things.some((t) => t.role === 'fight')) set('goal', off.spec.rules.goal, 'nothing to defeat');
  return { intent: g, fixes };
}

export interface IntentResult extends OfflineResult { intent: Intent; plain: string }

/**
 * Intent -> spec. The plain-words version goes through the offline reader (templates, scenery, HUD, sound,
 * titles all come from there), then the intent's own fields are laid on top, and `validateSpec` checks it.
 */
export function specFromIntent(prompt: string, modelIntent: Intent): IntentResult {
  const { intent: it, fixes } = groundIntent(prompt, modelIntent);
  const plain = intentToPrompt(it);
  const base = generateOffline(plain);
  const s: GameSpec = JSON.parse(JSON.stringify(base.spec));
  const notes = [`model read it as: ${it.summary || plain}`, ...fixes.map((f) => 'checked against the words: ' + f)];
  s.prompt = prompt.slice(0, 600);
  s.genre = it.genre as GameSpec['genre'];
  s.player.controller = it.camera as GameSpec['player']['controller'];
  s.player.look = it.player.look as GameSpec['player']['look'];
  if (it.player.name) s.player.name = it.player.name;
  s.world.biome = it.place as GameSpec['world']['biome'];
  s.world.time = it.time as GameSpec['world']['time'];
  s.world.weather = it.weather as GameSpec['world']['weather'];
  s.world.palette = it.mood as GameSpec['world']['palette'];
  s.world.size = it.size as GameSpec['world']['size'];
  if (s.player.controller === 'side-scroller') s.world.kind = 'platforms';
  else if (it.goal === 'race') s.world.kind = 'track';
  else if (s.world.kind === 'platforms') s.world.kind = 'open';
  s.rules.goal = it.goal as GameSpec['rules']['goal'];
  s.rules.thenReach = it.thenReach && it.goal === 'collect';
  s.rules.timeLimit = it.goal === 'survive' && !it.timeLimit ? 90 : it.timeLimit;
  s.rules.lives = it.lives;
  if (it.goal === 'defeat' || it.things.some((t) => t.role === 'fight')) s.player.attack = true;

  // the model's things replace what the plain reading found for the same kind and look
  const named = new Map<string, EntitySpec>();
  for (const t of it.things) {
    const kind = ROLE_KIND[t.role as Role];
    let look = t.look;
    if (!LOOKS_FOR[kind].includes(look)) {
      const fallback = { pickup: PICKUP_LOOKS[1], powerup: 'heart', enemy: 'slime', npc: 'explorer', prop: PROP_LOOKS[5], hazard: HAZARD_LOOKS[0], goal: GOAL_LOOKS[0], checkpoint: 'ring' }[kind];
      notes.push(`${t.name || t.look}: look ${t.look} does not suit a ${kind}, used ${fallback}`);
      look = fallback;
    }
    let e = s.entities.find((x) => x.kind === kind && x.look === look && !named.has(x.name));
    if (!e) { e = { name: t.name || look, kind, look: look as EntitySpec['look'], count: t.count, placement: kind === 'goal' ? 'far' : 'scattered' }; s.entities.push(e); }
    const oldName = e.name;
    if (t.name) e.name = t.name.charAt(0).toUpperCase() + t.name.slice(1);
    for (const sc of s.scripts) if (sc.target === oldName) sc.target = e.name;
    e.count = kind === 'goal' ? 1 : t.count;
    if (kind === 'enemy') e.behaviour = (t.behaviour === 'idle' ? 'chase' : t.behaviour) as EntitySpec['behaviour'];
    if (t.role === 'catch') e.behaviour = 'flee';
    if (t.role === 'fight') e.value = e.value ?? 10;
    if (t.speed !== 'normal') e.speed = t.speed as EntitySpec['speed'];
    if (kind === 'npc' && t.says) e.lines = t.says.split(/(?<=[.!?])\s+/).filter(Boolean).slice(0, 4);
    named.set(e.name, e);
    if (t.near) (e as any)._near = t.near;
  }
  // "near" names a thing by the model's name: point it at that group
  for (const e of s.entities) {
    const want: string | undefined = (e as any)._near;
    delete (e as any)._near;
    if (!want) continue;
    const t = s.entities.find((x) => x !== e && x.name.toLowerCase() === want.toLowerCase()) ?? s.entities.find((x) => x !== e && x.name.toLowerCase().includes(want.toLowerCase()));
    if (t) e.near = t.name;
  }
  // with no enemies in the intent, none from templates either
  if (!it.things.some((t) => t.role === 'avoid' || t.role === 'fight') && it.goal !== 'defeat' && it.goal !== 'survive') s.entities = s.entities.filter((e) => e.kind !== 'enemy');
  if (it.title) { s.title = it.title; s.ui.title = it.title; }
  s.ui.subtitle = cleanText(prompt, 150);
  if (!s.ui.hud.includes('lives') && s.entities.some((e) => e.kind === 'enemy' || e.kind === 'hazard')) s.ui.hud.push('lives');
  if (s.rules.timeLimit && !s.ui.hud.includes('timer')) s.ui.hud.push('timer');
  const v = validateSpec(s);
  return { spec: v.spec, detected: base.detected, notes: [...notes, ...base.notes.map((n) => 'plain reading: ' + n)], repairs: v.repairs, intent: it, plain };
}
