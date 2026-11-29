# Bug Swarm: how it's made

A top-down 2D arena survival game in [main.ts](main.ts).

**Arena.** A walled `Tilemap` with the neon tileset; only the metal walls are solid. Gravity is off.

**Ship.** A sprite on the `TopDown2D` mover (eight-way, with acceleration). It turns to face the mouse; on touch
screens, with a gamepad, and for the bot it aims at the nearest bug. It fires all the time.

**Pools.** Bullets, bugs, pickups and sparks are made once at the start and switched on and off
(`world.setEnabled`), so a busy wave creates nothing new and the frame time stays flat. A sprite that is switched
back on starts its animation again, which is what the spark effect relies on.

**Waves.** Each wave sends more bugs, faster, from random points on the walls; from wave four some bugs are big and
take three hits. Bugs steer at you, wobble, and push away from each other so they spread out. Clearing a wave is
worth a bonus; one bug in sixteen drops a heart or a rapid-fire bolt.

**Around it.** `GameShell` for the menu, pause, end screen and high scores; synthesised sounds; bloom makes the bolts
and sparks glow. `?bot=1` plays it with a bot that keeps away from bugs and picks up power-ups.
