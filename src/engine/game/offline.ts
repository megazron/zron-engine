/**
 * The offline text-to-game generator: a deterministic, rule-based reading of the prompt. It looks for
 * known words (genres, controls, creatures, things to collect, places, times, weather, moods, numbers),
 * works out who is the player, what is to be collected or avoided, maps that onto a genre template and the
 * behaviour library, and returns a valid spec. Same prompt, same spec, every time. No network, no account.
 *
 * It does not understand language; it matches words. What it does not recognise it leaves to the template.
 */
import { validateSpec, defaultSpec, type GameSpec, type EntitySpec } from './spec';

/** What the parser found in the prompt itself (as opposed to what came from templates and defaults). */
export interface Detected {
  genre?: GameSpec['genre'];
  biome?: GameSpec['world']['biome'];
  time?: GameSpec['world']['time'];
  weather?: GameSpec['world']['weather'];
  palette?: GameSpec['world']['palette'];
  size?: GameSpec['world']['size'];
  kind?: GameSpec['world']['kind'];
  cycle?: GameSpec['world']['cycle'];
  controller?: GameSpec['player']['controller'];
  playerLook?: GameSpec['player']['look'];
  timeLimit?: number;
  lives?: number;
  entities: EntitySpec[];
  /** The prompt asked for no enemies ("no enemies", "without monsters"). */
  peaceful?: boolean;
}

export interface OfflineResult {
  spec: GameSpec;
  detected: Detected;
  /** What the parser recognised, in plain words ("fox -> player look fox"). */
  notes: string[];
  repairs: string[];
}

type Kind = EntitySpec['kind'];

/** Word -> look. Plurals are handled by `stem`. */
const CREATURES: Record<string, string> = {
  robot: 'robot', android: 'robot', mech: 'robot', fox: 'fox', vixen: 'fox', wolf: 'wolf', wolve: 'wolf', hound: 'wolf', coyote: 'wolf', cat: 'cat', kitten: 'cat', kitty: 'cat', tiger: 'cat', lion: 'cat',
  unicorn: 'deer', horse: 'deer', pony: 'deer', ponie: 'deer', goat: 'deer',
  dog: 'dog', puppy: 'dog', pup: 'dog', rabbit: 'rabbit', bunny: 'rabbit', bunnie: 'rabbit', hare: 'rabbit', deer: 'deer', stag: 'deer', elk: 'deer', bear: 'bear', boar: 'boar', pig: 'boar', hog: 'boar',
  mouse: 'mouse', mice: 'mouse', rat: 'mouse', hamster: 'mouse', squirrel: 'mouse', knight: 'knight', guard: 'knight', soldier: 'knight', warrior: 'knight', paladin: 'knight', wizard: 'wizard', mage: 'wizard', witch: 'wizard', sorcerer: 'wizard',
  explorer: 'explorer', adventurer: 'explorer', hero: 'explorer', heroine: 'explorer', kid: 'explorer', girl: 'explorer', boy: 'explorer', villager: 'explorer', farmer: 'explorer', person: 'explorer', people: 'explorer', ranger: 'explorer', scientist: 'explorer', astronaut: 'explorer', pirate: 'explorer', ninja: 'explorer', thief: 'explorer', man: 'explorer', woman: 'explorer', child: 'explorer', children: 'explorer',
  goblin: 'goblin', orc: 'goblin', troll: 'goblin', imp: 'goblin', gnome: 'goblin', skeleton: 'skeleton', zombie: 'zombie', undead: 'zombie', mummy: 'zombie', alien: 'alien', martian: 'alien', penguin: 'penguin', ghost: 'ghost', spirit: 'ghost', phantom: 'ghost', spectre: 'ghost', specter: 'ghost', wraith: 'ghost',
  slime: 'slime', blob: 'slime', jelly: 'slime', spider: 'spider', scorpion: 'spider', beetle: 'spider', bug: 'spider', crab: 'spider', ant: 'spider', bat: 'bat', bird: 'bird', crow: 'bird', raven: 'bird', owl: 'bird', eagle: 'bird', hawk: 'bird', seagull: 'bird', gull: 'bird', parrot: 'bird',
  bee: 'bee', wasp: 'bee', hornet: 'bee', drone: 'drone', sentry: 'drone', turret: 'drone', dragon: 'dragon', wyvern: 'dragon', dinosaur: 'dragon', dino: 'dragon', lizard: 'dragon', chicken: 'chicken', hen: 'chicken', chick: 'chicken', duck: 'chicken', sheep: 'boar', cow: 'bear', monster: 'goblin', creature: 'slime', beast: 'bear', yeti: 'bear',
};
const VEHICLES: Record<string, string> = { car: 'car', racer: 'car', racecar: 'car', kart: 'kart', 'go-kart': 'kart', buggy: 'kart', truck: 'truck', van: 'truck', jeep: 'truck', tractor: 'truck', hovercraft: 'hovercraft', hoverbike: 'hovercraft', bike: 'hovercraft', motorbike: 'hovercraft', spaceship: 'spaceship', starship: 'spaceship', rocket: 'spaceship', ufo: 'spaceship', saucer: 'spaceship', boat: 'hovercraft' };
const PICKUPS: Record<string, string> = {
  berry: 'berry', berrie: 'berry', cherry: 'berry', cherrie: 'berry', grape: 'berry', gem: 'gem', jewel: 'gem', diamond: 'gem', ruby: 'gem', rubie: 'gem', emerald: 'gem', sapphire: 'gem', coin: 'coin', gold: 'coin', treasure: 'coin', money: 'coin', doubloon: 'coin', token: 'coin',
  star: 'star', stardust: 'star', orb: 'orb', sphere: 'orb', wisp: 'orb', firefly: 'orb', fireflie: 'orb', light: 'orb', soul: 'orb', pearl: 'orb', bubble: 'orb', key: 'key', crystal: 'crystal', shard: 'crystal', mushroom: 'mushroom', shroom: 'mushroom', truffle: 'mushroom', flower: 'flower', petal: 'flower', rose: 'flower', seed: 'flower',
  battery: 'battery', batterie: 'battery', cell: 'cell', fuel: 'battery', canister: 'battery', part: 'battery', apple: 'apple', fruit: 'apple', pumpkin: 'apple', carrot: 'apple', food: 'apple', egg: 'egg', shell: 'shell', seashell: 'shell', fish: 'shell', heart: 'heart', bolt: 'bolt', spark: 'bolt', relic: 'crystal', artifact: 'crystal', artefact: 'crystal', idol: 'crystal', scroll: 'key', book: 'key', letter: 'key', map: 'key', candy: 'berry', candie: 'berry', cookie: 'coin', snowflake: 'star', acorn: 'berry', nut: 'berry', leaf: 'flower', leave: 'flower', sample: 'crystal', chip: 'battery', data: 'battery', hourglass: 'hourglass',
};
const PROPS: Record<string, string> = {
  tree: 'tree', oak: 'tree', pine: 'pine', fir: 'pine', spruce: 'pine', palm: 'palm', bush: 'bush', shrub: 'bush', hedge: 'bush', rock: 'rock', stone: 'rock', boulder: 'boulder', crate: 'crate', box: 'crate', barrel: 'barrel', pillar: 'pillar', column: 'pillar', ruin: 'ruin', wall: 'ruin', lamp: 'lamp', lantern: 'lamp', streetlight: 'lamp',
  house: 'house', hut: 'house', cottage: 'house', building: 'house', cabin: 'house', shop: 'house', tent: 'tent', cactus: 'cactus', cacti: 'cactus', fence: 'fence', statue: 'statue', campfire: 'campfire', bonfire: 'campfire', tower: 'tower', sign: 'sign', log: 'log', cone: 'cone', iceberg: 'ice', coral: 'coral', antenna: 'antenna', machine: 'machine', computer: 'machine', console: 'machine', reed: 'bush', grave: 'statue', tombstone: 'statue', gravestone: 'statue',
};
const HAZARDS: Record<string, string> = { spike: 'spikes', spikes: 'spikes', lava: 'lava', magma: 'lava', fire: 'fire', flame: 'fire', mine: 'mine', bomb: 'mine', trap: 'spikes', saw: 'saw', blade: 'saw', laser: 'laser', thorn: 'thorns', bramble: 'thorns', acid: 'acid', poison: 'acid', pit: 'lava', quicksand: 'acid', tar: 'acid' };
const GOALS: Record<string, string> = { portal: 'portal', gateway: 'portal', flag: 'flag', door: 'door', exit: 'door', gate: 'door', beacon: 'beacon', lighthouse: 'beacon', tower: 'beacon', den: 'den', home: 'den', burrow: 'den', nest: 'den', cave: 'den', base: 'den', camp: 'den', hive: 'den', ship: 'ship', spaceship: 'ship', rocket: 'ship', chest: 'chest', treasure: 'chest', vault: 'chest', finish: 'finish', 'finish-line': 'finish', goal: 'portal', castle: 'door', temple: 'door', shrine: 'beacon', altar: 'beacon', summit: 'flag', top: 'flag', end: 'flag' };
const POWER: Record<string, EntitySpec['effect']> = { 'power-up': 'speed', powerup: 'speed', boost: 'speed', turbo: 'speed', nitro: 'speed', shield: 'shield', armour: 'shield', armor: 'shield', health: 'health', potion: 'health', medkit: 'health', heart: 'health', clock: 'time', hourglass: 'time', spring: 'jump', feather: 'jump' };

const NUMBERS: Record<string, number> = { a: 1, an: 1, one: 1, single: 1, two: 2, pair: 2, couple: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, dozen: 12, fifteen: 15, twenty: 20, thirty: 30, forty: 40, fifty: 50, few: 3, several: 5, some: 6, many: 12, lots: 14, loads: 16, hundred: 40, hundreds: 40, dozens: 24, all: 0, every: 0 };

const COLOURS: Record<string, string> = { red: '#e04848', crimson: '#c42a3a', orange: '#f08a2c', amber: '#ffc23d', yellow: '#f5d442', golden: '#f2c14e', gold: '#f2c14e', green: '#4cc76a', emerald: '#2fbf71', lime: '#9be15d', teal: '#2ab3a6', cyan: '#3ad6f0', blue: '#3c7ff0', azure: '#3ca0f0', navy: '#2b4a9a', purple: '#9a5cf0', violet: '#8a5cf0', pink: '#f57ab6', magenta: '#e04cc8', white: '#eef2f6', silver: '#c6ccd6', grey: '#8a929e', gray: '#8a929e', black: '#2a2e36', brown: '#8a5a35', rainbow: '#f57ab6' };

const has = (t: string, re: RegExp) => re.test(t);

/** "berries" -> "berry", "wolves" -> "wolve" (looked up as such), "foxes" -> "fox". */
function stem(w: string): string[] {
  const out = [w];
  if (w.endsWith('ies')) out.push(w.slice(0, -3) + 'y', w.slice(0, -1));
  if (w.endsWith('ves')) out.push(w.slice(0, -3) + 'f', w.slice(0, -1));
  if (w.endsWith('es')) out.push(w.slice(0, -2));
  if (w.endsWith('s')) out.push(w.slice(0, -1));
  return out;
}
function lookup(dict: Record<string, string>, w: string): string | undefined {
  for (const s of stem(w)) if (dict[s]) return dict[s];
  return undefined;
}

/** Every look the prompt's own words name ("girls" -> explorer, "acorns" -> berry), for checking a model's reading. */
export function looksNamed(text: string): Set<string> {
  const out = new Set<string>();
  for (const w of text.toLowerCase().replace(/[^a-z0-9\s-]/g, ' ').split(/\s+/).filter(Boolean)) {
    for (const d of [CREATURES, VEHICLES, PICKUPS, PROPS, HAZARDS, GOALS]) { const l = lookup(d, w); if (l) out.add(l); }
  }
  return out;
}

/** The prompt's words with simple plurals taken off ("wolves" gives wolve, wolf), for "did the prompt say this?". */
export function wordStems(text: string): Set<string> {
  const out = new Set<string>();
  for (const w of text.toLowerCase().replace(/[^a-z0-9\s-]/g, ' ').split(/\s+/).filter(Boolean)) for (const s of stem(w)) out.add(s);
  return out;
}

/** A small string hash, so the seed (and so the layout) follows the prompt. */
export function hashString(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return (h >>> 0) % 2147483647;
}

const ROLE_ENEMY = /^(avoid|avoiding|dodge|dodging|escape|escaping|evade|evading|from|by|fight|fighting|defeat|defeating|destroy|destroying|kill|killing|beat|beating|zap|zapping|shoot|shooting|stomp|stomping|survive|surviving|outrun|outrunning|beware|hunted|chased|enemy|enemies|hostile|against|vs|versus|battle|battling|sneak|past|without)$/;
const ROLE_PICKUP = /^(collect|collecting|collects|gather|gathering|gathers|find|finding|finds|grab|grabbing|grabs|pick|picking|picks|catch|catching|catches|save|saving|saves|rescue|rescuing|rescues|harvest|harvesting|eat|eating|eats|steal|stealing|steals|loot|looting|recover|recovering|retrieve|retrieving|hunt|hunting|hunts|deliver|delivering|chase|chasing|chases|herd|herding|feed|feeding)$/;
const ROLE_NPC = /^(talk|talking|meet|meeting|help|helping|visit|visiting|ask|asking|with|friendly)$/;
const ROLE_PLAYER = /^(as|where|you|play|playing|control|controlling|starring|about)$/;
const ROLE_GOAL = /^(reach|reaching|reaches|to|into|enter|entering|get|getting|return|returning|returns|back|towards|toward|at|exit|exits|escape|finish)$/;

const UNITS: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9 };
const TEENS: Record<string, number> = { ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19 };
const TENS: Record<string, number> = { twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90 };

/**
 * Writes quantities as digits so the rest of the reader sees one number: "twenty-five" -> 25, "half a dozen" -> 6,
 * "a dozen" -> 12, "a couple of" -> 2, "3 to 5" / "3-5" / "between 3 and 5" -> 4, "a hundred" -> 100.
 */
export function normaliseNumbers(text: string): string {
  let t = text;
  t = t.replace(/\bhalf a dozen\b/g, '6').replace(/\b(a|one) dozen\b/g, '12').replace(/\b(two|2) dozen\b/g, '24').replace(/\ba couple of\b/g, '2').replace(/\b(a|one) hundred\b/g, '100');
  t = t.replace(new RegExp(`\\b(${Object.keys(TENS).join('|')})[- ](${Object.keys(UNITS).join('|')})\\b`, 'g'), (_m, a, b) => String(TENS[a] + UNITS[b]));
  t = t.replace(new RegExp(`\\b(${[...Object.keys(TEENS), ...Object.keys(TENS)].join('|')})\\b`, 'g'), (m) => String(TEENS[m] ?? TENS[m]));
  const mid = (a: string, b: string) => String(Math.round((Number(a) + Number(b)) / 2));
  t = t.replace(/\bbetween (\d+) and (\d+)\b/g, (_m, a, b) => mid(a, b));
  t = t.replace(/\b(\d+) ?(?:to|-|or) ?(\d+)\b(?! ?(?:seconds?|secs?|minutes?|mins?|s)\b)/g, (_m, a, b) => mid(a, b));
  return t;
}

/** Words that make a creature a friend (NPC) or a foe when they stand right before it. */
const FRIENDLY = /^(friendly|kind|helpful|nice|gentle|tame|harmless|peaceful|wise|talking|chatty|good|wizened)$/;
const HOSTILE = /^(evil|angry|hungry|mean|hostile|wild|killer|deadly|vicious|rabid|undead|enemy|cursed|savage|fierce|monstrous|bloodthirsty|feral|rogue|haunted|possessed)$/;
/** Verbs after a creature that make it an enemy (with a behaviour) or a friend. */
const AFTER_ENEMY: [RegExp, EntitySpec['behaviour']][] = [
  [/^(guard|guards|guarding|guarded|protect|protects|protecting|watch|watches|watching)$/, 'guard'],
  [/^(patrol|patrols|patrolling)$/, 'patrol'],
  [/^(shoot|shoots|shooting|throw|throws|throwing|spit|spits|fire|fires)$/, 'shoot'],
  [/^(roam|roams|roaming|wander|wanders|wandering|prowl|prowls|lurk|lurks|lurking|drift|drifts)$/, 'wander'],
  [/^(chase|chases|chasing|hunt|hunts|hunting|attack|attacks|attacking|stalk|stalks|stalking|follow|follows|bite|bites|want|wants|try|tries|charge|charges|swarm|swarms|steal|steals|block|blocks)$/, 'chase'],
];
const AFTER_NPC = /^(help|helps|helping|guide|guides|give|gives|giving|tell|tells|telling|say|says|saying|sell|sells|teach|teaches|welcome|welcomes|need|needs|asks|ask|explain|explains|knows|lives|waits|waiting)$/;
const SKIP_AFTER = /^(who|that|which|will|can|always|also|often|sometimes|try|tries|to|that|then|and)$/;
/** Words that mean "every enemy" for negation: "no enemies", "without monsters". */
const THREAT_WORDS = /^(enemies|enemy|monsters?|baddies|villains?|foes?|threats?|danger|dangers|combat|fighting|violence|anyone|anything|nobody|baddy)$/;
const HAZARD_WORDS = /^(hazards?|traps?|obstacles?)$/;

/** A defend / protect / hold verb with a time span: the player holds out for that long ("guard the gate for 60 s"). */
export function holdsForATime(text: string): boolean {
  const t = ' ' + text.toLowerCase().replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ') + ' ';
  const hold = /\b(defend|defends|defending|protect|protects|protecting|guard the|guards the|guarding the|guard its|guards its|guard his|guards his|guard her|guards her|guard their|hold off|holds off|holding off|hold the|holds the|hold back|fend off|fends off|repel|repels|withstand|withstands|keep (the |your |its |his |her |their )?[a-z]+ safe|keeps (the |its |his |her |their )?[a-z]+ safe|stay alive|stays alive|hold out|holds out|outlast|outlasts)\b/;
  const span = /\b(for|during|over|in|lasting)( the next| about| at least)? (\d+|a|an|one|two|three|four|five|six|ten|ninety|sixty|thirty)( and a half)? (seconds?|secs?|s|minutes?|mins?|min)\b|\b(until|till|til) (dawn|morning|sunrise|daybreak|help arrives|help comes|the (timer|clock|time) runs out|time runs out|the end|rescue)\b|\b\d+ (seconds?|secs?|minutes?|mins?)\b/;
  return hold.test(t) && span.test(t);
}

/** Reads a prompt and returns a valid spec plus notes on what it recognised. */
export function generateOffline(prompt: string): OfflineResult {
  const notes: string[] = [];
  const note = (m: string) => notes.push(m);
  // clause marks stay as a "," word, so a verb in one clause does not give a role to a noun in the next
  const text = ' ' + normaliseNumbers(prompt.toLowerCase().replace(/[’']/g, "'").replace(/[,;:.!?]+(?=\s|$)/g, ' , ').replace(/[^a-z0-9'"#,\s-]/g, ' ').replace(/\s+/g, ' ')) + ' ';
  const words = text.trim().split(' ').filter(Boolean);
  const quoted = [...prompt.matchAll(/["“]([^"”]{2,160})["”]/g)].map((m) => m[1]);

  // ---- genre ----
  const score: Record<GameSpec['genre'], number> = { collect: 0, survival: 0, race: 0, platformer: 0, adventure: 0, arena: 0, escape: 0, stealth: 0 };
  const bump = (g: GameSpec['genre'], re: RegExp, k = 1) => { if (has(text, re)) score[g] += k; };
  bump('collect', /\b(collect|gather|find|grab|pick up|harvest|catch|loot)/, 2);
  bump('race', /\b(race|racing|racer|lap|laps|circuit|rally|drift|grand prix|time trial)\b/, 4);
  bump('race', /\b(drive|driving|car|cars|kart|karts|truck|track)\b/, 2);
  bump('platformer', /\b(platformer|platforming|platforms?|side[- ]?scroll\w*|2d|jump between|leap)\b/, 4);
  // "last" only as a verb of time ("last 3 minutes", "last the night"), not "the last gem"
  bump('survival', /\b(survive|survival|surviving|hold out|outlast|stay alive|until dawn|until morning|waves?|lasts? (for )?(\d+|a|an|one|two|three) (seconds?|secs?|minutes?|mins?|nights?|rounds?)|lasts? (until|till|the night)|last as long)\b/, 3);
  // "defends a tower for 2 minutes", "protect the village until dawn", "hold off the horde for 90 seconds": holding
  // something for a set time is surviving, not defeating everything (a wizard defending a tower got a defeat goal)
  if (holdsForATime(text)) score.survival += 6;
  // "drones that shoot lasers" describes the enemy, not what you do: it does not make the game a shooter
  const actText = text.replace(/\b(that|who|which|they|it)\s+(shoot|shoots|fire|fires|throw|throws|spit|spits|zap|zaps)\b/g, ' ');
  if (/\b(arena|fights?|fighting|battles?|defeats?|destroys?|kills?|zaps?|shoots?|shooter|blasts?|beat up|beats up|smash|smashes|stomps?|brawl|combat|boss)\b/.test(actText)) score.arena += 3;
  // "collect 12 stars": a counted thing to collect is the main goal
  bump('collect', /\b(collect|gather|find|grab|pick up|harvest|catch|loot)s? (all )?(the )?\d+\b/, 2);
  bump('escape', /\b(escape|maze|labyrinth|prison|locked|break out|get out|dungeon|crypt|exit)\b/, 3);
  bump('stealth', /\b(sneak|sneaking|stealth|unseen|without being seen|guards?|spotted|hide|hiding|heist)\b/, 3);
  bump('adventure', /\b(talk|quest|villagers?|explore|exploring|adventure|npc|story|journey|help the|meet)\b/, 2);
  const det: Detected = { entities: [] };
  let genre = (Object.entries(score).sort((a, b) => b[1] - a[1])[0][1] > 0 ? Object.entries(score).sort((a, b) => b[1] - a[1])[0][0] : 'collect') as GameSpec['genre'];
  if (genre === 'arena' && score.survival >= score.arena && has(text, /\bsurviv/)) genre = 'survival';
  note(`genre: ${genre}`);
  if (Object.values(score).some((v) => v > 0)) det.genre = genre;
  const s = defaultSpec(genre);
  s.entities = [];
  s.prompt = prompt.slice(0, 600);
  s.seed = hashString(prompt.trim().toLowerCase());

  // ---- controls ----
  const ctrl: [RegExp, GameSpec['player']['controller']][] = [
    [/\b(first[- ]person|fps|first person|own eyes|eyes of)\b/, 'first-person'],
    [/\b(top[- ]down|overhead|bird'?s[- ]eye|twin[- ]stick|isometric|from above)\b/, 'top-down'],
    [/\b(side[- ]?scroll\w*|2d|platformer|side view)\b/, 'side-scroller'],
    [/\b(third[- ]person|over the shoulder)\b/, 'third-person'],
  ];
  for (const [re, c] of ctrl) if (has(text, re)) { s.player.controller = c; det.controller = c; note(`controls: ${c}`); break; }
  if (genre !== 'platformer' && s.player.controller === 'side-scroller' && !has(text, /side|2d|platformer/)) s.player.controller = 'third-person';

  // ---- nouns with roles ----
  interface Found { look: string; kind: Kind; word: string; count: number | null; i: number; glow: boolean; color?: string; speed?: EntitySpec['speed']; effect?: EntitySpec['effect']; behaviour?: EntitySpec['behaviour']; nearWord?: number }
  const found: Found[] = [];
  // ---- negation: "no wolves", "without enemies", "don't add any spiders" ----
  const negated = new Set<number>();
  let noThreats = false, noHazards = false;
  for (let i = 0; i < words.length; i++) {
    const w = words[i], n1 = words[i + 1] ?? '', n2 = words[i + 2] ?? '';
    let start = -1;
    if (/^(no|zero|without|nor)$/.test(w) && !/^(one|more|longer|matter|way|time|timer|need|being|getting|touching|waking|making|letting|jumping|music)$/.test(n1) && !/ing$/.test(n1)) start = i + 1;
    else if (/^(not|never|don't|dont|doesn't|doesnt)$/.test(w) && /^(any|want|need|add|include|put|have|like)$/.test(n1)) start = i + 2;
    else if (w === 'do' && n1 === 'not' && /^(want|need|add|include|put|have|like)$/.test(n2)) start = i + 3;
    if (start < 0) continue;
    // the negated noun is within the next three words ("no scary wolves", "without any of the goblins")
    for (let j = start; j < Math.min(words.length, start + 4); j++) {
      const x = words[j];
      if (x === ',' || (/^(and|but|then|while|so|because|to|is|are|with)$/.test(x) && j > start)) break;
      // "no other enemies" keeps the ones already named
      if (THREAT_WORDS.test(x)) { if (!words.slice(start, j).some((y) => /^(other|extra|further|additional|new)$/.test(y))) noThreats = true; break; }
      if (HAZARD_WORDS.test(x)) { noHazards = true; break; }
      if (lookup(CREATURES, x) || lookup(PICKUPS, x) || lookup(PROPS, x) || HAZARDS[x] || lookup(HAZARDS, x) || lookup(VEHICLES, x)) { negated.add(j); break; }
    }
  }
  if (noThreats) note('no enemies (you said so)');
  let playerLook: string | null = null;
  const roleAt = (i: number): Kind | 'player' | null => {
    // look back up to five words for a verb that gives the noun a role
    for (let j = i - 1; j >= Math.max(0, i - 5); j--) {
      const w = words[j];
      if (w === ',') break;
      // "play as a fox", "where you"; but "where two dragons" counts dragons, it does not name the player
      if (ROLE_PLAYER.test(w) && (j === i - 1 || (j === i - 2 && /^(a|an|the|your|my|our)$/.test(words[i - 1])))) return 'player';
      if (ROLE_ENEMY.test(w)) return 'enemy';
      if (ROLE_PICKUP.test(w)) return 'pickup';
      // "with a wizard" is company; "a cave with spikes and bats" just lists what is there
      if (ROLE_NPC.test(w) && (w !== 'with' || j >= i - 2)) return 'npc';
      if (ROLE_GOAL.test(w) && (j >= i - 3)) return 'goal';
      if (/^(and|or|then|while|but|before|after|in|on|through|across)$/.test(w) && j < i - 1) break;
    }
    return null;
  };
  // a number belongs to the next noun only: "a tower from goblins" is one tower and some goblins (the "a" used to
  // reach past "tower from" and make it one goblin)
  const qty = (i: number): number | null => {
    for (let j = i - 1; j >= Math.max(0, i - 3); j--) {
      const w = words[j];
      if (/^\d+$/.test(w)) return Math.min(40, Number(w));
      if (w in NUMBERS) return NUMBERS[w];
      if (w === ',' || /^(from|with|and|or|by|to|of|in|on|at|for|against|while|avoid|avoiding|near|past|through|into|than|but|then)$/.test(w)) return null;
      if (lookup(CREATURES, w) || lookup(PICKUPS, w) || lookup(PROPS, w) || lookup(GOALS, w) || lookup(VEHICLES, w) || lookup(HAZARDS, w)) return null;
    }
    return null;
  };
  const adjectives = (i: number) => {
    const near = words.slice(Math.max(0, i - 3), i).join(' ');
    let color: string | undefined;
    for (const w of words.slice(Math.max(0, i - 3), i)) if (COLOURS[w]) color = COLOURS[w];
    const glow = /glow|shin|sparkl|bright|neon|luminous|radiant|magic|golden|lit|burning|blazing|electric|twinkl/.test(near);
    const speed: EntitySpec['speed'] | undefined = /fast|quick|speedy|swift|angry|fierce/.test(near) ? 'fast' : /slow|lazy|sleepy|old/.test(near) ? 'slow' : undefined;
    return { color, glow, speed };
  };
  for (let i = 0; i < words.length; i++) {
    const w = words[i];
    const next = words[i + 1] ?? '';
    const two = w + '-' + next;
    const veh = lookup(VEHICLES, w), cre = lookup(CREATURES, w), pk = lookup(PICKUPS, w), pr = lookup(PROPS, w), hz = HAZARDS[w] ?? lookup(HAZARDS, w), gl = GOALS[two] ?? lookup(GOALS, w), pw = POWER[two] ?? POWER[w] ?? (lookup(POWER as any, w) as any);
    if (!veh && !cre && !pk && !pr && !hz && !gl && !pw) continue;
    // "dragons guard the chest": here guard is what they do, not a knight
    if (/^guards?$/.test(w) && (lookup(CREATURES, words[i - 1] ?? '') || /^(who|that|which|to|will|they)$/.test(words[i - 1] ?? ''))) continue;
    // "a treasure chest", "the gold door": the first word only describes the goal that follows
    if (pk && !cre && !veh && !/s$/.test(w) && lookup(GOALS, next)) continue;
    if (negated.has(i)) { note(`${w}: left out (you said no ${w})`); continue; }
    let role = roleAt(i);
    // adjectives right before a creature decide friend or foe ("a friendly dragon", "hungry wolves")
    let after: EntitySpec['behaviour'] | undefined;
    let nearWord: number | undefined;
    if (cre && role !== 'player') {
      const adj = words.slice(Math.max(0, i - 2), i);
      if (adj.some((x) => FRIENDLY.test(x)) && !adj.some((x) => HOSTILE.test(x))) role = 'npc';
      else if (adj.some((x) => HOSTILE.test(x)) && role !== 'pickup') role = 'enemy';
      // and what it does next ("wolves that guard the key", "an owl who helps you")
      let j = i + 1;
      while (j < words.length && j < i + 4 && SKIP_AFTER.test(words[j])) j++;
      const v = words[j] ?? '';
      const ab = AFTER_ENEMY.find(([re]) => re.test(v))?.[1];
      if (ab && role !== 'pickup' && role !== 'npc') {
        // "a fox chases chickens": a lone creature named first is the player; it is the foe only when it goes
        // after you ("chases you") or guards something
        const obj = words[j + 1] ?? '';
        const youNext = /^(you|player|your|us|me|intruders|anyone|everyone|thieves|visitors)$/.test(obj) || (obj === 'the' && words[j + 2] === 'player');
        const couldBePlayer = role === null && !(/s$/.test(w) && !/ss$/.test(w)) && playerLook === null;
        if (role === 'enemy' || youNext || ab === 'guard' || !couldBePlayer) { role = 'enemy'; after = ab; }
        if (ab === 'guard') for (let k = j + 1; k < Math.min(words.length, j + 4); k++) if (lookup(PICKUPS, words[k]) || lookup(GOALS, words[k]) || lookup(PROPS, words[k])) { nearWord = lookup(PICKUPS, words[k]) && lookup(GOALS, words[k + 1] ?? '') ? k + 1 : k; break; }
      } else if (AFTER_NPC.test(v) && role === null && playerLook !== null) role = 'npc';
    }
    const plural = /s$/.test(w) && !/ss$/.test(w);
    const a = adjectives(i);
    const q = qty(i);
    const push = (look: string, kind: Kind, extra: Partial<Found> = {}) => found.push({ look, kind, word: w, count: q, i, ...a, behaviour: after, nearWord, ...extra });
    if (pw && (/power|boost|shield|potion|medkit|nitro|turbo|spring|feather|clock/.test(w) || (pw === 'health' && role !== 'pickup'))) { push(pw === 'speed' ? 'bolt' : pw === 'health' ? 'heart' : pw === 'time' ? 'hourglass' : pw === 'jump' ? 'star' : 'orb', 'powerup', { effect: pw }); continue; }
    if (gl && (role === 'goal' || (!plural && /^(the|a|an|its|their|his|her|your)$/.test(words[i - 1] ?? '') && !pk && !cre)) && !(role === 'pickup' && pk)) { push(gl, 'goal'); continue; }
    if (veh && (role === 'player' || playerLook === null) && role !== 'enemy' && role !== 'pickup') { if (!playerLook) { playerLook = veh; s.player.look = veh as any; det.playerLook = veh as any; note(`${w} -> player drives a ${veh}`); } continue; }
    if (cre) {
      if (role === 'player' || (playerLook === null && role === null && !plural)) {
        if (!playerLook) { playerLook = cre; s.player.look = cre as any; det.playerLook = cre as any; s.player.name = w.replace(/s$/, ''); if (a.color) s.player.color = a.color; note(`${w} -> player look ${cre}`); }
        continue;
      }
      if (role === 'pickup') { push(cre, 'pickup'); continue; }
      if (role === 'npc') { push(cre, 'npc'); continue; }
      push(cre, 'enemy');
      continue;
    }
    if (pk) { push(pk, 'pickup'); continue; }
    if (hz) { push(hz, 'hazard'); continue; }
    if (gl && !plural) { push(gl, 'goal'); continue; }
    if (pr) push(pr, 'prop');
  }

  // ---- place / time / weather / mood ----
  const pickFirst = <T extends string>(table: [RegExp, T][], label: string, set: (v: T) => void) => {
    for (const [re, v] of table) if (has(text, re)) { set(v); note(`${label}: ${v}`); return true; }
    return false;
  };
  pickFirst<GameSpec['world']['biome']>([
    [/\b(space|outer space|moon|lunar|mars|planet|asteroids?|orbit|galaxy|starship|space station)\b/, 'space'],
    [/\b(volcano|volcanic|lava|magma|inferno|hell)\b/, 'volcano'],
    [/\b(dungeon|castle|crypt|tomb|catacombs?|prison|temple)\b|\b(the|a|castle) keep\b/, 'dungeon'],
    [/\b(cave|cavern|caves|mine|mines|underground|grotto)\b/, 'cave'],
    [/\b(lab|laboratory|factory|facility|warehouse|office|bunker|spaceport|reactor)\b/, 'lab'],
    [/\b(city|town|street|streets|downtown|cyber\w*|neon city|rooftops?|village)\b/, 'city'],
    [/\b(snow|snowy|ice|icy|arctic|winter|tundra|frozen|glacier|polar|christmas)\b/, 'snow'],
    [/\b(desert|dunes?|sand|sandy|canyon|mesa|savanna|oasis|egypt\w*)\b/, 'desert'],
    [/\b(beach|island|coast|shore|tropical|seaside|ocean|lagoon|reef)\b/, 'beach'],
    [/\b(swamp|marsh|bog|bayou|wetland|mire)\b/, 'swamp'],
    [/\b(forest|woods|woodland|jungle|grove|pines|rainforest|taiga)\b/, 'forest'],
    [/\b(meadow|field|fields|garden|park|farm|countryside|hills|valley|prairie|plains|orchard|graveyard|cemetery)\b/, 'meadow'],
  ], 'biome', (v) => (s.world.biome = det.biome = v));
  if (s.world.biome === 'dungeon' || s.world.biome === 'cave') if (genre === 'collect' || genre === 'escape') s.world.kind = 'rooms';
  pickFirst<GameSpec['world']['time']>([
    [/\b(before nightfall|before night|before dark|before sunset|nightfall|sunset|dusk|evening|twilight|golden hour)\b/, 'dusk'],
    [/\b(night|midnight|moonlit|moonlight|nighttime|dark|darkness|after dark|halloween|haunted)\b/, 'night'],
    [/\b(dawn|sunrise|morning|daybreak|before dawn|until dawn)\b/, 'dawn'],
    [/\b(day|daytime|sunny|noon|afternoon|bright)\b/, 'day'],
  ], 'time', (v) => (s.world.time = det.time = v));
  if (has(text, /\b(before nightfall|before night|before dark|before sunset|until nightfall|as night falls|nightfall)\b/)) { s.world.cycle = det.cycle = 'to-night'; s.world.time = det.time = 'dusk'; s.rules.timeLimit = s.rules.timeLimit || 150; note('light: day turns to night over the timer'); }
  if (has(text, /\b(until dawn|until morning|until sunrise|before dawn|till dawn)\b/)) { s.world.cycle = det.cycle = 'to-day'; s.world.time = det.time = 'night'; s.rules.timeLimit = s.rules.timeLimit || 120; note('light: night turns to dawn over the timer'); }
  pickFirst<GameSpec['world']['weather']>([
    [/\b(mist|misty|haze|hazy)\b/, 'mist'],
    [/\b(fog|foggy)\b/, 'fog'],
    [/\b(rain|rainy|raining|storm|stormy|thunder\w*|drizzle|monsoon)\b/, 'rain'],
    [/\b(snowing|snowfall|blizzard|snowstorm|snowflakes|falling snow)\b/, 'snow'],
    [/\b(sandstorm|dust|dusty|windy)\b/, 'dust'],
    [/\b(embers|ash|ashes|sparks)\b/, 'embers'],
  ], 'weather', (v) => (s.world.weather = det.weather = v));
  if (s.world.weather === 'clear' && s.world.biome === 'volcano') s.world.weather = 'embers';
  pickFirst<GameSpec['world']['palette']>([
    [/\b(neon|cyber\w*|synth\w*|retro ?wave|vaporwave|tron)\b/, 'neon'],
    [/\b(spooky|haunted|creepy|eerie|scary|horror|gloomy|grim|sinister|cursed)\b/, 'dark'],
    [/\b(cute|pastel|candy|kawaii|sweet|soft|dreamy|fairy)\b/, 'pastel'],
    [/\b(cozy|cosy|warm|autumn|autumnal|fall|golden|harvest|sunset)\b/, 'warm'],
    [/\b(icy|cold|serene|calm|peaceful|cool|frosty|moonlit)\b/, 'cool'],
    [/\b(colou?rful|bright|vibrant|vivid|rainbow|cheerful|happy)\b/, 'vivid'],
  ], 'palette', (v) => (s.world.palette = det.palette = v));
  pickFirst<GameSpec['world']['size']>([
    [/\b(tiny|small|little|cramped|compact|short)\b/, 'small'],
    [/\b(huge|big|vast|large|open world|enormous|giant world|sprawling|endless)\b/, 'large'],
  ], 'size', (v) => (s.world.size = det.size = v));
  pickFirst<GameSpec['world']['kind']>([
    [/\b(arena|colosseum|ring|pit)\b/, 'arena'],
    [/\b(maze|labyrinth|rooms|corridors|halls|dungeon|crypt)\b/, 'rooms'],
    [/\b(track|circuit|race ?course|laps?)\b/, 'track'],
    [/\b(platforms|platformer|side[- ]?scroll\w*)\b/, 'platforms'],
  ], 'layout', (v) => (s.world.kind = det.kind = v));

  // ---- rules ----
  const sec = text.match(/\b(\d+)\s*(seconds?|secs?|s)\b/), min = text.match(/\b(\d+|one|two|three|four|five|ten)\s*(minutes?|mins?)\b/);
  if (sec) s.rules.timeLimit = Number(sec[1]);
  else if (min) s.rules.timeLimit = (Number(min[1]) || NUMBERS[min[1]] || 2) * 60;
  else if (has(text, /\b(before time runs out|against the clock|time limit|timer|hurry|quickly|race against)\b/)) s.rules.timeLimit = s.rules.timeLimit || 120;
  if (sec || min) det.timeLimit = s.rules.timeLimit;
  if (has(text, /\b(no timer|no time limit|without a timer|untimed)\b/)) { s.rules.timeLimit = 0; det.timeLimit = 0; }
  if (s.rules.timeLimit) note(`timer: ${s.rules.timeLimit} s`);
  const lives = text.match(/\b(\d+|one|two|three|four|five)\s+(lives|life|hearts|tries|chances)\b/);
  if (lives) { s.rules.lives = det.lives = Number(lives[1]) || NUMBERS[lives[1]] || 3; note(`lives: ${s.rules.lives}`); }
  if (has(text, /\b(one hit|one-hit|permadeath|single life)\b/)) s.rules.lives = 1;
  if (has(text, /\bcheckpoints?\b/)) s.rules.checkpoints = true;
  const laps = text.match(/\b(\d+)\s+laps?\b/);
  if (laps && genre === 'race') { s.rules.laps = Math.max(1, Math.min(9, Number(laps[1]))); note(`laps: ${s.rules.laps}`); }

  // ---- entities ----
  const PLURAL_DEFAULT: Record<Kind, number> = { pickup: 10, enemy: 4, npc: 1, prop: 14, hazard: 5, goal: 1, checkpoint: 6, powerup: 3 };
  const groups = new Map<string, EntitySpec>();
  const foundGroup = new Map<number, string>();
  if (noThreats) for (let k = found.length - 1; k >= 0; k--) if (found[k].kind === 'enemy') { note(`${found[k].word}: left out (no enemies)`); found.splice(k, 1); }
  if (noHazards) for (let k = found.length - 1; k >= 0; k--) if (found[k].kind === 'hazard') found.splice(k, 1);
  for (const f of found) {
    const key = f.kind + ':' + f.look;
    const plural = /s$/.test(f.word) && !/ss$/.test(f.word);
    const single = !plural && /^(the|a|an|one|its|their|his|her|your|my)$/.test(words[f.i - 1] ?? '');
    const count = f.count && f.count > 0 ? f.count : single && f.kind !== 'prop' ? 1 : f.kind === 'goal' || f.kind === 'npc' ? 1 : plural || f.count === 0 ? PLURAL_DEFAULT[f.kind] : f.kind === 'pickup' ? PLURAL_DEFAULT.pickup : f.kind === 'enemy' ? 3 : 1;
    const name = (f.glow && f.kind === 'pickup' ? 'Glowing ' : f.color ? Object.keys(COLOURS).find((k) => COLOURS[k] === f.color)! + ' ' : '') + (plural ? f.word : f.word + (count > 1 && f.kind !== 'goal' ? 's' : ''));
    const prev = groups.get(key);
    foundGroup.set(f.i, key);
    if (prev) { prev.count = Math.max(prev.count, count); if (f.behaviour && !prev.behaviour) prev.behaviour = f.behaviour; continue; }
    const e: EntitySpec = { name: name.charAt(0).toUpperCase() + name.slice(1), kind: f.kind, look: f.look as any, count };
    if (f.behaviour && f.kind === 'enemy') e.behaviour = f.behaviour;
    if (f.color) e.color = f.color;
    if (f.glow || (f.kind === 'pickup' && (s.world.time === 'night' || s.world.time === 'dusk'))) e.glow = true;
    if (f.speed) e.speed = f.speed;
    if (f.effect) e.effect = f.effect;
    groups.set(key, e);
    note(`${f.word} -> ${f.kind} (${f.look}) x${count}`);
  }
  const ents = [...groups.values()];
  // relations: "a dragon guards the gold" puts the dragon by the gold
  for (const f of found) {
    if (f.nearWord === undefined) continue;
    const a = groups.get(foundGroup.get(f.i) ?? ''), b = groups.get(foundGroup.get(f.nearWord) ?? '');
    if (a && b && a !== b) { a.near = b.name; note(`${a.name.toLowerCase()} stay near the ${b.name.toLowerCase()}`); }
  }
  det.entities = [...ents];
  det.peaceful = noThreats;
  // behaviours from verbs
  for (const e of ents) {
    if (e.kind === 'enemy') {
      e.behaviour = e.behaviour ?? (has(text, /\b(shoot|shooting|shoots|fire at|throw|throws|spit|spits|laser)\b/) && /drone|alien|wizard|skeleton|goblin|robot|knight|dragon|spaceship/.test(e.look) ? 'shoot'
        : has(text, /\b(patrol\w*|guard\w*|watch\w*)\b/) || genre === 'stealth' ? (genre === 'stealth' ? 'guard' : 'patrol')
        : has(text, /\b(wander\w*|roam\w*|drift\w*|float\w*)\b/) ? 'wander'
        : genre === 'platformer' || genre === 'escape' ? 'patrol' : 'chase');
      if (has(text, /\b(fight|defeat|destroy|kill|zap|shoot|stomp|smash|blast|beat)\b/)) { e.value = 10; s.player.attack = true; }
    }
    if (e.kind === 'pickup' && CREATURES[e.look] !== undefined && /catch|chase|herd|round up/.test(text)) e.behaviour = 'flee';
    if (e.kind === 'npc') { e.behaviour = 'idle'; e.placement = 'center'; e.lines = quoted.length ? quoted.slice(0, 6) : [`Hello! ${''}`]; }
    if (e.kind === 'goal') e.placement = genre === 'race' ? 'path' : 'far';
  }
  // the generator has no use for an NPC with nothing to say: give it a hint line
  s.entities = ents;
  // goal from verbs
  const nPick = ents.filter((e) => e.kind === 'pickup').length, nEnemy = ents.filter((e) => e.kind === 'enemy').length, nGoal = ents.filter((e) => e.kind === 'goal').length;
  if (genre === 'race') s.rules.goal = 'race';
  else if (genre === 'survival') s.rules.goal = 'survive';
  else if (has(text, /\b(score|points|high ?score)\b/) && nPick) s.rules.goal = 'score';
  else if (genre === 'arena' || (has(text, /\b(defeat|destroy|kill|zap|beat|stomp|smash|blast|clear out)\b/) && nEnemy)) s.rules.goal = 'defeat';
  else if (nPick) { s.rules.goal = 'collect'; if (nGoal || has(text, /\b(then|and) (return|reach|bring|take|get back|go back|deliver)|\bback to\b|\bbring\b|\breturn\b/)) s.rules.thenReach = true; }
  else if (nGoal || genre === 'escape' || genre === 'stealth' || genre === 'platformer' || genre === 'adventure') s.rules.goal = 'reach';
  note(`goal: ${s.rules.goal}${s.rules.thenReach ? ' then reach the goal' : ''}`);
  const sc = text.match(/\b(?:score|get|reach|earn)\s+(\d+)\s*(points|pts)?\b/);
  if (sc && s.rules.goal === 'score') s.rules.target = Number(sc[1]);
  if (s.rules.goal === 'defeat') s.player.attack = true;
  if (s.rules.thenReach && !nGoal) ents.push({ name: s.world.biome === 'forest' || s.world.biome === 'meadow' ? 'Den' : 'Exit', kind: 'goal', look: s.world.biome === 'forest' || s.world.biome === 'meadow' ? 'den' : s.world.biome === 'space' ? 'ship' : 'portal', count: 1, placement: 'far' });
  // "6 gates" / "ten checkpoints" in a race sets how many gates the track gets (3 to 16; 8 when not said)
  const gm = genre === 'race' ? text.match(/\b(\d+|[a-z]+)\s+(gates?|checkpoints?|rings?)\b/) : null;
  const gates = gm ? Math.max(3, Math.min(16, Number(gm[1]) || NUMBERS[gm[1]] || 8)) : 8;
  if (gm) note(`gates: ${gates}`);
  if (s.rules.goal === 'race' && !ents.some((e) => e.kind === 'checkpoint')) ents.push({ name: 'Gates', kind: 'checkpoint', look: 'ring', count: gates, placement: 'path' }, { name: 'Finish line', kind: 'goal', look: 'finish', count: 1, placement: 'path' });
  if (genre === 'platformer' && !nGoal) ents.push({ name: 'Flag', kind: 'goal', look: 'flag', count: 1, placement: 'far' });
  if (noThreats && (genre === 'arena' || genre === 'survival' || genre === 'stealth')) { genre = s.genre = nPick ? 'collect' : 'adventure'; s.rules.goal = nPick ? 'collect' : 'reach'; if (!nPick && !nGoal) ents.push({ name: 'Beacon', kind: 'goal', look: 'beacon', count: 1, placement: 'far' }); }
  if (genre === 'arena' && !nEnemy) ents.push({ name: 'Drones', kind: 'enemy', look: 'drone', count: 6, behaviour: 'chase', placement: 'edges', value: 10 });
  if (genre === 'survival' && !nEnemy) ents.push({ name: 'Wolves', kind: 'enemy', look: 'wolf', count: 4, behaviour: 'chase', placement: 'edges' });
  if (genre === 'stealth' && !nEnemy) ents.push({ name: 'Guards', kind: 'enemy', look: 'knight', count: 4, behaviour: 'guard', placement: 'scattered' });
  if (genre === 'adventure' && !ents.some((e) => e.kind === 'npc')) ents.push({ name: 'Guide', kind: 'npc', look: 'explorer', count: 1, behaviour: 'idle', placement: 'center', lines: quoted.length ? quoted : ['Welcome!', 'Look around: what you seek is out there.'] });
  for (const e of ents) if (e.kind === 'npc' && (!e.lines || e.lines[0].trim() === 'Hello!')) e.lines = quoted.length ? quoted : ['Welcome, traveller.', s.rules.goal === 'collect' ? 'Things worth finding are scattered all around.' : 'Your way out is far from here.', 'Good luck!'];
  if (genre === 'platformer' && !ents.some((e) => e.kind === 'pickup')) ents.push({ name: 'Coins', kind: 'pickup', look: 'coin', count: 12, glow: true, placement: 'path' });
  if (genre === 'race' && !ents.some((e) => e.kind === 'prop')) ents.push({ name: 'Cones', kind: 'prop', look: 'cone', count: 14, placement: 'path' });

  // scenery from the biome when the prompt named none
  if (!ents.some((e) => e.kind === 'prop')) for (const p of BIOME_PROPS[s.world.biome]) ents.push({ ...p });
  else for (const p of BIOME_PROPS[s.world.biome].slice(0, 1)) if (!ents.some((e) => e.look === p.look)) ents.push({ ...p, count: Math.ceil(p.count / 2) });
  // pickups in the platformer and race follow the path; enemies come from the edges in survival
  for (const e of ents) {
    if (!e.placement) e.placement = genre === 'platformer' ? 'path' : e.kind === 'enemy' && genre === 'survival' ? 'edges' : e.kind === 'checkpoint' || genre === 'race' ? 'path' : 'scattered';
  }

  // ---- player ----
  if (!playerLook) {
    const def = genre === 'race' ? 'kart' : s.world.biome === 'space' ? 'alien' : s.world.biome === 'dungeon' ? 'knight' : s.world.biome === 'lab' ? 'robot' : 'robot';
    s.player.look = def as any;
    note(`no player named: ${def}`);
  }
  if (has(text, /\b(fast|speedy|quick|swift|zippy)\b/) && has(text, new RegExp(`\\b(fast|speedy|quick|swift|zippy) (${s.player.name})`))) s.player.speed = 'fast';
  if (s.player.controller === 'side-scroller') s.world.kind = 'platforms';
  if (s.world.kind === 'platforms' && s.player.controller !== 'side-scroller' && genre === 'platformer') s.player.controller = 'side-scroller';
  if (has(text, /\b(can'?t jump|no jumping|without jumping)\b/)) s.player.jump = false;

  // ---- audio ----
  s.audio.music = s.world.palette === 'dark' || s.world.time === 'night' && genre !== 'race' ? 'eerie' : genre === 'race' || genre === 'platformer' || s.world.palette === 'pastel' ? 'upbeat' : genre === 'arena' ? 'heroic' : genre === 'survival' || genre === 'stealth' || ents.some((e) => e.kind === 'enemy' && e.behaviour === 'chase') ? 'tense' : 'calm';
  if (has(text, /\b(quiet|silent|no music)\b/)) s.audio.music = 'none';
  s.audio.ambience = s.world.biome === 'beach' || s.world.biome === 'swamp' ? 'water' : s.world.biome === 'lab' || s.world.biome === 'space' || s.world.biome === 'city' ? 'hum' : 'wind';
  s.audio.sfx = genre === 'race' || genre === 'platformer' || genre === 'arena' || s.world.palette === 'neon' ? 'arcade' : 'soft';

  // ---- scripts from the library ----
  for (const e of ents) {
    if (e.kind === 'pickup' && (e.look === 'star' || e.look === 'orb' || e.look === 'crystal' || e.look === 'gem')) s.scripts.push({ use: 'bob', target: e.name, params: { height: 0.25, speed: 0.8 } });
    if (e.kind === 'goal' && (e.look === 'portal' || e.look === 'beacon')) s.scripts.push({ use: 'pulse', target: e.name, params: { speed: 0.7 } });
    if (e.kind === 'hazard' && e.look === 'saw') s.scripts.push({ use: 'mover', target: e.name, params: { distance: 4, axis: 'x', period: 2.5 } });
  }
  if (genre === 'survival' || has(text, /\b(waves?|more and more|keep coming|endless)\b/)) {
    const en = ents.find((e) => e.kind === 'enemy');
    if (en) { s.scripts.push({ use: 'spawner', target: en.name, params: { every: 20, max: 4 } }); note(`${en.name.toLowerCase()} keep arriving (spawner)`); }
  }

  // ---- words on screen ----
  s.title = makeTitle(s, ents);
  s.ui.title = s.title;
  s.ui.subtitle = prompt.trim().replace(/\s+/g, ' ').slice(0, 150);
  const goalName = ents.find((e) => e.kind === 'goal')?.name.toLowerCase();
  s.ui.winText = s.rules.goal === 'survive' ? (s.world.cycle === 'to-day' ? 'Dawn! You made it through the night.' : 'You survived!') : s.rules.goal === 'race' ? 'Finished!' : s.rules.goal === 'defeat' ? 'All clear!' : s.rules.thenReach && goalName ? `Home safe at the ${goalName.replace(/^the /, '')}!` : 'You did it!';
  s.ui.loseText = s.world.cycle === 'to-night' ? 'Night fell. Try again?' : s.rules.timeLimit ? "Time's up. Try again?" : 'Caught! Try again?';
  s.ui.hud = ['objective', 'compass'];
  if (s.rules.goal === 'collect' || s.rules.goal === 'defeat' || s.rules.goal === 'race') s.ui.hud.push('counter');
  if (s.rules.goal === 'score' || ents.some((e) => e.value)) s.ui.hud.push('score');
  if (s.rules.timeLimit || s.rules.goal === 'survive') s.ui.hud.push('timer');
  if (ents.some((e) => e.kind === 'enemy' || e.kind === 'hazard')) s.ui.hud.push('lives');

  const { spec, repairs } = validateSpec(s);
  return { spec, detected: det, notes, repairs };
}

const cap = (w: string) => w.replace(/\b\w/g, (c) => c.toUpperCase());
function makeTitle(s: GameSpec, ents: EntitySpec[]): string {
  const who = cap(s.player.name === 'Player' ? s.player.look : s.player.name);
  const pick = ents.find((e) => e.kind === 'pickup');
  const enemy = ents.find((e) => e.kind === 'enemy');
  const place = cap(s.world.biome);
  const r = s.seed % 3;
  switch (s.rules.goal) {
    case 'collect': return pick ? (r === 0 ? `${who} and the ${cap(pick.name)}` : r === 1 ? `${cap(pick.name)} of the ${place}` : `The ${place} ${cap(pick.name.split(' ').pop()!)} Hunt`) : `${who}'s ${place}`;
    case 'race': return r === 0 ? `${place} Rally` : r === 1 ? `${place} Grand Prix` : `${who} Racer`;
    case 'survive': return enemy ? `${who} vs the ${cap(enemy.name)}` : `Survive the ${place}`;
    case 'defeat': return enemy ? `${cap(enemy.name)} Smash` : `${place} Arena`;
    case 'score': return `${place} Score Rush`;
    case 'reach': return s.world.kind === 'rooms' ? `Escape the ${place}` : s.genre === 'platformer' ? `${who}'s Big Jump` : `${who}'s Journey`;
  }
}

/** Default scenery per biome when the prompt names none. */
export const BIOME_PROPS: Record<GameSpec['world']['biome'], EntitySpec[]> = {
  forest: [{ name: 'Pines', kind: 'prop', look: 'pine', count: 26 }, { name: 'Trees', kind: 'prop', look: 'tree', count: 14 }, { name: 'Bushes', kind: 'prop', look: 'bush', count: 14 }, { name: 'Logs', kind: 'prop', look: 'log', count: 5 }, { name: 'Rocks', kind: 'prop', look: 'rock', count: 8 }],
  meadow: [{ name: 'Trees', kind: 'prop', look: 'tree', count: 14 }, { name: 'Bushes', kind: 'prop', look: 'bush', count: 12 }, { name: 'Fences', kind: 'prop', look: 'fence', count: 8 }, { name: 'Rocks', kind: 'prop', look: 'rock', count: 6 }],
  desert: [{ name: 'Cacti', kind: 'prop', look: 'cactus', count: 16 }, { name: 'Boulders', kind: 'prop', look: 'boulder', count: 10 }, { name: 'Ruins', kind: 'prop', look: 'ruin', count: 6 }],
  snow: [{ name: 'Snowy pines', kind: 'prop', look: 'pine', count: 22, color: '#e9f1f7' }, { name: 'Ice', kind: 'prop', look: 'ice', count: 8 }, { name: 'Rocks', kind: 'prop', look: 'rock', count: 8 }],
  beach: [{ name: 'Palms', kind: 'prop', look: 'palm', count: 14 }, { name: 'Rocks', kind: 'prop', look: 'rock', count: 8 }, { name: 'Coral', kind: 'prop', look: 'coral', count: 6 }],
  swamp: [{ name: 'Dead trees', kind: 'prop', look: 'dead-tree', count: 16 }, { name: 'Giant mushrooms', kind: 'prop', look: 'giant-mushroom', count: 8 }, { name: 'Logs', kind: 'prop', look: 'log', count: 6 }],
  volcano: [{ name: 'Boulders', kind: 'prop', look: 'boulder', count: 14 }, { name: 'Dead trees', kind: 'prop', look: 'dead-tree', count: 8 }, { name: 'Crystals', kind: 'prop', look: 'crystal-cluster', count: 6 }],
  city: [{ name: 'Houses', kind: 'prop', look: 'house', count: 10 }, { name: 'Lamps', kind: 'prop', look: 'lamp', count: 10 }, { name: 'Crates', kind: 'prop', look: 'crate', count: 8 }, { name: 'Cones', kind: 'prop', look: 'cone', count: 6 }],
  space: [{ name: 'Crystals', kind: 'prop', look: 'crystal-cluster', count: 10 }, { name: 'Boulders', kind: 'prop', look: 'boulder', count: 12 }, { name: 'Antennas', kind: 'prop', look: 'antenna', count: 4 }],
  cave: [{ name: 'Crystals', kind: 'prop', look: 'crystal-cluster', count: 10 }, { name: 'Boulders', kind: 'prop', look: 'boulder', count: 10 }, { name: 'Glow mushrooms', kind: 'prop', look: 'giant-mushroom', count: 6 }],
  dungeon: [{ name: 'Pillars', kind: 'prop', look: 'pillar', count: 10 }, { name: 'Barrels', kind: 'prop', look: 'barrel', count: 8 }, { name: 'Crates', kind: 'prop', look: 'crate', count: 6 }, { name: 'Torches', kind: 'prop', look: 'lamp', count: 6 }],
  lab: [{ name: 'Machines', kind: 'prop', look: 'machine', count: 8 }, { name: 'Crates', kind: 'prop', look: 'crate', count: 10 }, { name: 'Barrels', kind: 'prop', look: 'barrel', count: 6 }],
};

