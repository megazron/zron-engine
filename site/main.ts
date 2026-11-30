// The product site: feature grid and the live hero scene (it runs on the engine itself).
import * as THREE from 'three';
import * as Z from '../src/engine/index';
import { Transform, MeshRenderer, RigidBody, Collider, Light } from '../src/engine/index';

const FEATURES: [string, string, string, string][] = [
  ['ecs', 'Entities and components', 'Schema-driven components, cached live queries, systems in phases, a hierarchy, scenes as JSON and prefabs with overrides.', ''],
  ['render', 'Physically based rendering', 'PBR materials, image-based lighting from a procedural sky or an .hdr, soft shadows, AgX or ACES tonemapping, MSAA.', 'b'],
  ['post', 'Post-processing', 'Ambient occlusion (GTAO), bloom and a colour grade with contrast, saturation, white balance and vignette.', 'b'],
  ['phys', 'Physics', 'Rapier compiled to WASM: rigid bodies, colliders, triggers, raycasts and a character controller that climbs steps and rides platforms.', ''],
  ['anim', 'Animation', 'glTF skinned clips, blend trees with phase sync, cross-fades, two-bone IK, and a retarget helper for renamed rigs.', ''],
  ['audio', 'Audio', 'Web Audio mixer with buses, a limiter, HRTF spatial voices that follow entities, and a synth for sound without files.', 'b'],
  ['input', 'Input', 'Keyboard, mouse, gamepad and touch through action maps, with dead zones, rebinding and an on-screen stick.', ''],
  ['assets', 'Asset pipeline', 'glTF and GLB, Draco and meshopt meshes, KTX2 (Basis) textures, preloading with progress, and priority streaming.', 'b'],
  ['warm', 'Shader prewarm', 'Compiles every material, shadow and post program behind the loading screen so the first explosion does not freeze the game.', 'o'],
  ['save', 'Saves', 'Slots with versioned data and migrations, on localStorage or IndexedDB, with export and import for players.', ''],
  ['script', 'Scripting with hot reload', 'Scripts are plain TypeScript objects. Edit one while the game runs and it swaps in place, keeping its state.', 'o'],
  ['ecs', '2D', 'Sprites, sprite animation, tilemaps with merged colliders, a 2D camera and 2D physics, with a 2D view and tile palette in the editor.', 'b'],
  ['input', 'Navigation and AI', 'Navmesh baking (Recast and Detour), paths, steering with avoidance, moving obstacles and ready behaviours: patrol, wander, chase, flee, guard.', ''],
  ['post', 'Particles', 'Fire, smoke, sparks, rain, magic and explosions: emitters with curves, forces, collisions, sub-emitters and trails, one draw call each.', 'o'],
  ['anim', 'Animation graphs', 'Layered state machines with blend trees and cross-fades, edited in the Animator with live parameters.', ''],
  ['render', 'Terrain and materials', 'Sculpt and paint terrain with instanced foliage; node-graph materials compiled to GLSL with a live preview.', 'b'],
  ['perf', 'Performance tools', 'Frame-time graph, draw-call and triangle counters, and a long-frame log that says what happened in the slow frame.', 'o'],
];
const ICONS: Record<string, string> = {
  ecs: '<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><path d="M14 17.5h7M17.5 14v7"/>',
  render: '<circle cx="12" cy="12" r="8.5"/><path d="M12 3.5a8.5 8.5 0 0 0 0 17z" fill="currentColor"/>',
  post: '<path d="M12 3v3M12 18v3M3 12h3M18 12h3M5.6 5.6l2.1 2.1M16.3 16.3l2.1 2.1M5.6 18.4l2.1-2.1M16.3 7.7l2.1-2.1"/><circle cx="12" cy="12" r="3.5"/>',
  phys: '<circle cx="8" cy="7" r="3.5"/><rect x="11" y="12" width="8" height="8" rx="1.5" transform="rotate(12 15 16)"/><path d="M2 21h20"/>',
  anim: '<circle cx="12" cy="5" r="2.5"/><path d="M12 8v6M8 21l4-7 4 7M7 11l5-2 5 2"/>',
  audio: '<path d="M5 9v6h4l5 4V5L9 9z"/><path d="M17 9a4 4 0 0 1 0 6M19.5 6.5a7.5 7.5 0 0 1 0 11"/>',
  input: '<rect x="2.5" y="7" width="19" height="11" rx="5.5"/><path d="M7 11v3M5.5 12.5h3"/><circle cx="16" cy="11.5" r="1"/><circle cx="18" cy="13.5" r="1"/>',
  assets: '<path d="M12 3 20 7.5v9L12 21l-8-4.5v-9z"/><path d="m4 7.5 8 4.5 8-4.5M12 12v9"/>',
  warm: '<path d="M12 3c1 3 5 5 5 10a5 5 0 0 1-10 0c0-2 1-3.5 2-4.5 0 2 1 3 2 3 0-3-1-5 1-8.5z"/>',
  save: '<path d="M5 3h11l3 3v15H5z"/><path d="M8 3v5h7V3M8 21v-7h8v7"/>',
  script: '<path d="m8 8-4 4 4 4M16 8l4 4-4 4M13.5 5l-3 14"/>',
  perf: '<path d="M3 17h3l3-8 4 10 3-6h5"/>',
};
const grid = document.getElementById('feature-grid');
if (grid) {
  for (const [ic, title, text, tint] of FEATURES) {
    const c = document.createElement('div');
    c.className = 'card';
    c.innerHTML = `<div class="ic ${tint}"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">${ICONS[ic]}</svg></div><h3>${title}</h3><p>${text}</p>`;
    grid.append(c);
  }
}

// ---------------- hero scene ----------------
async function hero() {
  const canvas = document.getElementById('demo') as HTMLCanvasElement | null;
  if (!canvas) return;
  const app = await Z.createApp({
    canvas,
    audio: false,
    libPath: 'zron-libs/',
    render: {
      toneMapping: 'agx',
      exposure: 1.1,
      environment: 'sky',
      envIntensity: 0.5,
      background: '#07090f',
      sky: { zenith: '#0b1630', horizon: '#24344f', ground: '#06070b', sun: [120, 30], sunColor: '#cfe3ff', sunIntensity: 20 },
      bloom: { enabled: true, strength: 0.35, radius: 0.5, threshold: 0.95 },
      grade: { contrast: 1.08, saturation: 1.1, temperature: -0.1, tint: 0, vignette: 0.15, lift: 0 },
      fog: { enabled: true, color: '#07090f', near: 14, far: 34 },
    },
  });
  const w = app.world;
  const add = (name: string, pos: [number, number, number], scale: [number, number, number], m: Partial<ReturnType<typeof MeshRenderer.create>>, body?: 'dynamic' | 'fixed') => {
    const e = w.create(name);
    w.add(e, Transform, { position: pos, scale });
    w.add(e, MeshRenderer, m);
    if (body) {
      if (body === 'dynamic') w.add(e, RigidBody, { type: 'dynamic', mass: 1 });
      w.add(e, Collider, { restitution: 0.15 });
    }
    return e;
  };
  const key = w.create('Key');
  w.add(key, Transform, { position: [6, 9, 5], rotation: [-55, 40, 0] });
  w.add(key, Light, { type: 'directional', intensity: 2.6, color: '#dfeaff', castShadow: true, shadowSize: 18 });
  const rim = w.create('Rim');
  w.add(rim, Transform, { position: [-3, 2.5, -3] });
  w.add(rim, Light, { type: 'point', intensity: 30, range: 12, color: '#2bb8ff' });
  add('Stage', [0, -0.25, 0], [14, 0.5, 14], { shape: 'cylinder', color: '#151b27', roughness: 0.45, metalness: 0.5 }, 'fixed');
  add('Stage ring', [0, 0.01, 0], [13.2, 0.03, 13.2], { shape: 'cylinder', color: '#000', emissive: '#2bb8ff', emissiveIntensity: 1.2, castShadow: false });
  add('Stage top', [0, 0.02, 0], [12.9, 0.03, 12.9], { shape: 'cylinder', color: '#121824', roughness: 0.4, metalness: 0.6 });
  // the Z mark as three glowing bars on the floor
  const glyph = (pos: [number, number, number], scale: [number, number, number], rotY: number) => {
    const e = add('Glyph', pos, scale, { shape: 'box', color: '#000', emissive: '#3dfa9a', emissiveIntensity: 1.6, castShadow: false });
    w.get(e, Transform)!.rotation = [0, rotY, 0];
  };
  glyph([0, 0.05, -1.3], [3, 0.04, 0.5], 0);
  glyph([0, 0.05, 1.3], [3, 0.04, 0.5], 0);
  glyph([0, 0.05, 0], [3.4, 0.04, 0.5], 41);
  const colors = ['#d9534f', '#e8a33d', '#3c8dbc', '#c8ccd4', '#3dfa9a'];
  let n = 0;
  const drop = (x = (Math.random() - 0.5) * 4.5, z = (Math.random() - 0.5) * 4.5) => {
    const s = 0.4 + Math.random() * 0.45;
    const sphere = Math.random() < 0.3;
    add('Drop', [x, 6 + Math.random() * 3, z], [s, s, s], { shape: sphere ? 'sphere' : 'box', color: colors[n++ % colors.length], roughness: 0.35, metalness: sphere ? 0.8 : 0.1 }, 'dynamic');
    // keep the pile bounded
    const drops = w.entities.filter((e) => w.name(e) === 'Drop');
    if (drops.length > 40) w.destroy(drops[0]);
  };
  for (let i = 0; i < 14; i++) drop();
  // the robot walks a circle, blending idle/walk/run with its speed
  const robot = Z.createRobot({ glow: '#3dfa9a' });
  const bot = w.create('Robot');
  w.add(bot, Transform, {});
  app.world.runPhase('late', 0);
  app.sync.object(bot)!.add(robot.root);
  const anim = app.animation.attach(bot, robot.root, robot.clips);
  const tree = { param: 'speed', points: [{ clip: 'idle', at: 0 }, { clip: 'walk', at: 1.5 }, { clip: 'run', at: 4 }] };
  const cam = new THREE.PerspectiveCamera(40, 1, 0.1, 100);
  app.renderer.setCamera(cam);
  let t = 0, ang = 0;
  app.onFrame.add((dt) => {
    t += dt;
    const speed = Math.max(0, Math.sin(t * 0.35) * 2.6 + 1.2);
    anim.set('speed', speed);
    anim.applyBlend(tree);
    const r = 5.6;
    ang += (speed / r) * dt;
    const tr = w.get(bot, Transform)!;
    tr.position = [Math.cos(ang) * r, 0.03, Math.sin(ang) * r];
    tr.rotation = [0, (-ang * 180) / Math.PI, 0];
    // orbit slowly; the stage sits right of centre so the headline on the left stays readable
    const ca = 0.6 + t * 0.04;
    const wide = canvas.clientWidth > 900;
    cam.position.set(Math.cos(ca) * 11, 4.6, Math.sin(ca) * 11);
    const right = new THREE.Vector3(-Math.sin(ca), 0, Math.cos(ca)).multiplyScalar(wide ? 5.2 : 0);
    cam.lookAt(right.x, 0.6, right.z);
    if (Math.random() < dt * 0.8) drop();
  });
  canvas.addEventListener('click', () => { for (let i = 0; i < 6; i++) drop(); });
  await app.prewarm();
  app.start();
  const stats = document.getElementById('demo-stats');
  setInterval(() => {
    const s = app.perf.stats();
    if (stats) stats.textContent = `live · ${s.fps.toFixed(0)} fps · ${app.perf.calls} draws · ${w.entities.length} entities`;
  }, 700);
  // stop rendering when the hero is off screen
  new IntersectionObserver(([e]) => (e.isIntersecting ? app.start() : app.stop())).observe(canvas);
  (window as any).__zron = { ready: true, app };
}
hero().catch((e) => console.warn('hero demo failed', e));

// ---------------- text to game demo ----------------
const TG_EXAMPLES = [
  'a third-person game where a fox collects glowing berries in a misty forest before nightfall, avoid wolves',
  'a kart race around a snowy track, 6 gates, 90 seconds',
  'side-scrolling platformer: a robot jumps across platforms collecting coins to reach the flag, avoid slimes',
  'first-person escape from a haunted dungeon: find the key and reach the exit before skeletons catch you',
  'top-down arena where a knight defeats 8 goblins, 3 lives',
  'a cozy farm where a dog catches 6 runaway chickens',
];
(() => {
  const prompt = document.getElementById('tg-prompt') as HTMLTextAreaElement | null;
  if (!prompt) return;
  const chips = document.getElementById('tg-chips')!;
  const frame = document.getElementById('tg-frame') as HTMLIFrameElement;
  const edit = document.getElementById('tg-edit') as HTMLAnchorElement;
  const sync = () => { edit.href = 'editor/index.html?gen=' + encodeURIComponent(prompt.value.trim()); };
  for (const e of TG_EXAMPLES) {
    const b = document.createElement('button');
    b.textContent = e.length > 52 ? e.slice(0, 50) + '\u2026' : e;
    b.title = e;
    b.onclick = () => { prompt.value = e; sync(); };
    chips.append(b);
  }
  prompt.oninput = sync;
  sync();
  document.getElementById('tg-play')!.onclick = () => {
    frame.src = 'player/index.html?gen=' + encodeURIComponent(prompt.value.trim());
    frame.style.display = 'block';
    document.getElementById('tg-ph')!.style.display = 'none';
    frame.focus();
  };
})();
