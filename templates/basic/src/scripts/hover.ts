import { defineScript } from 'zron-engine';

// Edit this file while `zron dev` runs: the orb picks up the new code without a reload and keeps its state.
defineScript('Hover', {
  props: { height: { kind: 'number', default: 0.4 }, speed: { kind: 'number', default: 1.5 } },
  start(ctx) {
    ctx.state.y = ctx.transform.position[1];
    ctx.state.t = 0;
  },
  update(ctx, dt) {
    ctx.state.t += dt;
    ctx.transform.position[1] = ctx.state.y + Math.sin(ctx.state.t * ctx.props.speed) * ctx.props.height;
  },
});

if (import.meta.hot) import.meta.hot.accept();
