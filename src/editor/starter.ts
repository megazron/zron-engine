import type { SceneData, EntityData } from '../engine/index';

/** The scene a new project starts with: ground, sun, some blocks, a glowing ring and a playable character. */
export function starterScene(): SceneData {
  let id = 1;
  const ents: EntityData[] = [];
  const add = (name: string, components: EntityData['components'], extra: Partial<EntityData> = {}) => {
    const e: EntityData = { id: id++, name, components, ...extra };
    ents.push(e);
    return e.id;
  };
  add('Sun', { Transform: { position: [6, 12, 6], rotation: [-50, 40, 0], scale: [1, 1, 1] }, Light: { type: 'directional', color: '#fff3e0', intensity: 3.2, castShadow: true, shadowSize: 36 } });
  add('Sky fill', { Transform: { position: [0, 6, 0], rotation: [0, 0, 0], scale: [1, 1, 1] }, Light: { type: 'hemisphere', color: '#bcd4ff', groundColor: '#3a3128', intensity: 0.6 } });
  add('Ground', {
    Transform: { position: [0, 0, 0], rotation: [0, 0, 0], scale: [40, 1, 40] },
    MeshRenderer: { shape: 'plane', color: '#5d6470', roughness: 0.92 },
    Collider: { shape: 'box', size: [40, 0.2, 40], offset: [0, -0.1, 0] },
  });
  const blocks: [number, number, number, number, number, number, string][] = [
    [-4, 0.5, -2, 1, 1, 1, '#d9534f'],
    [-4, 1.5, -2, 1, 1, 1, '#e8a33d'],
    [3, 0.75, -4, 3, 1.5, 1, '#3c8dbc'],
    [6, 1.25, 1, 2, 2.5, 2, '#7a8291'],
  ];
  blocks.forEach(([x, y, z, sx, sy, sz, c], i) =>
    add(`Block ${i + 1}`, {
      Transform: { position: [x, y, z], rotation: [0, i * 15, 0], scale: [sx, sy, sz] },
      MeshRenderer: { shape: 'box', color: c, roughness: 0.5 },
      RigidBody: { type: i < 2 ? 'dynamic' : 'fixed', mass: 2 },
      Collider: { shape: 'auto' },
    }),
  );
  add('Ramp', {
    Transform: { position: [0, 0.6, -6], rotation: [18, 0, 0], scale: [3, 0.3, 5] },
    MeshRenderer: { shape: 'box', color: '#9aa3ae', roughness: 0.7 },
    Collider: { shape: 'auto' },
  });
  const ring = add('Glow Ring', {
    Transform: { position: [0, 2.2, 3], rotation: [0, 0, 0], scale: [2, 2, 2] },
    MeshRenderer: { shape: 'torus', color: '#0b1a14', emissive: '#3dfa9a', emissiveIntensity: 6, metalness: 0.2, roughness: 0.3, castShadow: false },
    Script: { name: 'Spin', props: { speed: [0, 60, 0] } },
  });
  add('Ring Light', { Transform: { position: [0, 0, 0], rotation: [0, 0, 0], scale: [0.5, 0.5, 0.5] }, Light: { type: 'point', color: '#3dfa9a', intensity: 6, range: 8 } }, { parent: ring });
  add('Ball', {
    Transform: { position: [2, 4, 0], rotation: [0, 0, 0], scale: [0.8, 0.8, 0.8] },
    MeshRenderer: { shape: 'sphere', color: '#e9ecef', metalness: 1, roughness: 0.15 },
    RigidBody: { type: 'dynamic', mass: 1 },
    Collider: { shape: 'auto', restitution: 0.6 },
  });
  add('Player', { Transform: { position: [0, 0, 8], rotation: [0, 180, 0], scale: [1, 1, 1] }, Script: { name: 'ThirdPerson', props: {} } });
  return { format: 'zron-scene', version: 1, name: 'Starter', entities: ents };
}
