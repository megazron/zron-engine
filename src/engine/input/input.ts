/**
 * Input: keyboard, mouse, gamepad and touch, read through action maps so game code asks for "jump"
 * rather than "Space or gamepad A or the on-screen button".
 *
 * Binding strings:
 *   keyboard  `KeyW`, `Space`, `ShiftLeft` (KeyboardEvent.code)
 *   mouse     `Mouse0` (left), `Mouse1`, `Mouse2`
 *   gamepad   `Pad:A`, `Pad:B`, `Pad:X`, `Pad:Y`, `Pad:LB`, `Pad:RB`, `Pad:LT`, `Pad:RT`, `Pad:Start`, `Pad:Select`,
 *             `Pad:Up`, `Pad:Down`, `Pad:Left`, `Pad:Right`
 *   touch     `Touch:<name>` for on-screen buttons made with `addTouchButton`
 */

export type ButtonBinding = string;

export interface AxisBinding {
  /** Keys for -1 and +1. */
  negative?: string[];
  positive?: string[];
  /** Gamepad axis: `LX`, `LY`, `RX`, `RY`. */
  pad?: string;
  /** Mouse movement since last frame (`X` or `Y`), scaled. */
  mouse?: 'X' | 'Y';
  mouseScale?: number;
  /** Touch stick axis: `LX`/`LY` from the virtual stick. */
  touch?: string;
  /** Per-source sign or scale (screen and stick Y grow downwards; set -1 for a "forward is up" axis). */
  padScale?: number;
  touchScale?: number;
  invert?: boolean;
}

export interface ActionMap {
  buttons?: Record<string, ButtonBinding[]>;
  axes?: Record<string, AxisBinding>;
}

const PAD_BUTTONS = ['A', 'B', 'X', 'Y', 'LB', 'RB', 'LT', 'RT', 'Select', 'Start', 'LS', 'RS', 'Up', 'Down', 'Left', 'Right'];
const PAD_AXES: Record<string, number> = { LX: 0, LY: 1, RX: 2, RY: 3 };

/** Returns a value with the dead zone removed and the rest rescaled to 0..1. */
export function deadzone(v: number, dz = 0.15): number {
  const a = Math.abs(v);
  if (a < dz) return 0;
  return Math.sign(v) * Math.min(1, (a - dz) / (1 - dz));
}

export class Input {
  private down = new Set<string>();
  private pressedNow = new Set<string>();
  private releasedNow = new Set<string>();
  private prevActive = new Map<string, boolean>();
  private actionPressed = new Set<string>();
  private actionReleased = new Set<string>();
  private map: Required<ActionMap> = { buttons: {}, axes: {} };
  private padAxes = [0, 0, 0, 0];
  private touchAxes: Record<string, number> = {};
  mouseDelta = { x: 0, y: 0 };
  mouse = { x: 0, y: 0 };
  wheel = 0;
  /** Set when the last input came from a gamepad or touch, for showing the right prompts. */
  lastDevice: 'keyboard' | 'gamepad' | 'touch' = 'keyboard';
  enabled = true;
  private off: (() => void)[] = [];

  constructor(readonly target: HTMLElement | Window = window) {
    const on = <K extends keyof WindowEventMap>(t: EventTarget, ev: K, fn: (e: WindowEventMap[K]) => void, opts?: AddEventListenerOptions) => {
      t.addEventListener(ev, fn as EventListener, opts);
      this.off.push(() => t.removeEventListener(ev, fn as EventListener));
    };
    on(window, 'keydown', (e) => {
      if (!this.enabled || isTyping(e)) return;
      if (!e.repeat) this.press(e.code);
      this.lastDevice = 'keyboard';
    });
    on(window, 'keyup', (e) => this.release(e.code));
    on(window, 'blur', () => { for (const k of [...this.down]) this.release(k); });
    on(target as Window, 'mousedown', (e) => this.enabled && this.press('Mouse' + e.button));
    on(window, 'mouseup', (e) => this.release('Mouse' + e.button));
    on(window, 'mousemove', (e) => {
      this.mouse.x = e.clientX;
      this.mouse.y = e.clientY;
      if (!this.enabled) return;
      this.mouseDelta.x += e.movementX;
      this.mouseDelta.y += e.movementY;
    });
    on(window, 'wheel', (e) => { this.wheel += Math.sign(e.deltaY); }, { passive: true });
  }

  private press(code: string) {
    if (!this.down.has(code)) {
      this.down.add(code);
      this.pressedNow.add(code);
    }
  }
  private release(code: string) {
    if (this.down.delete(code)) this.releasedNow.add(code);
  }

  /** Replaces (or merges into) the action map. */
  bind(map: ActionMap, merge = true) {
    if (!merge) this.map = { buttons: {}, axes: {} };
    Object.assign(this.map.buttons, map.buttons ?? {});
    Object.assign(this.map.axes, map.axes ?? {});
  }
  get actions(): Readonly<Required<ActionMap>> {
    return this.map;
  }
  /** Rebinds one button action (for a controls menu). */
  rebind(action: string, bindings: string[]) {
    this.map.buttons[action] = bindings;
  }

  isDown(code: string) {
    return this.down.has(code);
  }

  /** True while any binding of the action is held. */
  held(action: string): boolean {
    return (this.map.buttons[action] ?? []).some((b) => this.down.has(b));
  }
  /** True on the frame the action went down. */
  pressed(action: string) {
    return this.actionPressed.has(action);
  }
  released(action: string) {
    return this.actionReleased.has(action);
  }

  /** -1..1 from keys, gamepad stick, mouse or touch stick; the strongest source wins. */
  axis(name: string): number {
    const a = this.map.axes[name];
    if (!a) return 0;
    let v = 0;
    if (a.negative?.some((k) => this.down.has(k))) v -= 1;
    if (a.positive?.some((k) => this.down.has(k))) v += 1;
    if (a.pad) {
      const p = deadzone(this.padAxes[PAD_AXES[a.pad]] ?? 0) * (a.padScale ?? 1);
      if (Math.abs(p) > Math.abs(v)) v = p;
    }
    if (a.touch) {
      const t = (this.touchAxes[a.touch] ?? 0) * (a.touchScale ?? 1);
      if (Math.abs(t) > Math.abs(v)) v = t;
    }
    if (a.mouse) {
      const m = (a.mouse === 'X' ? this.mouseDelta.x : this.mouseDelta.y) * (a.mouseScale ?? 1);
      if (Math.abs(m) > Math.abs(v)) v = m;
    }
    return a.invert ? -v : v;
  }

  /** Feeds a virtual stick or button from touch UI. */
  setTouchAxis(name: string, v: number) {
    this.touchAxes[name] = v;
    if (v !== 0) this.lastDevice = 'touch';
  }
  setTouchButton(name: string, on: boolean) {
    if (on) this.press('Touch:' + name);
    else this.release('Touch:' + name);
    this.lastDevice = 'touch';
  }

  /** Call once per frame before game code reads input. Polls gamepads and works out action edges. */
  update() {
    const pads = typeof navigator !== 'undefined' && navigator.getGamepads ? navigator.getGamepads() : [];
    const pad = [...pads].find((p) => p && p.connected);
    if (pad) {
      pad.buttons.forEach((b, i) => {
        const name = 'Pad:' + PAD_BUTTONS[i];
        if (b.pressed) {
          if (!this.down.has(name)) this.lastDevice = 'gamepad';
          this.press(name);
        } else this.release(name);
      });
      for (let i = 0; i < 4; i++) this.padAxes[i] = pad.axes[i] ?? 0;
      if (pad.axes.some((x) => Math.abs(x) > 0.3)) this.lastDevice = 'gamepad';
    }
    this.actionPressed.clear();
    this.actionReleased.clear();
    for (const name of Object.keys(this.map.buttons)) {
      const now = this.held(name);
      const was = this.prevActive.get(name) ?? false;
      // a press and release inside one frame still counts as a press
      const tapped = (this.map.buttons[name] ?? []).some((b) => this.pressedNow.has(b));
      if ((now && !was) || (tapped && !was)) this.actionPressed.add(name);
      if (!now && was) this.actionReleased.add(name);
      this.prevActive.set(name, now);
    }
  }

  /** Call at the end of the frame: clears per-frame deltas. */
  endFrame() {
    this.pressedNow.clear();
    this.releasedNow.clear();
    this.mouseDelta.x = this.mouseDelta.y = 0;
    this.wheel = 0;
  }

  /** Simulates a key for tests, demos and automated play. */
  simulate(code: string, down: boolean) {
    if (down) this.press(code);
    else this.release(code);
  }

  dispose() {
    for (const f of this.off) f();
  }
}

function isTyping(e: KeyboardEvent) {
  const t = e.target as HTMLElement | null;
  return !!t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable);
}

/**
 * An on-screen stick (left half of the screen) and buttons for touch devices. Shown only on touch screens.
 */
export function addTouchControls(input: Input, parent: HTMLElement, buttons: { name: string; label: string }[] = [{ name: 'jump', label: 'Jump' }]) {
  if (typeof window === 'undefined' || !('ontouchstart' in window || navigator.maxTouchPoints > 0)) return null;
  const root = document.createElement('div');
  root.className = 'zron-touch';
  // hidden until the screen is actually touched: touch-capable laptops used with a mouse should not see it
  root.style.cssText = 'position:absolute;inset:0;pointer-events:none;z-index:20;display:none';
  window.addEventListener('touchstart', () => (root.style.display = ''), { once: true, passive: true });
  const base = document.createElement('div');
  base.style.cssText = 'position:absolute;width:120px;height:120px;border-radius:50%;border:2px solid rgba(255,255,255,.35);display:none;pointer-events:none';
  const knob = document.createElement('div');
  knob.style.cssText = 'position:absolute;left:35px;top:35px;width:50px;height:50px;border-radius:50%;background:rgba(255,255,255,.45)';
  base.appendChild(knob);
  root.appendChild(base);
  const zone = document.createElement('div');
  zone.style.cssText = 'position:absolute;left:0;bottom:0;width:50%;height:60%;pointer-events:auto;touch-action:none';
  root.appendChild(zone);
  let id = -1, cx = 0, cy = 0;
  zone.addEventListener('pointerdown', (e) => {
    id = e.pointerId; cx = e.clientX; cy = e.clientY;
    base.style.display = 'block';
    base.style.left = cx - 60 + 'px'; base.style.top = cy - 60 + 'px';
    zone.setPointerCapture(id);
  });
  zone.addEventListener('pointermove', (e) => {
    if (e.pointerId !== id) return;
    let dx = (e.clientX - cx) / 50, dy = (e.clientY - cy) / 50;
    const l = Math.hypot(dx, dy);
    if (l > 1) { dx /= l; dy /= l; }
    knob.style.left = 35 + dx * 35 + 'px'; knob.style.top = 35 + dy * 35 + 'px';
    input.setTouchAxis('LX', dx);
    input.setTouchAxis('LY', dy);
  });
  const end = (e: PointerEvent) => {
    if (e.pointerId !== id) return;
    id = -1; base.style.display = 'none';
    input.setTouchAxis('LX', 0); input.setTouchAxis('LY', 0);
  };
  zone.addEventListener('pointerup', end);
  zone.addEventListener('pointercancel', end);
  buttons.forEach((b, i) => {
    const el = document.createElement('button');
    el.textContent = b.label;
    el.style.cssText = `position:absolute;right:${24 + i * 96}px;bottom:32px;width:80px;height:80px;border-radius:50%;border:2px solid rgba(255,255,255,.4);background:rgba(10,12,20,.5);color:#fff;font:600 14px system-ui;pointer-events:auto;touch-action:none`;
    el.addEventListener('pointerdown', (e) => { e.preventDefault(); input.setTouchButton(b.name, true); });
    el.addEventListener('pointerup', () => input.setTouchButton(b.name, false));
    el.addEventListener('pointercancel', () => input.setTouchButton(b.name, false));
    root.appendChild(el);
  });
  parent.appendChild(root);
  return root;
}
