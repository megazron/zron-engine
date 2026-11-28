import type { ComponentType, DataOf, Schema } from './component';

export type Entity = number;

/** When a system runs inside a frame. Fixed runs at the physics rate, the rest once per rendered frame. */
export type Phase = 'start' | 'fixed' | 'update' | 'late' | 'render';
const PHASES: Phase[] = ['start', 'fixed', 'update', 'late', 'render'];

export interface System {
  name: string;
  phase?: Phase;
  /** Lower runs first inside a phase. */
  order?: number;
  /** Called once when added to a world. */
  init?(world: World): void;
  run(world: World, dt: number): void;
  dispose?(world: World): void;
}

interface Meta {
  name: string;
  parent: Entity | 0;
  children: Entity[];
  enabled: boolean;
  /** Prefab source, kept so the editor can show and re-apply it. */
  prefab?: string;
  tags: Set<string>;
}

export class Query {
  readonly entities: Entity[] = [];
  private set = new Set<Entity>();
  constructor(
    readonly all: ComponentType[],
    readonly none: ComponentType[],
  ) {}
  /** @internal */ check(w: World, e: Entity) {
    const ok =
      w.isEnabled(e) && this.all.every((c) => w.has(e, c)) && !this.none.some((c) => w.has(e, c));
    if (ok && !this.set.has(e)) {
      this.set.add(e);
      this.entities.push(e);
    } else if (!ok && this.set.has(e)) {
      this.set.delete(e);
      const i = this.entities.indexOf(e);
      if (i >= 0) this.entities.splice(i, 1);
    }
  }
  [Symbol.iterator]() {
    // iterate a copy so systems may add or remove entities while looping
    return this.entities.slice()[Symbol.iterator]();
  }
  get size() {
    return this.entities.length;
  }
}

type Listener = (payload: any) => void;

/**
 * The world owns entities, their components, the hierarchy, systems and a small event bus.
 * Storage is one Map per component type, which keeps add/remove cheap and queries are cached and
 * kept up to date incrementally, so iterating a query costs nothing extra per frame.
 */
export class World {
  private next = 1;
  private meta = new Map<Entity, Meta>();
  private stores = new Map<number, Map<Entity, any>>();
  private types = new Map<number, ComponentType>();
  private queries = new Map<string, Query>();
  private systems: System[] = [];
  private listeners = new Map<string, Set<Listener>>();
  /** Shared services (renderer, physics, audio, input...) by name. */
  readonly services = new Map<string, unknown>();
  /** Seconds since the world started running. */
  time = 0;
  frame = 0;

  // ---------- entities ----------
  /** Makes an entity. Ids are never reused, so a stale id can never point at a new entity. */
  create(name = 'Entity', parent: Entity | 0 = 0, id?: Entity): Entity {
    let e: Entity;
    if (id !== undefined && !this.meta.has(id)) {
      e = id;
      this.next = Math.max(this.next, id + 1);
    } else e = this.next++;
    this.meta.set(e, { name, parent: 0, children: [], enabled: true, tags: new Set() });
    if (parent) this.setParent(e, parent);
    this.emit('entity:created', e);
    return e;
  }

  /** Removes an entity and all its children. */
  destroy(e: Entity) {
    const m = this.meta.get(e);
    if (!m) return;
    for (const c of m.children.slice()) this.destroy(c);
    this.setParent(e, 0);
    for (const [id, store] of this.stores) {
      if (store.has(e)) {
        const data = store.get(e);
        store.delete(e);
        this.emit('component:removed', { entity: e, type: this.types.get(id), data });
      }
    }
    this.meta.delete(e);
    for (const q of this.queries.values()) q.check(this, e);
    this.emit('entity:destroyed', e);
  }

  exists(e: Entity) {
    return this.meta.has(e);
  }

  get entities(): Entity[] {
    return [...this.meta.keys()];
  }

  /** Entities with no parent, in creation order. */
  roots(): Entity[] {
    return this.entities.filter((e) => this.meta.get(e)!.parent === 0);
  }

  name(e: Entity) {
    return this.meta.get(e)?.name ?? '';
  }
  rename(e: Entity, name: string) {
    const m = this.meta.get(e);
    if (m) m.name = name;
    this.emit('entity:renamed', e);
  }
  findByName(name: string): Entity | 0 {
    for (const [e, m] of this.meta) if (m.name === name) return e;
    return 0;
  }

  tag(e: Entity, t: string) {
    this.meta.get(e)?.tags.add(t);
  }
  untag(e: Entity, t: string) {
    this.meta.get(e)?.tags.delete(t);
  }
  hasTag(e: Entity, t: string) {
    return this.meta.get(e)?.tags.has(t) ?? false;
  }
  tags(e: Entity): string[] {
    return [...(this.meta.get(e)?.tags ?? [])];
  }
  withTag(t: string): Entity[] {
    return this.entities.filter((e) => this.hasTag(e, t));
  }

  prefabOf(e: Entity) {
    return this.meta.get(e)?.prefab;
  }
  setPrefab(e: Entity, p: string | undefined) {
    const m = this.meta.get(e);
    if (m) m.prefab = p;
  }

  isEnabled(e: Entity): boolean {
    let m = this.meta.get(e);
    while (m) {
      if (!m.enabled) return false;
      m = m.parent ? this.meta.get(m.parent) : undefined;
    }
    return this.meta.has(e);
  }
  setEnabled(e: Entity, on: boolean) {
    const m = this.meta.get(e);
    if (!m) return;
    m.enabled = on;
    const walk = (x: Entity) => {
      for (const q of this.queries.values()) q.check(this, x);
      for (const c of this.meta.get(x)!.children) walk(c);
    };
    walk(e);
    this.emit('entity:enabled', { entity: e, enabled: on });
  }
  /** The entity's own flag (not its parents'). */
  selfEnabled(e: Entity) {
    return this.meta.get(e)?.enabled ?? false;
  }

  // ---------- hierarchy ----------
  parent(e: Entity): Entity | 0 {
    return this.meta.get(e)?.parent ?? 0;
  }
  children(e: Entity): readonly Entity[] {
    return this.meta.get(e)?.children ?? [];
  }
  setParent(e: Entity, p: Entity | 0, index?: number) {
    const m = this.meta.get(e);
    if (!m) return;
    // refuse cycles
    for (let x: Entity | 0 = p; x; x = this.parent(x)) if (x === e) return;
    if (m.parent) {
      const pm = this.meta.get(m.parent);
      if (pm) pm.children.splice(pm.children.indexOf(e), 1);
    }
    m.parent = p;
    if (p) {
      const pm = this.meta.get(p)!;
      if (index === undefined || index > pm.children.length) pm.children.push(e);
      else pm.children.splice(index, 0, e);
    }
    this.emit('entity:reparented', e);
  }
  /** Depth-first list of an entity and all its descendants. */
  descendants(e: Entity): Entity[] {
    const out: Entity[] = [e];
    for (const c of this.children(e)) out.push(...this.descendants(c));
    return out;
  }

  // ---------- components ----------
  private store(t: ComponentType): Map<Entity, any> {
    let s = this.stores.get(t.id);
    if (!s) {
      s = new Map();
      this.stores.set(t.id, s);
      this.types.set(t.id, t);
    }
    return s;
  }

  add<S extends Schema>(e: Entity, t: ComponentType<S>, init?: Partial<DataOf<S>>): DataOf<S> {
    if (!this.meta.has(e)) throw new Error(`entity ${e} does not exist`);
    const data = t.create(init);
    this.store(t).set(e, data);
    for (const q of this.queries.values()) q.check(this, e);
    this.emit('component:added', { entity: e, type: t, data });
    return data;
  }

  remove(e: Entity, t: ComponentType) {
    const s = this.stores.get(t.id);
    if (!s || !s.has(e)) return;
    const data = s.get(e);
    s.delete(e);
    for (const q of this.queries.values()) q.check(this, e);
    this.emit('component:removed', { entity: e, type: t, data });
  }

  get<S extends Schema>(e: Entity, t: ComponentType<S>): DataOf<S> | undefined {
    return this.stores.get(t.id)?.get(e);
  }

  /** Like get, but throws if the component is missing. */
  req<S extends Schema>(e: Entity, t: ComponentType<S>): DataOf<S> {
    const d = this.get(e, t);
    if (!d) throw new Error(`${this.name(e)} (#${e}) has no ${t.name}`);
    return d;
  }

  has(e: Entity, t: ComponentType) {
    return this.stores.get(t.id)?.has(e) ?? false;
  }

  /** All components on an entity, by type. */
  componentsOf(e: Entity): { type: ComponentType; data: any }[] {
    const out: { type: ComponentType; data: any }[] = [];
    for (const [id, s] of this.stores) if (s.has(e)) out.push({ type: this.types.get(id)!, data: s.get(e) });
    return out;
  }

  /** Tell systems that a component's data was changed from outside (editor, network, save load). */
  changed(e: Entity, t: ComponentType) {
    this.emit('component:changed', { entity: e, type: t, data: this.get(e, t) });
  }

  /** A cached query. Calling it again with the same types returns the same live object. */
  query(all: ComponentType[], none: ComponentType[] = []): Query {
    const key = all.map((t) => t.id).join(',') + '|' + none.map((t) => t.id).join(',');
    let q = this.queries.get(key);
    if (!q) {
      q = new Query(all, none);
      for (const e of this.meta.keys()) q.check(this, e);
      this.queries.set(key, q);
    }
    return q;
  }

  // ---------- systems ----------
  addSystem(s: System) {
    this.systems.push(s);
    this.systems.sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
    s.init?.(this);
    return s;
  }
  removeSystem(name: string) {
    const i = this.systems.findIndex((s) => s.name === name);
    if (i >= 0) {
      this.systems[i].dispose?.(this);
      this.systems.splice(i, 1);
    }
  }
  getSystem<T extends System>(name: string): T | undefined {
    return this.systems.find((s) => s.name === name) as T | undefined;
  }
  get systemList(): readonly System[] {
    return this.systems;
  }

  /** Runs every system of one phase. */
  runPhase(phase: Phase, dt: number) {
    for (const s of this.systems) if ((s.phase ?? 'update') === phase) s.run(this, dt);
  }

  /** Runs all phases once with the same dt. Handy for tests and tools; the App drives a fixed-step loop instead. */
  step(dt: number) {
    for (const p of PHASES) this.runPhase(p, dt);
    this.time += dt;
    this.frame++;
  }

  // ---------- events ----------
  on(ev: string, fn: Listener) {
    let s = this.listeners.get(ev);
    if (!s) this.listeners.set(ev, (s = new Set()));
    s.add(fn);
    return () => s!.delete(fn);
  }
  emit(ev: string, payload?: unknown) {
    const s = this.listeners.get(ev);
    if (s) for (const fn of [...s]) fn(payload);
  }

  service<T>(name: string): T {
    const s = this.services.get(name);
    if (s === undefined) throw new Error(`service ${name} is not installed`);
    return s as T;
  }

  /** Destroys every entity and disposes systems. */
  dispose() {
    for (const e of this.roots()) this.destroy(e);
    for (const s of this.systems) s.dispose?.(this);
    this.systems = [];
    this.listeners.clear();
  }
}
