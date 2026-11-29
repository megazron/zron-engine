# Fox and the Berries: how it's made

This one was not written: it was described. [main.ts](main.ts) holds the words and nothing else about the game.

1. Prompt: *"a third-person game where a fox collects glowing berries in a misty forest before nightfall, avoid wolves"*
2. Refine: *"more berries"*
3. Refine: *"add 3 hearts"*
4. Refine: *"make the wolves slow"*

The offline generator reads the prompt into a game spec (a fox, berries that glow, wolves that chase, mist, a day
that turns to night over the timer), each refinement changes that spec, and the engine builds the spec into a scene
with built-in looks and game scripts. The page does this on every load; the same words always give the same game.

The card in the corner shows the prompt and what each refinement changed. *Open the prompt in the editor* takes it
to the Text to Game panel, where every part of the result is a normal entity you can move, change or delete.
