/**
 * Text to game: a declarative game spec, an offline rule-based generator with clarifying questions, a level builder that turns a spec into a normal scene, and the built-in looks and game scripts the
 * scene uses. See docs/text-to-game.md.
 */
export * from './spec';
export * from './offline';
export * from './build';
export * from './refine';
export * from './looks';
export * from './look-system';
export * from './state';
export * from './textures';
export { Music, type Mood } from './music';
export { registerControllers } from './controllers';
export { registerActors } from './actors';

import { generateOffline } from './offline';
import { buildProject } from './build';

/** Prompt -> editor project, offline. The one-call version of generateOffline + buildProject. */
export function textToGame(prompt: string) {
  const g = generateOffline(prompt);
  const p = buildProject(g.spec);
  return { project: p, spec: p.spec, notes: g.notes, repairs: [...g.repairs, ...p.repairs] };
}
export * from './questions';
export * from './intent';
export * from './shell';
