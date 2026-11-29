# Neon Laps: how it's made

A three-lap kart race in [main.ts](main.ts), built from a **game spec**: the same JSON format Text to Game writes.

**The spec.** A `race` on a large `track` in the `city` at `night` with the `neon` palette, a `kart`, eight gates,
a finish line, cones, boost pads, towers and lamps, and `rules.laps: 3`. `Z.buildProject` turns it into a normal
scene: the track and its road texture, the gates in order, the kart on the `Vehicle` controller, and the
`GameRules` script that keeps the gates, laps and time.

**Laps.** The rules count gates in order; at the finish line with every gate passed, the lap goes up and the gates
start again, until the last lap ends the race.

**Around it.** `GameRules` has its own title and end cards; here its `hostUi` prop hands them to `GameShell`, which
keeps a best-times table (lower is better). `?bot=1` lets the built-in bot drive.
