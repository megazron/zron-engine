/**
 * Player controllers for built games: first-person, top-down, side-scroller and vehicle. (Third-person is
 * the engine's built-in `ThirdPerson`.) They share one walking core: Rapier character controller, coyote
 * time, jump buffering and the game state's speed and jump multipliers; each adds its own camera.
 */
import * as THREE from 'three';
import { defineScript, type ScriptContext } from '../scripting/scripts';
import { CharacterBody, type Physics } from '../physics/physics';
import type { Input } from '../input/input';
import type { Renderer } from '../render/renderer';
import type { RenderSync } from '../render/sync';
import type { AudioEngine } from '../audio/audio';
import { clamp, damp, dampAngle } from '../math';
import { MeshRenderer } from '../components';
import { botSteer, gameState } from './state';

interface Walk {
  body: CharacterBody;
  cam: THREE.PerspectiveCamera;
  yaw: number;
  pitch: number;
  facing: number;
  speed: number;
  vx: number;
  jumpBuffer: number;
  spawn: THREE.Vector3;
  camPos: THREE.Vector3;
}

const walkProps = {
  walkSpeed: { kind: 'number', default: 4.2 } as const,
  runSpeed: { kind: 'number', default: 6.6 } as const,
  jump: { kind: 'number', default: 7.6, label: 'jump speed (0 = none)' } as const,
  gravity: { kind: 'number', default: 22 } as const,
};

function begin(ctx: ScriptContext, fov = 60, radius = 0.35, half = 0.55): Walk {
  const physics = ctx.get<Physics>('physics');
  const r = ctx.get<Renderer>('renderer');
  const p = new THREE.Vector3(...ctx.transform.position);
  const body = new CharacterBody(physics, ctx.entity, p.clone().add(new THREE.Vector3(0, radius + half, 0)), radius, half);
  const cam = new THREE.PerspectiveCamera(fov, 1, 0.1, 500);
  r.setCamera(cam);
  ctx.world.tag(ctx.entity, 'player');
  ctx.world.remove(ctx.entity, MeshRenderer);
  const yaw = (ctx.transform.rotation[1] * Math.PI) / 180;
  const st: Walk = { body, cam, yaw: yaw + Math.PI, pitch: 0, facing: yaw, speed: 0, vx: 0, jumpBuffer: 0, spawn: p.clone(), camPos: new THREE.Vector3() };
  const g = gameState(ctx.world);
  g.player = { entity: ctx.entity, body, spawn: st.spawn, yaw: () => st.yaw };
  g.layout = 'open'; // SideScroller sets 'side' after this
  ctx.state.w = st;
  return st;
}

/** Moves the body: `dir` is world-space (length 0..1). Returns true on the step a jump started. */
function step(ctx: ScriptContext, st: Walk, dir: THREE.Vector3, run: boolean, jumpPress: boolean, jumpHeld: boolean, dt: number, turn = true, line = false): boolean {
  const g = gameState(ctx.world);
  const P = ctx.props;
  const len = Math.min(1, dir.length());
  const target = len * (run ? P.runSpeed : P.walkSpeed) * g.speedMul;
  st.speed = damp(st.speed, target, st.body.grounded ? 12 : 4, dt);
  if (len > 0.05 && turn) st.facing = dampAngle(st.facing, Math.atan2(dir.x, dir.z), 14, dt);
  const v = st.body.velocity;
  const mv = len > 0.05 ? dir.clone().normalize() : new THREE.Vector3(Math.sin(st.facing), 0, Math.cos(st.facing));
  v.x = mv.x * st.speed;
  v.z = mv.z * st.speed;
  let jumped = false;
  if (jumpPress) st.jumpBuffer = 0.14;
  st.jumpBuffer -= dt;
  if (P.jump > 0 && st.jumpBuffer > 0 && st.body.airTime < 0.12 && v.y <= 0.5) {
    v.y = P.jump * g.jumpMul;
    st.jumpBuffer = 0;
    st.body.airTime = 1;
    jumped = true;
    (ctx.world.services.get('audio') as AudioEngine | undefined)?.synth('jump', { volume: 0.22 });
  }
  if (!jumpHeld && v.y > 2) v.y = damp(v.y, 2, 12, dt);
  // side-scrolling: pull back onto the z = 0 play line
  if (line) v.z = -st.body.position.z * 8;
  st.body.move(dt, -P.gravity);
  return jumped;
}

/** Input as a world-space direction for a camera with the given yaw (camera looks along -Z at yaw 0+PI). */
function camRelative(input: Input, yaw: number) {
  const mx = input.axis('moveX'), my = input.axis('moveY');
  const fwd = new THREE.Vector3(-Math.sin(yaw), 0, -Math.cos(yaw));
  const right = new THREE.Vector3(-fwd.z, 0, fwd.x);
  const d = fwd.multiplyScalar(my).add(right.multiplyScalar(mx));
  if (d.lengthSq() > 1) d.normalize();
  return d;
}

/** Where the bot (or the player) wants to go this step. */
function intent(ctx: ScriptContext, st: Walk, dirFromInput: () => THREE.Vector3, dt: number) {
  const g = gameState(ctx.world);
  const input = ctx.get<Input>('input');
  if (!g.playing) return { dir: new THREE.Vector3(), run: false, jump: false, held: false };
  if (g.autopilot) {
    const b = botSteer(ctx.world, g, st.body.position, dt, ctx.entity);
    return { dir: b.dir.multiplyScalar(b.speed), run: b.run, jump: b.jump, held: b.jump || st.body.velocity.y > 0 };
  }
  return { dir: dirFromInput(), run: input.held('sprint'), jump: input.pressed('jump'), held: input.held('jump') };
}

function place(ctx: ScriptContext, st: Walk, footOffset: number) {
  const p = st.body.position;
  ctx.transform.position[0] = p.x;
  ctx.transform.position[1] = p.y - footOffset;
  ctx.transform.position[2] = p.z;
  ctx.transform.rotation[1] = (st.facing * 180) / Math.PI;
}

function pointerLock(ctx: ScriptContext) {
  const canvas = ctx.get<Renderer>('renderer').canvas;
  ctx.state.lock = () => { if (document.pointerLockElement !== canvas) (canvas.requestPointerLock?.() as any)?.catch?.(() => {}); };
  canvas.addEventListener('click', ctx.state.lock);
}
function end(ctx: ScriptContext) {
  const st: Walk | undefined = ctx.state.w;
  st?.body.dispose();
  if (ctx.state.lock) ctx.get<Renderer>('renderer').canvas.removeEventListener('click', ctx.state.lock);
  if (typeof document !== 'undefined' && document.pointerLockElement) document.exitPointerLock();
  const g = gameState(ctx.world);
  if (g.player?.entity === ctx.entity) g.player = null;
}
function useCam(ctx: ScriptContext, st: Walk) {
  const r = ctx.get<Renderer>('renderer');
  if (r.camera !== st.cam) r.setCamera(st.cam);
}
function fellOut(ctx: ScriptContext, st: Walk) {
  if (st.body.position.y < -25) {
    st.body.teleport(st.spawn.clone().add(new THREE.Vector3(0, 1.2, 0)));
    ctx.world.emit('player:respawn');
  }
}

export function registerControllers() {
  /** Eyes-level camera, mouse look (pointer lock), WASD relative to where you look. */
  defineScript('FirstPerson', {
    props: { ...walkProps, eyeHeight: { kind: 'number', default: 1.6 } as const, sensitivity: { kind: 'number', default: 1 } as const },
    start(ctx) { begin(ctx, 70); pointerLock(ctx); },
    fixedUpdate(ctx, dt) {
      const st: Walk = ctx.state.w;
      if (!st) return;
      const it = intent(ctx, st, () => camRelative(ctx.get<Input>('input'), st.yaw), dt);
      if (gameState(ctx.world).autopilot && it.dir.lengthSq() > 0) st.yaw = dampAngle(st.yaw, Math.atan2(-it.dir.x, -it.dir.z), 6, dt);
      step(ctx, st, it.dir, it.run, it.jump, it.held, dt, false);
      st.facing = st.yaw + Math.PI;
      fellOut(ctx, st);
    },
    update(ctx, dt) {
      const st: Walk = ctx.state.w;
      if (!st) return;
      const input = ctx.get<Input>('input');
      const k = ctx.props.sensitivity;
      if (gameState(ctx.world).playing) {
        st.yaw -= input.axis('lookX') * (input.lastDevice === 'gamepad' ? 2.6 * dt : 0.022 * k);
        st.pitch = clamp(st.pitch - input.axis('lookY') * (input.lastDevice === 'gamepad' ? 1.8 * dt : 0.018 * k), -1.35, 1.35);
      }
      place(ctx, st, 0.9);
      const p = st.body.position;
      st.cam.position.set(p.x, p.y - 0.9 + ctx.props.eyeHeight, p.z);
      st.cam.rotation.set(st.pitch, st.yaw, 0, 'YXZ');
      // the player's own body would fill the view
      const node = ctx.get<RenderSync>('sync').object(ctx.entity);
      node?.children.forEach((c) => { if (c.userData.zronLook) c.visible = false; });
      useCam(ctx, st);
    },
    destroy: end,
  });

  /** Camera high above, tilted; WASD moves in screen directions; the character faces where it walks. */
  defineScript('TopDown', {
    props: { ...walkProps, height: { kind: 'number', default: 15 } as const, tilt: { kind: 'number', default: 58, label: 'tilt (deg)' } as const },
    start(ctx) { const st = begin(ctx, 50); st.yaw = 0; },
    fixedUpdate(ctx, dt) {
      const st: Walk = ctx.state.w;
      if (!st) return;
      const it = intent(ctx, st, () => camRelative(ctx.get<Input>('input'), 0), dt);
      step(ctx, st, it.dir, it.run, it.jump, it.held, dt);
      fellOut(ctx, st);
    },
    update(ctx, dt) {
      const st: Walk = ctx.state.w;
      if (!st) return;
      place(ctx, st, 0.9);
      const p = st.body.position;
      const t = (ctx.props.tilt * Math.PI) / 180;
      const want = new THREE.Vector3(p.x, p.y + ctx.props.height * Math.sin(t), p.z + ctx.props.height * Math.cos(t));
      if (st.camPos.lengthSq() === 0) st.camPos.copy(want);
      st.camPos.lerp(want, 1 - Math.exp(-6 * dt));
      st.cam.position.copy(st.camPos);
      st.cam.lookAt(st.camPos.x, p.y, st.camPos.z - ctx.props.height * Math.cos(t));
      useCam(ctx, st);
    },
    destroy: end,
  });

  /** Plays along the X axis (A/D, Space); a side camera follows with a little look-ahead. */
  defineScript('SideScroller', {
    props: { ...walkProps, jump: { kind: 'number', default: 9.2, label: 'jump speed' } as const, camDistance: { kind: 'number', default: 13 } as const },
    start(ctx) { const st = begin(ctx, 45); st.facing = Math.PI / 2; gameState(ctx.world).layout = 'side'; },
    fixedUpdate(ctx, dt) {
      const st: Walk = ctx.state.w;
      if (!st) return;
      const it = intent(ctx, st, () => new THREE.Vector3(ctx.get<Input>('input').axis('moveX'), 0, 0), dt);
      it.dir.z = 0;
      step(ctx, st, it.dir, it.run, it.jump, it.held, dt, true, true);
      fellOut(ctx, st);
    },
    update(ctx, dt) {
      const st: Walk = ctx.state.w;
      if (!st) return;
      place(ctx, st, 0.9);
      const p = st.body.position;
      st.vx = damp(st.vx, st.body.velocity.x, 3, dt);
      const want = new THREE.Vector3(p.x + st.vx * 0.35, p.y + 2.2, ctx.props.camDistance);
      if (st.camPos.lengthSq() === 0) st.camPos.copy(want);
      st.camPos.x = damp(st.camPos.x, want.x, 6, dt);
      st.camPos.y = damp(st.camPos.y, want.y, 3, dt);
      st.camPos.z = want.z;
      st.cam.position.copy(st.camPos);
      st.cam.lookAt(st.camPos.x, st.camPos.y - 1.2, 0);
      useCam(ctx, st);
    },
    destroy: end,
  });

  /** Arcade driving: W/S throttle and brake, A/D steer, Shift boost; a chase camera sits behind. */
  defineScript('Vehicle', {
    props: {
      maxSpeed: { kind: 'number', default: 18 } as const,
      accel: { kind: 'number', default: 12 } as const,
      turnRate: { kind: 'number', default: 2.2, label: 'turn (rad/s)' } as const,
      gravity: { kind: 'number', default: 22 } as const,
      camDistance: { kind: 'number', default: 7 } as const,
    },
    start(ctx) { const st = begin(ctx, 62, 0.75, 0.15); st.speed = 0; },
    fixedUpdate(ctx, dt) {
      const st: Walk = ctx.state.w;
      if (!st) return;
      const g = gameState(ctx.world);
      const input = ctx.get<Input>('input');
      const P = ctx.props;
      let throttle = 0, steer = 0, boost = false;
      if (g.playing && g.autopilot) {
        const b = botSteer(ctx.world, g, st.body.position, dt, ctx.entity);
        const want = Math.atan2(b.dir.x, b.dir.z);
        const diff = Math.atan2(Math.sin(want - st.facing), Math.cos(want - st.facing));
        steer = clamp(diff * 2, -1, 1);
        throttle = Math.abs(diff) > 1.6 ? 0.4 : 1;
      } else if (g.playing) {
        throttle = input.axis('moveY');
        steer = -input.axis('moveX');
        boost = input.held('sprint');
      }
      const max = P.maxSpeed * g.speedMul * (boost ? 1.25 : 1);
      if (throttle > 0) st.speed = Math.min(max, st.speed + P.accel * throttle * dt);
      else if (throttle < 0) st.speed = Math.max(-max * 0.4, st.speed + P.accel * 1.6 * throttle * dt);
      else st.speed = damp(st.speed, 0, 1.2, dt);
      if (st.speed > max) st.speed = damp(st.speed, max, 3, dt);
      const grip = clamp(Math.abs(st.speed) / 4, 0, 1);
      st.facing += steer * P.turnRate * grip * Math.sign(st.speed || 1) * dt;
      // bumping into something bleeds speed (measured over the last step)
      const now = st.body.position;
      if (ctx.state.lastP) {
        const moved = now.clone().sub(ctx.state.lastP).setY(0).length() / dt;
        if (moved < Math.abs(st.speed) * 0.5 && Math.abs(st.speed) > 3) st.speed *= 0.92;
      }
      ctx.state.lastP = now;
      const v = st.body.velocity;
      v.x = Math.sin(st.facing) * st.speed;
      v.z = Math.cos(st.facing) * st.speed;
      st.body.move(dt, -P.gravity);
      fellOut(ctx, st);
    },
    update(ctx, dt) {
      const st: Walk = ctx.state.w;
      if (!st) return;
      place(ctx, st, 0.9);
      const p = st.body.position;
      st.yaw = dampAngle(st.yaw, st.facing + Math.PI, 4, dt);
      const d = ctx.props.camDistance + Math.abs(st.speed) * 0.08;
      const want = new THREE.Vector3(p.x - Math.sin(st.yaw + Math.PI) * d, p.y + 2.6, p.z - Math.cos(st.yaw + Math.PI) * d);
      if (st.camPos.lengthSq() === 0) st.camPos.copy(want);
      st.camPos.lerp(want, 1 - Math.exp(-8 * dt));
      st.cam.position.copy(st.camPos);
      st.cam.lookAt(p.x, p.y + 0.6, p.z);
      st.cam.fov = damp(st.cam.fov, 62 + Math.abs(st.speed) * 0.6, 3, dt);
      st.cam.updateProjectionMatrix();
      useCam(ctx, st);
    },
    destroy: end,
  });
}

