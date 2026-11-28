import { describe, it, expect, beforeAll } from 'vitest';

describe('input action maps', () => {
  let Input: any;
  beforeAll(async () => {
    (globalThis as any).window = new EventTarget();
    Input = (await import('../../src/engine/input/input')).Input;
  });
  it('reports press edges, holds and axes from any binding', () => {
    const inp = new Input(new EventTarget());
    inp.bind({ buttons: { jump: ['Space', 'Pad:A'] }, axes: { moveX: { negative: ['KeyA'], positive: ['KeyD'] } } });
    inp.simulate('Space', true);
    inp.update();
    expect(inp.pressed('jump')).toBe(true);
    expect(inp.held('jump')).toBe(true);
    inp.endFrame(); inp.update();
    expect(inp.pressed('jump')).toBe(false);
    inp.simulate('Space', false);
    inp.update();
    expect(inp.released('jump')).toBe(true);
    inp.simulate('KeyD', true);
    expect(inp.axis('moveX')).toBe(1);
    inp.simulate('KeyA', true);
    expect(inp.axis('moveX')).toBe(0);
  });
  it('counts a press and release inside one frame', () => {
    const inp = new Input(new EventTarget());
    inp.bind({ buttons: { fire: ['Mouse0'] } });
    inp.simulate('Mouse0', true); inp.simulate('Mouse0', false);
    inp.update();
    expect(inp.pressed('fire')).toBe(true);
  });
  it('touch stick feeds axes', () => {
    const inp = new Input(new EventTarget());
    inp.bind({ axes: { moveY: { touch: 'LY', invert: true } } });
    inp.setTouchAxis('LY', -0.7);
    expect(inp.axis('moveY')).toBeCloseTo(0.7);
    expect(inp.lastDevice).toBe('touch');
  });
});
