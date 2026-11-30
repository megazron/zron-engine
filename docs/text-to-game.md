# Text to Game

Type a description, get a playable game that opens as a normal Zron project. *"A third-person game where a fox collects glowing berries in a misty forest before nightfall, avoid wolves"* becomes a misty forest with a fox you control, glowing berries to find, wolves that chase you, a timer, light that fades towards night as it runs out, a HUD, music and a win screen. Then you can move things in the scene, change them in the inspector, press Play and build it like anything else.

Open it from the **Text to Game** button in the editor toolbar, or from the command line with `zron gen "your prompt"`.

## How it works

The generator never writes code. It writes a **game spec**: a small JSON document that says which genre template to use and fills in the world, the player, groups of things, the rules, the HUD and the sound. The engine then builds the scene from the spec using built-in parts only:

1. **Spec.** A versioned JSON format with closed lists of everything: genres, layouts, biomes, looks, behaviours, goals. The schema is published at [game-spec.schema.json](../game-spec.schema.json).
2. **Validate and repair.** Whatever comes in (from the offline parser, from the AI, or typed by hand) goes through `validateSpec`. Unknown keys are dropped, values outside the lists snap to the nearest known one, numbers are clamped, text loses any markup, and the rules are made winnable (a collect goal with nothing to collect gets pickups, a defeat goal turns on the player's attack).
3. **Build.** `buildGame` lays out the level (open ground, a walled arena, a grid of rooms, a race track or a line of platforms), sets sky, light, fog and colour grade from biome, time of day and palette, places each group by its placement rule, and adds one Game entity that runs the rules. The result is plain scene JSON made of built-in components (`Transform`, `MeshRenderer`, `Collider`, `Look`, `Light`, `AudioSource`, `Script`) and built-in scripts.

Because the output is an ordinary scene, every generated game can be edited by hand afterwards, saved, exported and built like a project you made yourself.

## The generator

Free, instant, no account, no key, works without a network: everything runs in your browser (or in Node for the CLI) and nothing is sent anywhere. A rule-based reader of the prompt looks for known words (genres, controls, about 250 creature, item, prop and place words, times, weather, moods, numbers like "a dozen" or "3 lives", time limits like "90 seconds" or "before nightfall"), works out who you play, what is to be collected or avoided, and maps that onto a genre template and the behaviour library. The same prompt always gives the same game. It reads a little more than single words:

- **Negation**: "no wolves", "without enemies", "don't add any spiders" leave those out (and "without being seen" is not a negation).
- **Friend or foe** from the words around a creature: "a friendly dragon" is someone to talk to, "hungry wolves roam" are enemies that wander, "a fox chases chickens" makes the fox you and the chickens the catch.
- **Quantities in words**: "twenty-five coins", "half a dozen keys", "3 to 5 goblins", "between 2 and 6 bats".
- **Relations**: "skeletons guard the gems" places the skeletons around the gems (spec field `near`) and makes them guards.
- **Holding out**: "defend the tower for 2 minutes", "protect the village until dawn", "hold off the horde for 90 seconds" make a survive game with that timer, not a game about defeating everything.

It is still a reader of patterns, not of meaning: unusual phrasing gets the template. The panel lists what it recognised, so you can see why you got what you got.

## The on-device model (optional)

Choose **On-device model** under *Reader* in the panel. A small instruct model then reads your prompt, on your own GPU, inside the browser:

- **Models**: Qwen2.5 1.5B Instruct (about 880 MB) or Qwen2.5 0.5B Instruct (about 290 MB, faster, less accurate). Both Apache-2.0 (licence checked on the model cards). They run with [WebLLM](https://github.com/mlc-ai/web-llm) (Apache-2.0) through WebGPU.
- **Download once**: the weights come from the model's public page on Hugging Face the first time (no account, no key, the panel shows the size first), and your browser keeps them; after that it works offline. What you type never leaves the browser.
- **Constrained**: the model's answer is grammar-constrained to a short JSON *intent* (who you play, where, the things in the game and their roles, the goal, numbers, one question if the prompt is too vague). It cannot answer with anything else. The engine's deterministic code turns the intent into a spec and `validateSpec` checks it, as for every other spec. The panel shows the model's one-line reading of your prompt, the same thing in plain words, and the time it took.
- **Why an intent, not the whole spec**: the intent is a tenth of the tokens, which is what makes a model this size fast enough on a laptop GPU, and small models fill a short form far more reliably than a long one.
- **Without WebGPU** (or before the download) the offline reader is used.

What it adds over the offline reader: words it has never seen mapped to the nearest built-in look ("a squirrel" to the mouse look, "a jungle temple" to a forest), roles from whole sentences, and a question when the prompt is truly vague. What it does not add: new mechanics, new art, or anything outside the spec. Times on real hardware are in [performance](performance.html#text-to-game).

## Questions

When the prompt leaves an essential open (what kind of game, how the camera follows you, who you play, whether anything is against you, where it happens), the panel asks up to three short multiple-choice questions before building. A sensible answer is already picked, so **Skip, choose for me** always works, and the box *Ask me when something is unclear* turns questions off. Your answers are added to the prompt as plain words, so you can see exactly what they changed. A refine the reader cannot make sense of gets a question too.

## Refine

Below the prompt, a second box changes the current game: *"make it night"*, *"more wolves"*, *"add 5 red gems"*, *"no rain"*, *"remove the rocks"*, *"3 lives"*, *"90 seconds"*, *"first person"*, *"play as a cat"*, *"title: Fox Dash"*. A refine is a diff applied to the spec: the panel shows each change (`world.time = "night"`, `~ Wolves: count 6`, `+ 5 x Red gems`), rebuilds the game, and **Undo** goes back one step (up to 30). 
You can also edit the spec JSON in the panel directly and press **Apply spec**.

## What a spec can say

| Part | Choices |
|---|---|
| genre (template) | collect, survival, race, platformer, adventure, arena, escape, stealth |
| world.kind | open, arena, rooms, track, platforms |
| world.biome | forest, meadow, desert, snow, beach, swamp, volcano, city, space, cave, dungeon, lab |
| world.time / cycle | dawn, day, dusk, night; light can turn to night or to day over the timer |
| world.weather | clear, mist, fog, rain, snow, dust, embers |
| world.palette | natural, warm, cool, neon, pastel, dark, vivid |
| player.controller | third-person, first-person, top-down, side-scroller, vehicle |
| entity kinds | pickup, powerup, enemy, npc, prop, hazard, goal, checkpoint |
| enemy behaviours | idle, wander, patrol, chase, flee, shoot, guard |
| hunters | a chaser tires after 7 s on your heels (a trot for 3 s), and the pack backs off for 4 s after a catch, so a player who keeps moving can break away |
| rules.goal | collect, reach, survive, defeat, score, race; plus timer, lives, checkpoints, "then reach the goal" |
| HUD | score, timer, lives, counter, objective, compass |
| music moods | calm, tense, upbeat, eerie, heroic, none (generated live, no files) |
| scripts library | spin, bob, mover, pulse, spawner |

Looks (all built from primitives at run time, no downloaded or generated art): 27 characters and creatures (robot, fox, wolf, cat, dog, rabbit, deer, bear, boar, mouse, knight, wizard, explorer, goblin, skeleton, zombie, alien, penguin, ghost, slime, spider, bat, bird, bee, drone, dragon, chicken), 5 vehicles, 17 pickups, 28 props, 8 goals, 8 hazards and 3 checkpoint styles. Creatures and vehicles animate procedurally from how fast they move.

## Command line

```
npx zron gen "a kart race around a snowy track, 6 gates, 90 seconds"
npx zron gen "a cat sneaks past guards in a castle" --out castle-game
npx zron gen --spec my-game.spec.json
```

It writes `game.spec.json` and `<title>.zron.json` into the output folder (default: a folder named after the game). Open the editor, **Project > Import project file**, and pick the `.zron.json`.

## From code

```ts
import * as Z from 'zron-engine';
const { spec } = Z.generateOffline('a penguin gathers fish on the ice before time runs out');
spec.rules.lives = 5;
const { scene } = Z.buildGame(spec);   // validated and repaired on the way
app.loadScene(scene);
```

## What it can and cannot do

It can make small, complete, playable games from a short description: one level, a clear goal, things to find or avoid, a timer and lives if you want them, a title card, HUD and end screens, in one of five control schemes. The results are starting points that you then shape in the editor.

It cannot:

- **Invent mechanics.** Every game is one of eight templates, rules from a fixed list and behaviours from a small library. "A rhythm game", "a card game", "build a city" or "a chess variant" will come out as the nearest template (usually a collect game), not as what you asked for.
- **Make art.** Looks are a fixed kit of primitive-built models. "A fox" is the built-in low-poly fox in any colour you like; "a fox wearing a crown" is still the same fox.
- **Understand long stories, dialogue trees or cutscenes.** NPCs say a few lines when you walk up; that is all.
- **Make multi-level games, menus, inventories, saves, multiplayer or physics puzzles.** The engine can do several of those in code; the spec does not describe them.
- **Lay out levels by design.** Placement is rule-based and seeded (scattered, ring, cluster, along a path, far from the start...). It avoids overlaps and keeps the start clear, but it is not a level designer. "Another layout" in Refine rerolls the seed.
- **Laps.** A race is one lap through the gates in order.

The offline parser in particular is a word matcher: a sentence like "the wolves are friendly" will still make wolves enemies. When that happens, refine it ("remove the wolves", "add 2 friendly dogs"), or edit the spec.

## Testing

`tests/unit/textgame.test.ts` checks the schema, repair of bad input, the owner's example prompt, 30 varied prompts end to end into scenes, refine and diff, and the clarifying questions. The headless smoke test loads 30 generated games in a real browser, plays each for 10 seconds with no errors, then lets the built-in bot try to finish them and reports which it could. A bot finishing a level proves it can be finished; it says nothing about whether it is fun.
