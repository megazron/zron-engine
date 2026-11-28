# Input

Game code reads **actions**, not keys. One action can be bound to keys, mouse buttons, gamepad buttons and on-screen touch buttons at once.

```ts
app.input.bind({
  buttons: { fire: ['Mouse0', 'Pad:RT', 'Touch:fire'], jump: ['Space', 'Pad:A'] },
  axes: {
    moveX: { negative: ['KeyA'], positive: ['KeyD'], pad: 'LX', touch: 'LX' },
  },
});

if (app.input.pressed('jump')) { /* this frame only */ }
if (app.input.held('fire')) { /* every frame it is down */ }
const x = app.input.axis('moveX');   // -1..1
```

The default map (`defaultActions`) has `jump`, `interact`, `sprint`, `pause`, `reset` and the axes `moveX`, `moveY`, `lookX`, `lookY`.

## Bindings

- Keyboard: `KeyboardEvent.code` names (`KeyW`, `Space`, `ShiftLeft`, `ArrowUp`).
- Mouse: `Mouse0` (left), `Mouse1`, `Mouse2`; mouse movement through an axis with `mouse: 'X'`.
- Gamepad (standard mapping): `Pad:A`, `Pad:B`, `Pad:X`, `Pad:Y`, `Pad:LB`, `Pad:RB`, `Pad:LT`, `Pad:RT`, `Pad:Start`, `Pad:Select`, d-pad `Pad:Up` and so on; sticks `LX`, `LY`, `RX`, `RY` with a dead zone.
- Touch: `addTouchControls(app.input, element, buttons)` adds an on-screen stick (left half) and buttons; it only appears on touch screens.

`input.rebind(action, bindings)` changes a binding at runtime (for a controls menu). `input.lastDevice` says whether to show keyboard, gamepad or touch prompts.

A press and release inside one frame still counts as a press, so quick taps are never lost.
