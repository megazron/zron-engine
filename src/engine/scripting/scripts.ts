import type { Entity, System, World } from '../ecs/world';
import { Script, Transform } from '../components';
import type { FieldSpec } from '../ecs/component';

/** What a script sees: its entity, the world, its props and the engine services. */
export interface ScriptContext<P = Record<string, any>> {
  entity: Entity;
  world: World;
  props: P;
  /** Per-instance state that survives hot reload. */
  state: Record<string, any>;
  /** Shorthand for world.get(entity, Transform). */
  transform: ReturnType<typeof Transform.create>;
  /** Engine services (renderer, physics, input, audio, assets...). */
  get<T>(service: string): T;
}

export interface ScriptDef<P extends Record<string, any> = Record<string, any>> {
  /** Declared props with defaults; also shown in the editor inspector. Give `P` explicitly for typed props. */
  props?: Record<string, FieldSpec>;
  start?(ctx: ScriptContext<P>): void;
  update?(ctx: ScriptContext<P>, dt: number): void;
  fixedUpdate?(ctx: ScriptContext<P>, dt: number): void;
  /** Contact with another physics entity (triggers included). */
  contact?(ctx: ScriptContext<P>, other: Entity, started: boolean): void;
  destroy?(ctx: ScriptContext<P>): void;
}

const defs = new Map<string, ScriptDef<any>>();
const versions = new Map<string, number>();
const listeners = new Set<(name: string) => void>();

/**
 * Registers a script. Calling it again with the same name (which is what happens when Vite hot-reloads
 * the module) swaps the code in place: running instances keep their `state` and get the new functions
 * on their next frame, without restarting the scene.
 *
 * ```ts
 * defineScript('Spin', {
 *   props: { speed: { kind: 'number', default: 90 } },
 *   update(ctx, dt) { ctx.transform.rotation[1] += ctx.props.speed * dt; },
 * });
 * ```
 */
export function defineScript<P extends Record<string, any>>(name: string, def: ScriptDef<P>): ScriptDef<P> {
  const reload = defs.has(name);
  defs.set(name, def);
  versions.set(name, (versions.get(name) ?? 0) + 1);
  if (reload) for (const fn of listeners) fn(name);
  return def;
}

export function getScript(name: string) {
  return defs.get(name);
}
export function scriptNames() {
  return [...defs.keys()];
}
export function scriptVersion(name: string) {
  return versions.get(name) ?? 0;
}
/** Subscribe to hot reloads (the editor shows a toast). */
export function onScriptReload(fn: (name: string) => void) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

interface Instance {
  name: string;
  ctx: ScriptContext;
  started: boolean;
  version: number;
}

/** Runs Script components: start once, update every frame, fixedUpdate at the physics rate, contact on collisions. */
export class ScriptSystem implements System {
  name = 'scripts';
  phase = 'update' as const;
  order = 0;
  private inst = new Map<Entity, Instance>();
  private off: (() => void)[] = [];
  /** Errors are caught per script so one broken script does not stop the game; the last ones are kept here. */
  readonly errors: { script: string; entity: Entity; error: unknown }[] = [];

  init(world: World) {
    const kill = (e: Entity) => {
      const i = this.inst.get(e);
      if (!i) return;
      this.call(i, 'destroy');
      this.inst.delete(e);
    };
    this.off.push(
      world.on('entity:destroyed', kill),
      world.on('component:removed', ({ entity, type }: any) => type === Script && kill(entity)),
      world.on('physics:contact', ({ a, b, started }: any) => {
        const ia = this.inst.get(a), ib = this.inst.get(b);
        if (ia) this.call(ia, 'contact', b, started);
        if (ib) this.call(ib, 'contact', a, started);
      }),
    );
    // the fixed phase is driven by a small companion system
    world.addSystem({ name: 'scripts-fixed', phase: 'fixed', order: -10, run: (w, dt) => this.fixed(w, dt) });
  }

  private call(i: Instance, fn: keyof ScriptDef, ...args: unknown[]) {
    const def = defs.get(i.name) as any;
    if (!def?.[fn]) return;
    try {
      def[fn](i.ctx, ...args);
    } catch (error) {
      this.errors.push({ script: i.name, entity: i.ctx.entity, error });
      if (this.errors.length > 50) this.errors.shift();
      console.error(`[zron] script ${i.name} ${String(fn)} failed`, error);
    }
  }

  private sync(world: World) {
    for (const e of world.query([Script])) {
      const s = world.get(e, Script)!;
      let i = this.inst.get(e);
      if (i && i.name !== s.name) {
        this.call(i, 'destroy');
        this.inst.delete(e);
        i = undefined;
      }
      if (!i && s.name && defs.has(s.name)) {
        const def = defs.get(s.name)!;
        const props: Record<string, any> = {};
        for (const [k, spec] of Object.entries(def.props ?? {})) props[k] = (s.props as any)?.[k] ?? JSON.parse(JSON.stringify((spec as FieldSpec).default ?? null));
        const ctx: ScriptContext = {
          entity: e,
          world,
          props,
          state: {},
          get transform() { return world.get(e, Transform)!; },
          get: (n) => world.service(n),
        };
        i = { name: s.name, ctx, started: false, version: scriptVersion(s.name) };
        this.inst.set(e, i);
      }
      if (i && !i.started) {
        i.started = true;
        this.call(i, 'start');
      }
    }
  }

  private fixed(world: World, dt: number) {
    for (const [e, i] of this.inst) if (world.isEnabled(e)) this.call(i, 'fixedUpdate', dt);
  }

  run(world: World, dt: number) {
    this.sync(world);
    for (const [e, i] of this.inst) {
      if (!world.isEnabled(e)) continue;
      const v = scriptVersion(i.name);
      if (v !== i.version) {
        // hot reload: keep state, refresh props that were added in the new version
        i.version = v;
        const def = defs.get(i.name)!;
        for (const [k, spec] of Object.entries(def.props ?? {})) if (!(k in i.ctx.props)) i.ctx.props[k] = (spec as FieldSpec).default;
      }
      this.call(i, 'update', dt);
    }
  }

  instance(e: Entity) {
    return this.inst.get(e)?.ctx;
  }

  dispose() {
    for (const i of this.inst.values()) this.call(i, 'destroy');
    this.inst.clear();
    for (const f of this.off) f();
  }
}
