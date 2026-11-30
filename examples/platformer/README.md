# Pixel Run: how it's made

A 2D platformer in two files: [main.ts](main.ts) (the game, about 230 lines) and [level.ts](level.ts) (the level
text and the test bot).

**Level.** The level is text: each character is a tile (`#` ground, `=` grass top, `^` spikes...) or a thing
(`o` coin, `s` slime, `k` crate, `C` checkpoint, `F` flag, `@` start). `Z.tilesFromText` turns the rows into tile
data for one `Tilemap`; the engine merges solid cells into a few boxes for physics and draws the map in one call.
Two more tilemaps far behind (hills, clouds) give depth. Change a row and reload: that is the level editor. You can
also paint it in the editor's Tiles palette.

**Hero.** A `Sprite` with the built-in `proc:sprite-hero` sheet, a `SpriteAnimator`, and the `Platformer2D` mover,
which does the feel: acceleration, coyote time (you can still jump just after leaving a ledge), a jump buffer (a
press just before landing counts), a short hop when you let go early, faster falls. The mover picks the run, jump
and fall clips and flips the sprite.

**Things.** Coins, slimes and checkpoints are plain entities with sprites; the game loop (`app.onFrame`) checks
distances. A slime is squashed when you land on it while falling, otherwise it costs a life. Slimes walk until
there is a wall or an edge, three tiles at most either side of where they start. Crates are 2D rigid bodies (`RigidBody.plane2d`), so you can push them and stand on them.
Spikes are found by looking up the tile under your feet.

**Camera.** `Camera2D` follows the hero with smoothing, a dead zone, a little look-ahead, and stays inside the level.

**Around it.** `GameShell` gives the menu, pause (`Esc`), the end screen and the high-score table. Touch controls
come from `addTouchControls`. All sounds are synthesised (`app.audio.synth`).

**Bot.** With `?bot=1` a test bot plays. Every physics step it simulates the hero's own moves (the `Platformer2D`
numbers) a second or two ahead: run on, a full jump now or a little later, a short hop, then one more move after
landing. It takes the plan that gets furthest without touching spikes, a hole or a slime, and in the air it steers
for the landing. `tests/unit/pixelrun.test.ts` runs it through the level in those rules and fails if it cannot
reach the flag without losing a life, so a level edit that makes a jump unfair is caught before anyone plays it.
