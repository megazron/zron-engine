# Topple: how it's made

A 2D physics puzzle in [main.ts](main.ts).

**Physics.** Crates, planks, pillars and orbs are dynamic rigid bodies held to the XY plane (`RigidBody.plane2d`),
on the same Rapier solver the 3D games use. Towers lean, slide and topple on their own; nothing is scripted.

**Levels.** Each level is a short list of pieces (`['crate', x, y]`). An orb counts as down once it is below the top
of the ground. You get a fixed number of shots; unused shots are worth 500 each.

**Aiming.** Press near the launcher, drag back and let go. The pull sets the launch velocity; a dotted arc shows the
throw. The ball gets its body only when it is thrown (with continuous collision on, so it cannot tunnel through a
thin plank).

**Around it.** `GameShell` for the menu, pause and scores. `R` restarts a level. `?bot=1` lobs at the highest orb,
working out the speed for the distance and trying a slightly different angle each time.
