/**
 * Components are plain data described by a schema. The schema drives three things at once:
 * default values, serialization to scene JSON, and the editor inspector.
 */

/** Field kinds the inspector knows how to edit and the serializer knows how to copy. */
export type FieldKind =
  | 'number'
  | 'int'
  | 'boolean'
  | 'string'
  | 'color'
  | 'vec2'
  | 'vec3'
  | 'quat'
  | 'enum'
  | 'asset'
  | 'entity'
  | 'json';

export interface FieldSpec {
  kind: FieldKind;
  default: unknown;
  /** Options for `enum` fields. */
  options?: readonly string[];
  min?: number;
  max?: number;
  step?: number;
  /** Shown in the inspector instead of the key. */
  label?: string;
  /** Hidden from the inspector (still serialized). */
  hidden?: boolean;
  /** Not written to scene JSON or saves. */
  transient?: boolean;
}

export type Schema = Record<string, FieldSpec>;

/** Turns a schema into the TypeScript shape of a component instance. */
export type DataOf<S extends Schema> = {
  [K in keyof S]: S[K]['kind'] extends 'number' | 'int'
    ? number
    : S[K]['kind'] extends 'boolean'
      ? boolean
      : S[K]['kind'] extends 'string' | 'enum' | 'asset' | 'color'
        ? string
        : S[K]['kind'] extends 'vec2'
          ? [number, number]
          : S[K]['kind'] extends 'vec3'
            ? [number, number, number]
            : S[K]['kind'] extends 'quat'
              ? [number, number, number, number]
              : S[K]['kind'] extends 'entity'
                ? number
                : any;
};

export interface ComponentType<S extends Schema = Schema> {
  readonly name: string;
  readonly schema: S;
  /** Internal numeric id, stable for the life of the page. */
  readonly id: number;
  /** Makes a fresh instance with defaults, then applies `init`. */
  create(init?: Partial<DataOf<S>>): DataOf<S>;
  /** Copies only schema fields that are not transient into JSON-safe data. */
  serialize(data: DataOf<S>): Record<string, unknown>;
  /** Category shown in the editor's Add Component menu. */
  readonly category: string;
}

const registry = new Map<string, ComponentType<any>>();
let nextId = 1;

function clone(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(clone);
  if (v && typeof v === 'object') return JSON.parse(JSON.stringify(v));
  return v;
}

/**
 * Defines (and registers) a component type.
 *
 * ```ts
 * const Health = defineComponent('Health', {
 *   hp: { kind: 'number', default: 100, min: 0 },
 * });
 * world.add(e, Health, { hp: 50 });
 * ```
 */
export function defineComponent<S extends Schema>(
  name: string,
  schema: S,
  opts: { category?: string } = {},
): ComponentType<S> {
  const existing = registry.get(name);
  const type: ComponentType<S> = {
    name,
    schema,
    id: existing ? existing.id : nextId++,
    category: opts.category ?? 'Custom',
    create(init) {
      const out: Record<string, unknown> = {};
      for (const k in schema) out[k] = clone(schema[k].default);
      if (init) for (const k in init) out[k] = clone((init as Record<string, unknown>)[k]);
      return out as DataOf<S>;
    },
    serialize(data) {
      const out: Record<string, unknown> = {};
      for (const k in schema) {
        if (schema[k].transient) continue;
        out[k] = clone((data as Record<string, unknown>)[k]);
      }
      return out;
    },
  };
  // Re-defining a name (hot reload) replaces the type in place, keeping its id.
  registry.set(name, type);
  return type;
}

export function getComponentType(name: string): ComponentType | undefined {
  return registry.get(name);
}

export function allComponentTypes(): ComponentType[] {
  return [...registry.values()];
}
