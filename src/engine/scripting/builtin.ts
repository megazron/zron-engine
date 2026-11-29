import * as THREE from 'three';
import { defineScript, type ScriptContext } from './scripts';
import type { Physics } from '../physics/physics';
import { CharacterBody } from '../physics/physics';
import type { Input } from '../input/input';
import type { Renderer } from '../render/renderer';
import type { RenderSync } from '../render/sync';
import type { AnimationSystem, AnimatorState } from '../animation/animation';
import { blendWeights1D } from '../animation/animation';
import { createRobot } from '../animation/character';
import type { AudioEngine } from '../audio/audio';
import { clamp, damp, dampAngle } from '../math';
import { Light, MeshRenderer, Script, Transform } from '../components';
import { gameState, botSteer } from '../game/state';
import { Look } from '../game/look-system';
import { registerControllers } from '../game/controllers';
import { registerActors } from '../game/actors';
import { register2DScripts } from '../twod/platformer';

/**
 * Built-in scripts that ship with the engine and show up in the editor's script list.
 * Games are free to ignore them; they are also good starting points to copy.
 */
export function registerBuiltinScripts() {
  defineScript('Spin', {
    props: { speed: { kind: 'vec3', default: [0, 90, 0], label: 'deg / s' } },
    update(ctx, dt) {
      const r = ctx.transform.rotation, s = ctx.props.speed as number[];
      r[0] += s[0] * dt; r[1] += s[1] * dt; r[2] += s[2] * dt;
    },
  });

  defineScript('Bob', {
    props: {
      height: { kind: 'number', default: 0.25 },
      speed: { kind: 'number', default: 1 },
    },
    start(ctx) { ctx.state.y0 = ctx.transform.position[1]; ctx.state.t = Math.random() * 6; },
    update(ctx, dt) {
      ctx.state.t += dt * ctx.props.speed;
      ctx.transform.position[1] = ctx.state.y0 + Math.sin(ctx.state.t * Math.PI) * ctx.props.height;
    },
  });

  /** Moves an entity back and forth between its start and start+offset (a kinematic platform or door). */
  defineScript('Mover', {
    props: {
      offset: { kind: 'vec3', default: [0, 0, 4] },
      period: { kind: 'number', default: 4, label: 'seconds per trip' },
      pause: { kind: 'number', default: 0.6 },
      active: { kind: 'boolean', default: true },
      once: { kind: 'boolean', default: false, label: 'one way (stays open)' },
    },
    start(ctx) { ctx.state.p0 = [...ctx.transform.position]; ctx.state.t = 0; ctx.state.k = 0; },
    fixedUpdate(ctx, dt) {
      const P = ctx.props, S = ctx.state;
      if (P.active) S.t += dt;
      if (P.once) {
        const k1 = Math.min(1, S.t / P.period);
        const e1 = k1 * k1 * (3 - 2 * k1);
        S.k = e1;
        for (let i = 0; i < 3; i++) ctx.transform.position[i] = S.p0[i] + P.offset[i] * e1;
        return;
      }
      const cycle = P.period * 2 + P.pause * 2;
      const t = S.t % cycle;
      let k: number;
      if (t < P.pause) k = 0;
      else if (t < P.pause + P.period) k = (t - P.pause) / P.period;
      else if (t < P.pause * 2 + P.period) k = 1;
      else k = 1 - (t - P.pause * 2 - P.period) / P.period;
      k = k * k * (3 - 2 * k);
      S.k = k;
      for (let i = 0; i < 3; i++) ctx.transform.position[i] = S.p0[i] + P.offset[i] * k;
    },
  });

  /** Collected when the player touches it: plays a sound, emits `pickup`, and removes itself. */
  defineScript('Pickup', {
    props: { value: { kind: 'int', default: 1 }, sound: { kind: 'string', default: 'pickup' } },
    update(ctx, dt) {
      ctx.transform.rotation[1] += 120 * dt;
      const player = ctx.world.withTag('player')[0];
      if (!player) return;
      const pt = ctx.world.get(player, Transform);
      if (!pt) return;
      const p = ctx.transform.position;
      const d = Math.hypot(pt.position[0] - p[0], pt.position[1] + 0.9 - p[1], pt.position[2] - p[2]);
      if (d < 0.9) {
        const audio = ctx.world.services.get('audio') as AudioEngine | undefined;
        audio?.synth(ctx.props.sound, { at: new THREE.Vector3(...p) });
        ctx.world.emit('pickup', { entity: ctx.entity, value: ctx.props.value });
        // hide it rather than destroy it: removing a light changes the scene's light count, and three.js then
        // recompiles every lit material (a visible hitch). Lights stay, at zero intensity.
        for (const d of ctx.world.descendants(ctx.entity)) {
          const l = ctx.world.get(d, Light);
          if (l) l.intensity = 0;
        }
        ctx.transform.scale = [0, 0, 0];
        ctx.world.remove(ctx.entity, Script);
      }
    },
  });

  defineScript('ThirdPerson', thirdPerson);
  // the game kit: controllers and the scripts text-to-game specs are built from
  registerControllers();
  registerActors();
  register2DScripts();
}

interface TPState {
  body: CharacterBody;
  cam: THREE.PerspectiveCamera;
  yaw: number;
  pitch: number;
  dist: number;
  facing: number;
  speed: number;
  ground: number;
  anim?: AnimatorState;
  robot?: ReturnType<typeof createRobot>;
  jumpBuffer: number;
  wasGrounded: boolean;
  stepPhase: number;
  platform: number;
  platformPos: THREE.Vector3;
  camPos: THREE.Vector3;
  spawn: THREE.Vector3;
  airPeak: number;
}

const tmp = new THREE.Vector3();

/**
 * A third-person character: Rapier character controller, the built-in skinned robot with an
 * idle/walk/run blend tree plus jump and fall, an orbit camera that avoids walls, coyote time,
 * jump buffering, variable jump height, moving-platform riding and footstep sounds.
 */
const thirdPerson = {
  props: {
    walkSpeed: { kind: 'number', default: 2.4 } as const,
    runSpeed: { kind: 'number', default: 5.6 } as const,
    jump: { kind: 'number', default: 7.2, label: 'jump speed' } as const,
    gravity: { kind: 'number', default: 22 } as const,
    camDistance: { kind: 'number', default: 5 } as const,
    glow: { kind: 'color', default: '#3dfa9a' } as const,
    pointerLock: { kind: 'boolean', default: true } as const,
  },
  start(ctx: ScriptContext) {
    const physics = ctx.get<Physics>('physics');
    const r = ctx.get<Renderer>('renderer');
    const p = new THREE.Vector3(...ctx.transform.position);
    const body = new CharacterBody(physics, ctx.entity, p.clone().add(new THREE.Vector3(0, 0.95, 0)));
    const cam = new THREE.PerspectiveCamera(55, 1, 0.1, 400);
    r.setCamera(cam);
    ctx.world.tag(ctx.entity, 'player');
    const st: TPState = {
      body, cam, yaw: (ctx.transform.rotation[1] * Math.PI) / 180 + Math.PI, pitch: 0.32, dist: ctx.props.camDistance,
      facing: (ctx.transform.rotation[1] * Math.PI) / 180, speed: 0, ground: 1, jumpBuffer: 0, wasGrounded: true, stepPhase: 0,
      platform: 0, platformPos: new THREE.Vector3(), camPos: new THREE.Vector3(), spawn: p.clone(), airPeak: p.y,
    };
    ctx.state.tp = st;
    const gs0 = gameState(ctx.world);
    gs0.player = { entity: ctx.entity, body, spawn: st.spawn, yaw: () => st.yaw };
    gs0.layout = 'open';
    // the robot replaces any MeshRenderer shape on the player entity (a Look other than 'robot' is used instead of it)
    ctx.world.remove(ctx.entity, MeshRenderer);
    const look = ctx.world.get(ctx.entity, Look);
    if (look && look.kind === 'robot') ctx.world.remove(ctx.entity, Look);
    ctx.state.ownLook = !!(look && look.kind !== 'robot');
    if (ctx.props.pointerLock) {
      const canvas = r.canvas;
      ctx.state.lock = () => { if (document.pointerLockElement !== canvas) canvas.requestPointerLock?.()?.catch?.(() => {}); };
      canvas.addEventListener('click', ctx.state.lock);
    }
  },
  fixedUpdate(ctx: ScriptContext, dt: number) {
    const st: TPState = ctx.state.tp;
    if (!st) return;
    const input = ctx.get<Input>('input');
    const physics = ctx.get<Physics>('physics');
    const P = ctx.props;
    // ride moving platforms: follow the platform's movement since the last step
    const feet = st.body.position.sub(new THREE.Vector3(0, 0.9, 0));
    const hit = physics.raycast(feet.clone().add(new THREE.Vector3(0, 0.2, 0)), new THREE.Vector3(0, -1, 0), 0.45, ctx.entity);
    const plat = hit && ctx.world.hasTag(hit.entity, 'platform') ? hit.entity : 0;
    let carry = new THREE.Vector3();
    if (plat) {
      const pp = new THREE.Vector3(...ctx.world.get(plat, Transform)!.position);
      if (plat === st.platform) carry = pp.clone().sub(st.platformPos);
      st.platformPos.copy(pp);
    }
    st.platform = plat;
    // movement relative to the camera (or from the bot / nothing while a title card is up)
    const g = gameState(ctx.world);
    let mx = g.playing ? input.axis('moveX') : 0, my = g.playing ? input.axis('moveY') : 0;
    let run = g.playing && input.held('sprint'), jumpPress = g.playing && input.pressed('jump'), jumpHeld = g.playing && input.held('jump');
    let dir: THREE.Vector3;
    if (g.playing && g.autopilot) {
      const b = botSteer(ctx.world, g, st.body.position, dt, ctx.entity);
      dir = b.dir; mx = 0; my = b.speed; run = b.run; jumpPress = b.jump; jumpHeld = b.jump || st.body.velocity.y > 0;
    } else {
      const fwd = new THREE.Vector3(-Math.sin(st.yaw), 0, -Math.cos(st.yaw));
      const right = new THREE.Vector3(-fwd.z, 0, fwd.x);
      dir = fwd.multiplyScalar(my).add(right.multiplyScalar(mx));
      if (dir.lengthSq() > 1e-4) dir.normalize();
    }
    const len = Math.min(1, Math.hypot(mx, my));
    const target = len * g.speedMul * (run ? P.runSpeed : P.walkSpeed * (len > 0.85 ? 1.35 : 1));
    st.speed = damp(st.speed, target, st.body.grounded ? 10 : 3, dt);
    if (len > 0.05) st.facing = dampAngle(st.facing, Math.atan2(dir.x, dir.z), 12, dt);
    const v = st.body.velocity;
    // the bot walks straight where it steers (turning first, like a person, makes it circle small targets)
    const hv = (g.playing && g.autopilot && dir.lengthSq() > 1e-4 ? dir.clone().setY(0).normalize() : new THREE.Vector3(Math.sin(st.facing), 0, Math.cos(st.facing))).multiplyScalar(st.speed);
    v.x = hv.x; v.z = hv.z;
    // jumping: buffered presses and coyote time make it forgiving
    if (jumpPress) st.jumpBuffer = 0.14;
    st.jumpBuffer -= dt;
    if (P.jump > 0 && st.jumpBuffer > 0 && st.body.airTime < 0.12 && v.y <= 0.5) {
      v.y = P.jump * g.jumpMul;
      st.jumpBuffer = 0;
      st.body.airTime = 1;
      (ctx.world.services.get('audio') as AudioEngine | undefined)?.synth('jump', { volume: 0.25 });
      ctx.world.emit('player:jump');
    }
    if (!jumpHeld && v.y > 2) v.y = damp(v.y, 2, 12, dt);
    st.body.move(dt, -P.gravity, carry);
    const pos = st.body.position;
    if (!st.body.grounded) st.airPeak = Math.max(st.airPeak, pos.y);
    if (st.body.grounded && !st.wasGrounded) {
      const drop = st.airPeak - pos.y;
      if (drop > 0.6) (ctx.world.services.get('audio') as AudioEngine | undefined)?.synth('land', { volume: Math.min(0.6, drop * 0.15) });
      ctx.world.emit('player:land', drop);
    }
    if (st.body.grounded) st.airPeak = pos.y;
    st.wasGrounded = st.body.grounded;
    // fell out of the level
    if (pos.y < -30) {
      st.body.teleport(st.spawn.clone().add(new THREE.Vector3(0, 1, 0)));
      ctx.world.emit('player:respawn');
    }
  },
  update(ctx: ScriptContext, dt: number) {
    const st: TPState = ctx.state.tp;
    if (!st) return;
    const input = ctx.get<Input>('input');
    const physics = ctx.get<Physics>('physics');
    const sync = ctx.get<RenderSync>('sync');
    // attach the robot once the entity has a scene node
    if (!st.robot && !ctx.state.ownLook) {
      const obj = sync.object(ctx.entity);
      if (obj) {
        st.robot = createRobot({ glow: ctx.props.glow });
        obj.add(st.robot.root);
        st.anim = ctx.get<AnimationSystem>('animation').attach(ctx.entity, st.robot.root, st.robot.clips);
        for (const a of st.anim.actions.values()) { a.play(); a.setEffectiveWeight(0); }
      }
    }
    // place the entity at the body's feet
    const p = st.body.position;
    ctx.transform.position[0] = p.x;
    ctx.transform.position[1] = p.y - 0.9;
    ctx.transform.position[2] = p.z;
    ctx.transform.rotation[1] = (st.facing * 180) / Math.PI;
    // animation weights: idle/walk/run blend on the ground, fall in the air
    if (st.anim) {
      st.ground = damp(st.ground, st.body.grounded || st.body.airTime < 0.15 ? 1 : 0, 12, dt);
      const pts = [{ clip: 'idle', at: 0 }, { clip: 'walk', at: 2.4 }, { clip: 'run', at: 5.6 }];
      const w = blendWeights1D(pts, st.speed);
      pts.forEach((pt, i) => st.anim!.actions.get(pt.clip)!.setEffectiveWeight(w[i] * st.ground));
      const up = st.body.velocity.y > 0.5;
      st.anim.actions.get('jump')!.setEffectiveWeight((1 - st.ground) * (up ? 1 : 0));
      st.anim.actions.get('fall')!.setEffectiveWeight((1 - st.ground) * (up ? 0 : 1));
      // walk/run playback follows ground speed so feet do not slide
      const walk = st.anim.actions.get('walk')!, run = st.anim.actions.get('run')!;
      walk.setEffectiveTimeScale(clamp(st.speed / 2.4, 0.5, 1.6));
      run.setEffectiveTimeScale(clamp(st.speed / 5.6, 0.6, 1.3));
      run.time = (walk.time / walk.getClip().duration) * run.getClip().duration;
      // footsteps on the gait cycle
      if (st.body.grounded && st.speed > 0.8) {
        const ph = (walk.time / walk.getClip().duration) * 2;
        if (Math.floor(ph) !== Math.floor(st.stepPhase)) (ctx.world.services.get('audio') as AudioEngine | undefined)?.synth('step', { volume: 0.12 + st.speed * 0.02 });
        st.stepPhase = ph;
      }
    }
    // orbit camera (the bot turns it to look where it walks)
    const gs = gameState(ctx.world);
    if (gs.autopilot && gs.playing && st.speed > 0.5) st.yaw = dampAngle(st.yaw, st.facing + Math.PI, 2.5, dt);
    if (gs.playing) st.yaw -= input.axis('lookX') * (input.lastDevice === 'gamepad' ? 2.6 * dt : 0.02);
    st.pitch = clamp(st.pitch + input.axis('lookY') * (input.lastDevice === 'gamepad' ? 1.8 * dt : 0.015), -0.35, 1.1);
    st.dist = clamp(st.dist + input.wheel * 0.6, 2.2, 10);
    const head = new THREE.Vector3(p.x, p.y + 0.55, p.z);
    const back = new THREE.Vector3(Math.sin(st.yaw) * Math.cos(st.pitch), Math.sin(st.pitch), Math.cos(st.yaw) * Math.cos(st.pitch));
    let d = st.dist;
    const hit = physics.raycast(head, back, d + 0.3, ctx.entity);
    if (hit) d = Math.max(0.8, hit.distance - 0.3);
    const want = head.clone().add(back.multiplyScalar(d));
    if (st.camPos.lengthSq() === 0) st.camPos.copy(want);
    // pull in fast (walls), ease out slowly
    st.camPos.lerp(want, 1 - Math.exp(-(want.distanceTo(head) < st.camPos.distanceTo(head) ? 30 : 8) * dt));
    st.cam.position.copy(st.camPos);
    st.cam.lookAt(tmp.copy(head));
    const r = ctx.get<Renderer>('renderer');
    if (r.camera !== st.cam) r.setCamera(st.cam);
  },
  destroy(ctx: ScriptContext) {
    const st: TPState | undefined = ctx.state.tp;
    if (!st) return;
    st.body.dispose();
    st.robot?.root.removeFromParent();
    if (ctx.state.lock) ctx.get<Renderer>('renderer').canvas.removeEventListener('click', ctx.state.lock);
    if (document.pointerLockElement) document.exitPointerLock();
    const g = gameState(ctx.world);
    if (g.player?.entity === ctx.entity) g.player = null;
  },
};
