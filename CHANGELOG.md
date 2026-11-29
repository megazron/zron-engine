# Changelog

## Unreleased (v0.2 in progress)

### Added
- **Text to Game.** Describe a game, get a playable, editable project. A versioned game spec (`schema/game-spec.schema.json`) with closed lists; `validateSpec` repairs any input; `buildGame` turns a spec into ordinary scene JSON. Offline rule-based generator (free, deterministic, runs in the browser, no account or key) with clarifying multiple-choice questions when the prompt leaves essentials open. Refine as a diff with undo. Editor panel (toolbar **Text to Game**, Alt+G), `zron gen` on the CLI, a live offline demo on the site, docs page.
- Built-in procedural **looks** (`Look` component): 27 creatures and characters, 5 vehicles, pickups, props, goals, hazards; merged vertex-coloured meshes; procedural animation from movement. Shown in edit mode.
- Procedural textures through `proc:` URLs (grass, sand, snow, rock, tiles, metal, planks...).
- Controllers: first-person, top-down, side-scroller, vehicle (third-person existed).
- Game scripts: GameRules (goals, timer, lives, score, HUD, title and end cards, light over time, spawners), Collectible, Enemy (idle, wander, patrol, chase, flee, shoot, guard), Npc, Hazard, Goal, Checkpoint, Projectile, Weather. Generated background music.
- A simple bot (`gameState(world).autopilot`) used by tests and recordings to check levels can be finished.
- Player page: `?gen=`, `?bot=1`, `?autostart=1`.

### Changed
- New look for the editor, site and docs: near-black, frosted-glass panels floating over a full-window viewport, one green accent, visible keyboard focus. Optional light theme. Panels collapse (Alt+1, Alt+2, Alt+3).
- The Vault sample: the jump pad moved to the foot of the upper deck (a straight-up launch from the corridor landed back on the pad and the recording bot looped) and glows less (it washed the screen green with bloom).

## v0.1 (2026-11-29)
First public version: runtime (ECS, rendering, physics, animation, audio, input, assets, prewarm, saves, scripting, perf tools), browser editor, CLI, two samples, site and docs.
