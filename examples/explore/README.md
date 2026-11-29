# Courtyard Lights: how it's made

The engine's first sample, [the courtyard](../../samples/courtyard/main.ts), turned into a finished game in
[main.ts](main.ts). The level code is the same; what changed is everything around it:

- a title menu with How to play and a best-times table (`GameShell`, lower is better),
- pause on `Esc` that freezes the world (`app.timeScale = 0`) and frees the mouse,
- a running timer and the cell count in the HUD,
- an end screen that records your time.

**The level.** A third-person robot (glTF made by the engine's own tool, skinned and animated with blended
locomotion), pushable crates and barrels (Rapier), a fountain with spatial sound, lamps that bloom, six energy
cells and a gate that opens when you have them all. Textures are drawn in code.
