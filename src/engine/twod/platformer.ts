/**
 * Built-in 2D movers for sprite characters on the XY plane:
 * - `Platformer2D`: run and jump with the things that make it feel right (acceleration, coyote time, jump
 *   buffering, variable jump height, faster falling), and it picks the sprite clip (idle/run/jump/fall)
 *   and faces the way it moves.
 * - `TopDown2D`: eight-way movement with acceleration for arena and racing-style 2D games (no gravity).
 * Both use the kinematic character controller, so they collide with tilemaps and 2D bodies, push dynamic
 * bodies, and stand on moving ones.
 */
import * as THREE from 'three';
import { defineScript, type ScriptContext } from '../scripting/scripts';
import { CharacterBody, type Physics } from '../physics/physics';
import type { Input } from '../input/input';
import { Sprite, SpriteAnimator } from './twod';

const approach = (v: number, target: number, step: number) => (v < target ? Math.min(target, v + step) : Math.max(target, v - step));

interface P2 { body: CharacterBody; coyote: number; buffer: number; jumping: boolean; face: number; landed: number; prevGround: boolean }

function bodyFor(ctx: ScriptContext, radius: number, half: number) {
  const ph = ctx.get<Physics>('physics');
  const p = ctx.transform.position;
  return new CharacterBody(ph, ctx.entity, new THREE.Vector3(p[0], p[1] + half + radius, 0), radius, half);
}

/** The pressed state other scripts (or a bot) can set instead of the keyboard: {x, jump, held}. */
export interface Drive2D { x: number; y: number; jump: boolean; held: boolean }

export function register2DScripts() {
  defineScript('Platformer2D', {
    props: {
      speed: { kind: 'number', default: 7.5, min: 0, step: 0.5, label: 'run speed (m/s)' },
      accel: { kind: 'number', default: 70, min: 1, step: 5, label: 'acceleration' },
      airAccel: { kind: 'number', default: 40, min: 1, step: 5, label: 'air control' },
      jump: { kind: 'number', default: 13.5, min: 0, step: 0.5, label: 'jump speed' },
      gravity: { kind: 'number', default: 40, min: 0, step: 1 },
      fallFaster: { kind: 'number', default: 1.55, min: 1, max: 4, step: 0.05, label: 'fall multiplier' },
      coyote: { kind: 'number', default: 0.1, min: 0, max: 0.5, step: 0.01, label: 'coyote time (s)' },
      buffer: { kind: 'number', default: 0.12, min: 0, max: 0.5, step: 0.01, label: 'jump buffer (s)' },
      radius: { kind: 'number', default: 0.32, min: 0.05, step: 0.01 },
      halfHeight: { kind: 'number', default: 0.2, min: 0, step: 0.01 },
      footOffset: { kind: 'number', default: 0.52, step: 0.01, label: 'sprite drop (m)' },
    },
    start(ctx) {
      const P = ctx.props;
      ctx.state.p = { body: bodyFor(ctx, P.radius, P.halfHeight), coyote: 0, buffer: 0, jumping: false, face: 1, landed: 0, prevGround: false } as P2;
      ctx.state.spawn = new THREE.Vector3(ctx.transform.position[0], ctx.transform.position[1], 0);
    },
    fixedUpdate(ctx, dt) {
      const st: P2 = ctx.state.p;
      if (!st) return;
      const P = ctx.props, b = st.body;
      const input = ctx.get<Input>('input');
      const drive: Drive2D | undefined = ctx.state.drive;
      const x = drive ? drive.x : input.axis('moveX');
      // Space, pad A, touch Jump, or up (W / arrow up / stick up)
      const up = !drive && input.axis('moveY') > 0.5;
      const pressed = drive ? drive.jump : input.pressed('jump') || (up && !ctx.state.up);
      const held = drive ? drive.held : input.held('jump') || up;
      ctx.state.up = up;
      if (drive) drive.jump = false;
      const ground = b.grounded;
      st.coyote = ground ? P.coyote : st.coyote - dt;
      st.buffer = pressed ? P.buffer : st.buffer - dt;
      b.velocity.x = approach(b.velocity.x, x * P.speed, (ground ? P.accel : P.airAccel) * dt);
      if (st.buffer > 0 && st.coyote > 0) {
        b.velocity.y = P.jump;
        st.buffer = 0; st.coyote = 0; st.jumping = true;
        ctx.world.emit('2d:jump', { entity: ctx.entity });
      }
      // let go early: a shorter hop
      if (st.jumping && !held && b.velocity.y > 0) { b.velocity.y *= 0.5; st.jumping = false; }
      if (b.velocity.y <= 0) st.jumping = false;
      const g = b.velocity.y < 0 ? P.gravity * P.fallFaster : P.gravity;
      b.velocity.z = 0;
      b.move(dt, -g);
      b.velocity.y = Math.max(b.velocity.y, -30);
      if (b.grounded && !st.prevGround) { st.landed = 0.12; ctx.world.emit('2d:land', { entity: ctx.entity }); }
      st.prevGround = b.grounded;
      st.landed -= dt;
      if (Math.abs(x) > 0.1) st.face = Math.sign(x);
      // fell off the world
      if (b.position.y < -30) { b.teleport((ctx.state.spawn as THREE.Vector3).clone().add(new THREE.Vector3(0, 1, 0))); ctx.world.emit('player:respawn'); }
    },
    update(ctx) {
      const st: P2 = ctx.state.p;
      if (!st) return;
      const p = st.body.position;
      const t = ctx.transform.position;
      t[0] = p.x; t[1] = p.y - ctx.props.footOffset + 0.5; t[2] = 0;
      const S = ctx.world.get(ctx.entity, Sprite), A = ctx.world.get(ctx.entity, SpriteAnimator);
      if (S) S.flipX = st.face < 0;
      if (A) {
        const v = st.body.velocity;
        A.clip = !st.body.grounded && st.body.airTime > 0.06 ? (v.y > 0 ? 'jump' : 'fall') : Math.abs(v.x) > 0.6 ? 'run' : 'idle';
        A.speed = A.clip === 'run' ? Math.max(0.5, Math.abs(v.x) / ctx.props.speed) : 1;
      }
    },
    destroy(ctx) { (ctx.state.p as P2 | undefined)?.body.dispose(); },
  });

  defineScript('TopDown2D', {
    props: {
      speed: { kind: 'number', default: 6, min: 0, step: 0.5 },
      accel: { kind: 'number', default: 40, min: 1, step: 5 },
      radius: { kind: 'number', default: 0.38, min: 0.05, step: 0.01 },
      turnToMove: { kind: 'boolean', default: true, label: 'sprite turns to face movement' },
    },
    start(ctx) {
      ctx.state.p = { body: bodyFor(ctx, ctx.props.radius, 0.001), face: 0 };
      (ctx.state.p.body as CharacterBody).controller.disableSnapToGround();
      (ctx.state.p.body as CharacterBody).controller.disableAutostep();
    },
    fixedUpdate(ctx, dt) {
      const st = ctx.state.p as { body: CharacterBody; face: number } | undefined;
      if (!st) return;
      const input = ctx.get<Input>('input');
      const drive: Drive2D | undefined = ctx.state.drive;
      let x = drive ? drive.x : input.axis('moveX'), y = drive ? drive.y : input.axis('moveY');
      const l = Math.hypot(x, y);
      if (l > 1) { x /= l; y /= l; }
      const v = st.body.velocity, a = ctx.props.accel * dt;
      v.x = approach(v.x, x * ctx.props.speed, a);
      v.y = approach(v.y, y * ctx.props.speed, a);
      v.z = 0;
      st.body.move(dt, 0);
      if (l > 0.1) st.face = Math.atan2(-x, y);
    },
    update(ctx) {
      const st = ctx.state.p as { body: CharacterBody; face: number } | undefined;
      if (!st) return;
      const p = st.body.position;
      const t = ctx.transform.position;
      t[0] = p.x; t[1] = p.y - ctx.props.radius; t[2] = 0;
      if (ctx.props.turnToMove) ctx.transform.rotation[2] = (st.face * 180) / Math.PI;
    },
    destroy(ctx) { (ctx.state.p as { body: CharacterBody } | undefined)?.body.dispose(); },
  });
}
