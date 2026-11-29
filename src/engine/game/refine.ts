/**
 * Refining: a follow-up prompt changes an existing spec. Changes are expressed as a small list of
 * operations (a diff), shown to the user, applied in one step and undoable. The offline refiner reads the
 * follow-up with the same word tables as the generator; the AI refiner returns a whole revised spec, which
 * is turned into the same kind of diff with `diffSpecs`.
 */
import { validateSpec, type GameSpec, type EntitySpec } from './spec';
import { generateOffline } from './offline';

export type SpecOp =
  | { op: 'set'; path: string; value: unknown }
  | { op: 'add'; entity: EntitySpec }
  | { op: 'remove'; name: string }
  | { op: 'update'; name: string; value: Partial<EntitySpec> };

const SECTIONS = ['world', 'player', 'rules', 'ui', 'audio'] as const;

function getPath(o: any, path: string) {
  return path.split('.').reduce((a, k) => (a == null ? a : a[k]), o);
}
function setPath(o: any, path: string, v: unknown) {
  const ks = path.split('.');
  let a = o;
  for (const k of ks.slice(0, -1)) a = a[k] ??= {};
  a[ks[ks.length - 1]] = v;
}
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** The operations that turn spec `a` into spec `b`. */
export function diffSpecs(a: GameSpec, b: GameSpec): SpecOp[] {
  const ops: SpecOp[] = [];
  for (const k of ['title', 'genre', 'seed'] as const) if (!same(a[k], b[k])) ops.push({ op: 'set', path: k, value: b[k] });
  for (const sec of SECTIONS) {
    const A = a[sec] as Record<string, unknown>, B = b[sec] as Record<string, unknown>;
    for (const k of new Set([...Object.keys(A), ...Object.keys(B)])) if (!same(A[k], B[k])) ops.push({ op: 'set', path: `${sec}.${k}`, value: B[k] });
  }
  const an = new Map(a.entities.map((e) => [e.name, e])), bn = new Map(b.entities.map((e) => [e.name, e]));
  for (const [n] of an) if (!bn.has(n)) ops.push({ op: 'remove', name: n });
  for (const [n, e] of bn) {
    const old = an.get(n);
    if (!old) { ops.push({ op: 'add', entity: e }); continue; }
    const ch: Partial<EntitySpec> = {};
    for (const k of new Set([...Object.keys(old), ...Object.keys(e)]) as Set<keyof EntitySpec>) if (!same(old[k], e[k])) (ch as any)[k] = e[k];
    if (Object.keys(ch).length) ops.push({ op: 'update', name: n, value: ch });
  }
  if (!same(a.scripts, b.scripts)) ops.push({ op: 'set', path: 'scripts', value: b.scripts });
  return ops;
}

/** Applies operations and re-validates. Unknown paths and names are skipped (and reported). */
export function applyOps(spec: GameSpec, ops: SpecOp[]): { spec: GameSpec; repairs: string[] } {
  const s: any = JSON.parse(JSON.stringify(spec));
  const skipped: string[] = [];
  for (const o of ops) {
    if (o.op === 'set') {
      const top = o.path.split('.')[0];
      if (!['title', 'genre', 'seed', 'scripts', ...SECTIONS].includes(top)) { skipped.push(`skipped set ${o.path}`); continue; }
      setPath(s, o.path, JSON.parse(JSON.stringify(o.value)));
    } else if (o.op === 'add') {
      s.entities.push(JSON.parse(JSON.stringify(o.entity)));
    } else if (o.op === 'remove') {
      const i = s.entities.findIndex((e: EntitySpec) => e.name === o.name);
      if (i < 0) skipped.push(`no group ${o.name}`);
      else { s.entities.splice(i, 1); s.scripts = s.scripts.filter((x: any) => x.target !== o.name); }
    } else if (o.op === 'update') {
      const e = s.entities.find((x: EntitySpec) => x.name === o.name);
      if (!e) skipped.push(`no group ${o.name}`);
      else Object.assign(e, JSON.parse(JSON.stringify(o.value)));
    }
  }
  if (s.ui && s.title !== spec.title) s.ui.title = s.title;
  const v = validateSpec(s);
  return { spec: v.spec, repairs: [...skipped, ...v.repairs] };
}

/** One line per operation, for the panel. */
export function describeOps(ops: SpecOp[]): string[] {
  return ops.map((o) => {
    if (o.op === 'set') return `${o.path} = ${JSON.stringify(o.value)}`;
    if (o.op === 'add') return `+ ${o.entity.count} x ${o.entity.name} (${o.entity.kind}, ${o.entity.look})`;
    if (o.op === 'remove') return `- ${o.name}`;
    return `~ ${o.name}: ${Object.entries(o.value).map(([k, v]) => `${k} ${JSON.stringify(v)}`).join(', ')}`;
  });
}

/**
 * Offline refine: "make it night", "more wolves", "add 5 red gems", "no rain", "remove the rocks",
 * "faster player", "3 lives", "90 seconds", "first person", "play as a cat", "title: Fox Dash".
 */
export function refineOffline(spec: GameSpec, prompt: string): { ops: SpecOp[]; notes: string[] } {
  const ops: SpecOp[] = [];
  const notes: string[] = [];
  const text = ' ' + prompt.toLowerCase().replace(/[^a-z0-9'"\s:-]/g, ' ').replace(/\s+/g, ' ') + ' ';
  const { detected: d } = generateOffline(prompt);
  const clauses = prompt.toLowerCase().split(/[,;.!]|\band\b|\bthen\b|\bbut\b/).map((c) => ' ' + c.replace(/[^a-z0-9'\s-]/g, ' ').replace(/\s+/g, ' ') + ' ');
  const set = (path: string, value: unknown) => { if (!same(getPath(spec, path), value)) { ops.push({ op: 'set', path, value }); notes.push(`${path} -> ${JSON.stringify(value)}`); } };
  if (d.biome) set('world.biome', d.biome);
  if (d.time) set('world.time', d.time);
  if (d.cycle) set('world.cycle', d.cycle);
  if (d.palette) set('world.palette', d.palette);
  if (d.size) set('world.size', d.size);
  if (d.kind) set('world.kind', d.kind);
  const noWeather = /\b(no|stop the|without|clear) (rain|snow|weather|fog|mist|dust|embers)\b|\bclear (sky|weather)\b/.test(text);
  if (d.weather && !noWeather) set('world.weather', d.weather);
  if (noWeather) set('world.weather', 'clear');
  if (/\b(no|stop the) (day|night) cycle\b|\bkeep the light\b/.test(text)) set('world.cycle', 'none');
  if (d.controller) set('player.controller', d.controller);
  const asMatch = /\b(play as|playing as|i am|you are|switch to|be) (a |an |the )?([a-z-]+)/.exec(text);
  if (d.playerLook && (asMatch || /\bplayer\b/.test(text))) set('player.look', d.playerLook);
  if (/\b(faster|quicker|speed up) (player|me|hero|character)\b|\bplayer (faster|quicker)\b|\bmake me faster\b/.test(text)) set('player.speed', 'fast');
  if (/\b(slower) (player|me|hero)\b|\bplayer slower\b/.test(text)) set('player.speed', 'slow');
  if (/\b(no jump|can'?t jump|without jumping)\b/.test(text)) set('player.jump', false);
  if (/\b(let me|can) jump\b|\bjumping\b/.test(text) && !/no jump/.test(text)) set('player.jump', true);
  if (/\b(let me|can) (attack|zap|fight)\b|\battack\b/.test(text)) set('player.attack', true);
  if (d.timeLimit !== undefined) set('rules.timeLimit', d.timeLimit);
  if (/\bmore time\b/.test(text)) set('rules.timeLimit', Math.round((spec.rules.timeLimit || 90) * 1.5));
  if (/\bless time\b/.test(text)) set('rules.timeLimit', Math.max(20, Math.round((spec.rules.timeLimit || 120) * 0.66)));
  if (d.lives !== undefined) set('rules.lives', d.lives);
  if (/\bmore lives\b/.test(text)) set('rules.lives', Math.min(9, spec.rules.lives + 2));
  if (/\b(calm|peaceful|relaxing) music\b/.test(text)) set('audio.music', 'calm');
  if (/\b(tense|scary|creepy) music\b/.test(text)) set('audio.music', 'tense');
  if (/\b(happy|upbeat|cheerful|fun) music\b/.test(text)) set('audio.music', 'upbeat');
  if (/\b(epic|heroic) music\b/.test(text)) set('audio.music', 'heroic');
  if (/\b(no music|silence|quiet)\b/.test(text)) set('audio.music', 'none');
  const title = /\b(?:title|call it|name it|rename(?: it)?(?: to)?)\s*:?\s*["“]?([^"”]{2,60})["”]?\s*$/i.exec(prompt.trim());
  if (title) set('title', title[1].trim());

  // entities: more / fewer / remove / add
  const groupFor = (look: string, kind?: string) => spec.entities.find((e) => e.look === look && (!kind || e.kind === kind)) ?? spec.entities.find((e) => e.look === look);
  const wordNear = (re: RegExp, look: string, name: string) => {
    const words = [look, name.toLowerCase(), ...name.toLowerCase().split(' ')].filter((w) => w.length > 2).map((w) => w.replace(/s$/, '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
    // clause by clause, so "no mist, add gems" does not remove the gems
    return clauses.some((c) => words.some((w) => new RegExp(`${re.source}\\s+(?:\\w+\\s+){0,2}${w}`).test(c)));
  };
  // "make the wolves slow": the word after the group
  const wordAfter = (re: RegExp, look: string, name: string) => {
    const words = [look, name.toLowerCase(), ...name.toLowerCase().split(' ')].filter((w) => w.length > 2).map((w) => w.replace(/s$/, '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
    return clauses.some((c) => words.some((w) => new RegExp(`\\b${w}\\w*\\s+(?:are\\s+|is\\s+|move\\s+|go\\s+)?${re.source}`).test(c)));
  };
  const removed = new Set<string>();
  for (const g of spec.entities) {
    if (wordNear(/\b(remove|no|delete|without|get rid of|drop)( the| all)?/, g.look, g.name)) { ops.push({ op: 'remove', name: g.name }); notes.push(`removed ${g.name}`); removed.add(g.name); continue; }
    if (wordNear(/\b(more|extra|lots more|double)( the)?/, g.look, g.name)) { const c = Math.min(40, /double/.test(text) ? g.count * 2 : Math.round(g.count * 1.5 + 2)); ops.push({ op: 'update', name: g.name, value: { count: c } }); notes.push(`${g.name}: ${g.count} -> ${c}`); continue; }
    if (wordNear(/\b(fewer|less|half the|less of the)( the)?/, g.look, g.name)) { const c = Math.max(1, Math.round(g.count * 0.55)); ops.push({ op: 'update', name: g.name, value: { count: c } }); notes.push(`${g.name}: ${g.count} -> ${c}`); continue; }
    if (wordNear(/\b(faster|quicker|angrier)( the)?/, g.look, g.name) || wordAfter(/(fast|faster|quick|quicker)\b/, g.look, g.name)) { ops.push({ op: 'update', name: g.name, value: { speed: 'fast' } }); notes.push(`${g.name}: fast`); }
    if (wordNear(/\b(slower|lazy)( the)?/, g.look, g.name) || wordAfter(/(slow|slower|lazy)\b/, g.look, g.name)) { ops.push({ op: 'update', name: g.name, value: { speed: 'slow' } }); notes.push(`${g.name}: slow`); }
  }
  for (const e of d.entities) {
    if (removed.size && [...removed].some((n) => spec.entities.find((x) => x.name === n)?.look === e.look)) continue;
    if (e.look === d.playerLook) continue;
    const g = groupFor(e.look, e.kind);
    const numbered = new RegExp(`\\b(\\d+|one|two|three|four|five|six|seven|eight|nine|ten|twelve|twenty)\\s+(?:\\w+\\s+)?${e.look.slice(0, 4)}`).test(text);
    if (g) {
      if (numbered && g.count !== e.count && !ops.some((o) => o.op === 'update' && o.name === g.name && 'count' in o.value)) { ops.push({ op: 'update', name: g.name, value: { count: e.count } }); notes.push(`${g.name}: ${g.count} -> ${e.count}`); }
      if (e.color && e.color !== g.color) { ops.push({ op: 'update', name: g.name, value: { color: e.color } }); notes.push(`${g.name}: colour ${e.color}`); }
      continue;
    }
    if (/\b(remove|no|without)\b/.test(text) && !/\badd\b/.test(text)) continue;
    let name = e.name, i = 2;
    while (spec.entities.some((x) => x.name === name)) name = `${e.name} ${i++}`;
    ops.push({ op: 'add', entity: { ...e, name } });
    notes.push(`added ${e.count} ${name} (${e.kind})`);
  }
  if (/\b(another|new|different) (layout|level|map|seed)\b|\bshuffle\b|\breroll\b/.test(text)) set('seed', (spec.seed * 48271 + 11) % 2147483647);
  if (!ops.length) notes.push('nothing in that prompt matched what the offline refiner knows; try words like "more wolves", "make it night", "add 5 gems", "no rain", "3 lives", "first person"');
  return { ops, notes };
}
