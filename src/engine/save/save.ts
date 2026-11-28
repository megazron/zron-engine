/**
 * Save system: named slots, versioned data with migrations, and pluggable storage
 * (localStorage by default, IndexedDB for larger saves, memory for tests).
 */

export interface SaveStorage {
  get(key: string): Promise<string | null>;
  set(key: string, value: string): Promise<void>;
  remove(key: string): Promise<void>;
  keys(prefix: string): Promise<string[]>;
}

export class MemoryStorage implements SaveStorage {
  readonly data = new Map<string, string>();
  async get(k: string) { return this.data.get(k) ?? null; }
  async set(k: string, v: string) { this.data.set(k, v); }
  async remove(k: string) { this.data.delete(k); }
  async keys(p: string) { return [...this.data.keys()].filter((k) => k.startsWith(p)); }
}

export class LocalStorage implements SaveStorage {
  async get(k: string) { return localStorage.getItem(k); }
  async set(k: string, v: string) { localStorage.setItem(k, v); }
  async remove(k: string) { localStorage.removeItem(k); }
  async keys(p: string) {
    const out: string[] = [];
    for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i)!; if (k.startsWith(p)) out.push(k); }
    return out;
  }
}

/** A tiny promise wrapper over one IndexedDB object store. Also used by the editor for projects. */
export class IDBStorage implements SaveStorage {
  private db: Promise<IDBDatabase>;
  constructor(dbName = 'zron', private store = 'kv') {
    this.db = new Promise((res, rej) => {
      const r = indexedDB.open(dbName, 1);
      r.onupgradeneeded = () => r.result.createObjectStore(store);
      r.onsuccess = () => res(r.result);
      r.onerror = () => rej(r.error);
    });
  }
  private async tx<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest): Promise<T> {
    const db = await this.db;
    return new Promise((res, rej) => {
      const q = fn(db.transaction(this.store, mode).objectStore(this.store));
      q.onsuccess = () => res(q.result as T);
      q.onerror = () => rej(q.error);
    });
  }
  async get(k: string) { return (await this.tx<string | undefined>('readonly', (s) => s.get(k))) ?? null; }
  async set(k: string, v: string) { await this.tx('readwrite', (s) => s.put(v, k)); }
  async remove(k: string) { await this.tx('readwrite', (s) => s.delete(k)); }
  async keys(p: string) { return ((await this.tx<IDBValidKey[]>('readonly', (s) => s.getAllKeys())) as string[]).filter((k) => String(k).startsWith(p)); }
  /** Raw values (Blobs for asset files). */
  async getRaw(k: string) { return this.tx<any>('readonly', (s) => s.get(k)); }
  async setRaw(k: string, v: unknown) { await this.tx('readwrite', (s) => s.put(v, k)); }
}

export interface SaveFile<T> {
  game: string;
  version: number;
  slot: string;
  savedAt: string;
  data: T;
}

export type Migration = (data: any) => any;

export class SaveSystem<T = unknown> {
  /** migrations[n] turns version n data into version n+1. */
  private migrations: Record<number, Migration> = {};

  constructor(
    readonly game: string,
    readonly version = 1,
    readonly storage: SaveStorage = typeof localStorage !== 'undefined' ? new LocalStorage() : new MemoryStorage(),
  ) {}

  private key(slot: string) {
    return `zron-save:${this.game}:${slot}`;
  }

  migrate(from: number, fn: Migration) {
    this.migrations[from] = fn;
    return this;
  }

  async save(slot: string, data: T): Promise<SaveFile<T>> {
    const f: SaveFile<T> = { game: this.game, version: this.version, slot, savedAt: new Date().toISOString(), data };
    await this.storage.set(this.key(slot), JSON.stringify(f));
    return f;
  }

  /** Loads a slot, running migrations up to the current version. Returns null for empty or corrupt slots. */
  async load(slot: string): Promise<SaveFile<T> | null> {
    const raw = await this.storage.get(this.key(slot));
    if (!raw) return null;
    let f: SaveFile<any>;
    try { f = JSON.parse(raw); } catch { return null; }
    if (f.game !== this.game) return null;
    while (f.version < this.version) {
      const m = this.migrations[f.version];
      if (!m) throw new Error(`no save migration from version ${f.version}`);
      f = { ...f, data: m(f.data), version: f.version + 1 };
    }
    if (f.version > this.version) return null;
    return f;
  }

  async has(slot: string) {
    return (await this.storage.get(this.key(slot))) !== null;
  }
  async remove(slot: string) {
    await this.storage.remove(this.key(slot));
  }
  async slots(): Promise<string[]> {
    const p = this.key('');
    return (await this.storage.keys(p)).map((k) => k.slice(p.length));
  }
  /** The whole save as a downloadable string (players can back up or move saves). */
  async export(slot: string) {
    return this.storage.get(this.key(slot));
  }
  async import(text: string) {
    const f = JSON.parse(text) as SaveFile<T>;
    if (f.game !== this.game) throw new Error('save is for another game');
    await this.storage.set(this.key(f.slot), text);
    return f.slot;
  }
}
