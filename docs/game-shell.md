# Game shell: menus, pause, scores

`GameShell` is the frame around a game that every finished game needs and nobody wants to write twice:

- a loading bar,
- a title menu with Play, How to play and High scores,
- a HUD row of label and value chips,
- pause on `Esc` or `P` (and a pause button for touch screens) with Resume, Restart, How to play, Quit,
- a win or lose screen with the score, and a three-letter name when the score makes the table,
- a local high-score table (top five, kept in the browser's localStorage under `zron.hs.<id>`).

It does not run your game. It calls your hooks:

```ts
const shell = new Z.GameShell({ id: 'my-game', title: 'My Game', how: '<p><kbd>Space</kbd> jumps</p>' });
shell.onStart = () => reset();                         // Play pressed
shell.onPause = (on) => (app.timeScale = on ? 0 : 1);  // pause freezes the world
shell.onRestart = () => reset();                       // Restart, Play again, Quit to menu
shell.menu();
// during play
shell.hud([['score', String(score)], ['lives', '3']]);
shell.message('Checkpoint');
// at the end
shell.over(true, score, 'All coins found');
```

For times (lower is better) pass `lowerIsBetter: true` and `format: Z.formatTime`. `?autostart=1` in the page URL
skips the menu, which tests and recordings use.

The game-spec rules (`GameRules`, what Text to Game builds) have their own title and end cards. Set the rule's
`hostUi` prop to hand those to a GameShell instead; the racing example does this.
