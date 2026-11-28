import * as Z from 'zron-engine';
import './scripts/hover';

const app = await Z.createApp({ canvas: document.getElementById('game') as HTMLCanvasElement });
Z.registerBuiltinScripts();
const w = app.world;

const sun = w.create('Sun');
w.add(sun, Z.Transform, { position: [5, 10, 5], rotation: [-50, 40, 0] });
w.add(sun, Z.Light, { type: 'directional', intensity: 3, castShadow: true, shadowSize: 30 });

const ground = w.create('Ground');
w.add(ground, Z.Transform, { scale: [30, 1, 30] });
w.add(ground, Z.MeshRenderer, { shape: 'plane', color: '#59606b', roughness: 0.9 });
w.add(ground, Z.Collider, { shape: 'box', size: [30, 0.2, 30], offset: [0, -0.1, 0] });

for (let i = 0; i < 6; i++) {
  const box = w.create('Crate ' + i);
  w.add(box, Z.Transform, { position: [-3 + i * 1.2, 4 + i, 0] });
  w.add(box, Z.MeshRenderer, { shape: 'box', color: '#d08b4a' });
  w.add(box, Z.RigidBody, { type: 'dynamic' });
  w.add(box, Z.Collider, {});
}

const orb = w.create('Orb');
w.add(orb, Z.Transform, { position: [0, 1.5, -3] });
w.add(orb, Z.MeshRenderer, { shape: 'sphere', color: '#000', emissive: '#3dfa9a', emissiveIntensity: 5 });
w.add(orb, Z.Script, { name: 'Hover' });

const player = w.create('Player');
w.add(player, Z.Transform, { position: [0, 0, 6], rotation: [0, 180, 0] });
w.add(player, Z.Script, { name: 'ThirdPerson' });

await app.prewarm();
app.start();
