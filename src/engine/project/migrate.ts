/**
 * Project file versions. Every project file says `format: "zron-project"` and a `version`. When the format
 * changes, a migration from the old version to the next is added here; opening an older file runs the steps
 * in order, so a project saved by any earlier release opens in this one. Files from a newer release are
 * refused with a clear message instead of being half-read.
 */
export const PROJECT_FORMAT = 'zron-project';
export const PROJECT_VERSION = 2;

type Migration = (p: any) => any;

/** `MIGRATIONS[n]` turns a version n file into version n + 1. */
const MIGRATIONS: Record<number, Migration> = {
  // 1 -> 2: projects record the engine version that saved them and keep a list of scenes (one, "Main", for
  // now: the editor still edits one scene at a time).
  1: (p) => ({ ...p, version: 2, engine: p.engine ?? '0.1', scenes: p.scenes ?? [{ name: p.scene?.name ?? 'Main' }] }),
};

export interface MigrationResult { project: any; from: number; steps: number }

/** Brings any supported project object up to `PROJECT_VERSION`. Throws on other formats or newer versions. */
export function migrateProject(input: any): MigrationResult {
  if (!input || typeof input !== 'object' || input.format !== PROJECT_FORMAT) throw new Error('not a Zron project file');
  const from = Number.isInteger(input.version) ? input.version : 1;
  if (from > PROJECT_VERSION) throw new Error(`this project was saved by a newer Zron Engine (format ${from}); this editor reads up to ${PROJECT_VERSION}`);
  let p = input, steps = 0;
  for (let v = from; v < PROJECT_VERSION; v++) {
    const m = MIGRATIONS[v];
    if (!m) throw new Error(`no migration from project format ${v}`);
    p = m(p);
    steps++;
  }
  return { project: p, from, steps };
}
