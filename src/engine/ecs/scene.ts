import { getComponentType } from './component';
import type { Entity, World } from './world';

/** One entity in scene JSON. `id` is local to the file; parents refer to it. */
export interface EntityData {
  id: number;
  name: string;
  parent?: number;
  enabled?: boolean;
  tags?: string[];
  prefab?: string;
  components: Record<string, Record<string, unknown>>;
}

export interface SceneData {
  format: 'zron-scene';
  version: 1;
  name: string;
  /** Render, physics and audio settings stored with the scene. */
  settings?: Record<string, unknown>;
  entities: EntityData[];
}

export const SCENE_VERSION = 1;

function entityData(world: World, e: Entity, parent?: number): EntityData {
  const components: Record<string, Record<string, unknown>> = {};
  for (const { type, data } of world.componentsOf(e)) components[type.name] = type.serialize(data);
  const d: EntityData = { id: e, name: world.name(e), components };
  if (parent) d.parent = parent;
  if (!world.selfEnabled(e)) d.enabled = false;
  const tags = world.tags(e);
  if (tags.length) d.tags = tags;
  const p = world.prefabOf(e);
  if (p) d.prefab = p;
  return d;
}

/** Writes the whole world (or the given roots and their children) as scene JSON. */
export function serializeScene(world: World, name = 'Scene', settings?: Record<string, unknown>, roots?: Entity[]): SceneData {
  const out: EntityData[] = [];
  const walk = (e: Entity, parent?: number) => {
    out.push(entityData(world, e, parent));
    for (const c of world.children(e)) walk(c, e);
  };
  for (const r of roots ?? world.roots()) walk(r, roots ? undefined : undefined);
  return { format: 'zron-scene', version: SCENE_VERSION, name, settings, entities: out };
}

export interface LoadOptions {
  /** Keep the ids from the file (used by the editor's undo so selection survives). */
  keepIds?: boolean;
  /** Parent for the loaded roots. */
  parent?: Entity;
  /** Called for component names that are not registered (the data is skipped). */
  onUnknown?: (name: string) => void;
}

/** Creates the scene's entities in `world`. Returns a map from file ids to new entities. */
export function loadScene(world: World, scene: Pick<SceneData, 'entities'>, opts: LoadOptions = {}): Map<number, Entity> {
  const map = new Map<number, Entity>();
  // first create every entity so parents exist before children are attached
  for (const d of scene.entities) {
    const e = world.create(d.name, 0, opts.keepIds ? d.id : undefined);
    map.set(d.id, e);
  }
  for (const d of scene.entities) {
    const e = map.get(d.id)!;
    const p = d.parent !== undefined ? map.get(d.parent) : opts.parent;
    if (p) world.setParent(e, p);
    for (const t of d.tags ?? []) world.tag(e, t);
    if (d.prefab) world.setPrefab(e, d.prefab);
    for (const [name, data] of Object.entries(d.components)) {
      const type = getComponentType(name);
      if (!type) {
        opts.onUnknown?.(name);
        continue;
      }
      // entity references inside components are remapped to the new ids
      const fixed: Record<string, unknown> = { ...data };
      for (const k in type.schema) {
        if (type.schema[k].kind === 'entity' && typeof fixed[k] === 'number') fixed[k] = map.get(fixed[k] as number) ?? 0;
      }
      world.add(e, type, fixed);
    }
    if (d.enabled === false) world.setEnabled(e, false);
  }
  return map;
}

// ---------------- prefabs ----------------

/** A prefab is a saved entity subtree. Instances remember which prefab they came from. */
export interface PrefabData {
  format: 'zron-prefab';
  version: 1;
  name: string;
  entities: EntityData[];
}

const prefabs = new Map<string, PrefabData>();

/**
 * Saves a subtree as a prefab. Instances of other registered prefabs inside it are kept as references
 * (their own entity and root components, which act as overrides, but not their children), so when the inner
 * prefab changes, every outer prefab that contains it gets the change too (nested prefabs).
 */
export function makePrefab(world: World, root: Entity, name = world.name(root)): PrefabData {
  const s = serializeScene(world, name, undefined, [root]);
  // the root of a prefab has no parent
  delete s.entities[0].parent;
  const drop = new Set<number>();
  for (const d of s.entities.slice(1)) if (d.prefab && d.prefab !== name && prefabs.has(d.prefab)) for (const k of world.descendants(d.id as Entity).slice(1)) drop.add(k);
  return { format: 'zron-prefab', version: 1, name, entities: s.entities.filter((d) => !drop.has(d.id)) };
}

/** Fills in nested prefab references below `root` from the registry (depth-limited, so a loop cannot run away). */
function expandNested(world: World, root: Entity, depth = 0) {
  if (depth > 8) return;
  for (const e of world.descendants(root).slice(1)) {
    const name = world.prefabOf(e);
    const inner = name ? prefabs.get(name) : undefined;
    if (!inner || world.children(e).length) continue;
    const top = inner.entities[0];
    // the inner prefab's root components are the base; what the reference stored stays (it is the override)
    for (const [cname, data] of Object.entries(top.components)) {
      const type = getComponentType(cname);
      if (type && !world.has(e, type)) world.add(e, type, JSON.parse(JSON.stringify(data)));
    }
    loadScene(world, { entities: inner.entities.slice(1).map((d) => (d.parent === top.id ? { ...d, parent: undefined } : d)) }, { parent: e });
    expandNested(world, e, depth + 1);
  }
}

/**
 * Brings every instance of a prefab up to date after the prefab changed: children are rebuilt from the
 * prefab (nested ones too); each instance keeps its own root components (position, overrides). Returns the count.
 */
export function updatePrefabInstances(world: World, name: string): number {
  const p = prefabs.get(name);
  if (!p) return 0;
  let n = 0;
  for (const e of [...world.entities]) {
    if (world.prefabOf(e) !== name || !world.exists(e)) continue;
    for (const c of [...world.children(e)]) world.destroy(c);
    const top = p.entities[0];
    loadScene(world, { entities: p.entities.slice(1).map((d) => (d.parent === top.id ? { ...d, parent: undefined } : d)) }, { parent: e });
    expandNested(world, e);
    n++;
  }
  return n;
}

export function registerPrefab(p: PrefabData) {
  prefabs.set(p.name, p);
}
export function getPrefab(name: string) {
  return prefabs.get(name);
}
export function allPrefabs() {
  return [...prefabs.values()];
}

/**
 * Makes a copy of a prefab. `overrides` sets component fields on the root, e.g.
 * `{ Transform: { position: [0, 2, 0] } }`.
 */
export function instantiate(
  world: World,
  prefab: PrefabData | string,
  overrides: Record<string, Record<string, unknown>> = {},
  parent?: Entity,
): Entity {
  const p = typeof prefab === 'string' ? prefabs.get(prefab) : prefab;
  if (!p) throw new Error(`unknown prefab ${prefab}`);
  const map = loadScene(world, p, { parent });
  const root = map.get(p.entities[0].id)!;
  world.setPrefab(root, p.name);
  expandNested(world, root);
  for (const [name, fields] of Object.entries(overrides)) {
    const type = getComponentType(name);
    if (!type) continue;
    const data = world.get(root, type) ?? world.add(root, type);
    Object.assign(data, JSON.parse(JSON.stringify(fields)));
    world.changed(root, type);
  }
  return root;
}
