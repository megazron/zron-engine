import { defineComponent } from './ecs/component';

/** Position in metres, rotation in degrees (XYZ order), scale. Parented entities are relative to their parent. */
export const Transform = defineComponent(
  'Transform',
  {
    position: { kind: 'vec3', default: [0, 0, 0], step: 0.1 },
    rotation: { kind: 'vec3', default: [0, 0, 0], step: 1, label: 'rotation (deg)' },
    scale: { kind: 'vec3', default: [1, 1, 1], step: 0.1 },
  },
  { category: 'Core' },
);

export const SHAPES = ['box', 'sphere', 'capsule', 'cylinder', 'cone', 'plane', 'torus', 'model'] as const;

/** Draws a built-in shape or a glTF model with a PBR material. */
export const MeshRenderer = defineComponent(
  'MeshRenderer',
  {
    shape: { kind: 'enum', default: 'box', options: SHAPES },
    model: { kind: 'asset', default: '', label: 'model (glTF)' },
    color: { kind: 'color', default: '#c8ccd4' },
    metalness: { kind: 'number', default: 0, min: 0, max: 1, step: 0.05 },
    roughness: { kind: 'number', default: 0.6, min: 0, max: 1, step: 0.05 },
    emissive: { kind: 'color', default: '#000000' },
    emissiveIntensity: { kind: 'number', default: 1, min: 0, max: 50, step: 0.1 },
    map: { kind: 'asset', default: '', label: 'texture' },
    uvScale: { kind: 'vec2', default: [1, 1], step: 0.5 },
    castShadow: { kind: 'boolean', default: true },
    receiveShadow: { kind: 'boolean', default: true },
  },
  { category: 'Rendering' },
);

export const Light = defineComponent(
  'Light',
  {
    type: { kind: 'enum', default: 'point', options: ['directional', 'point', 'spot', 'hemisphere', 'ambient'] },
    color: { kind: 'color', default: '#ffffff' },
    groundColor: { kind: 'color', default: '#3a3530', label: 'ground (hemi)' },
    intensity: { kind: 'number', default: 1, min: 0, max: 200, step: 0.1 },
    range: { kind: 'number', default: 10, min: 0, step: 0.5 },
    angle: { kind: 'number', default: 35, min: 1, max: 89, label: 'cone angle (deg)' },
    castShadow: { kind: 'boolean', default: false },
    shadowSize: { kind: 'number', default: 20, min: 1, step: 1, label: 'shadow area (m)' },
  },
  { category: 'Rendering' },
);

export const Camera = defineComponent(
  'Camera',
  {
    fov: { kind: 'number', default: 55, min: 5, max: 150 },
    near: { kind: 'number', default: 0.1, min: 0.001 },
    far: { kind: 'number', default: 500, min: 1 },
    main: { kind: 'boolean', default: true },
  },
  { category: 'Rendering' },
);

export const RigidBody = defineComponent(
  'RigidBody',
  {
    type: { kind: 'enum', default: 'dynamic', options: ['dynamic', 'fixed', 'kinematic'] },
    mass: { kind: 'number', default: 1, min: 0, step: 0.1 },
    linearDamping: { kind: 'number', default: 0.05, min: 0, step: 0.05 },
    angularDamping: { kind: 'number', default: 0.1, min: 0, step: 0.05 },
    gravityScale: { kind: 'number', default: 1, step: 0.1 },
    lockRotation: { kind: 'boolean', default: false },
    ccd: { kind: 'boolean', default: false, label: 'continuous collision' },
    plane2d: { kind: 'boolean', default: false, label: '2D (XY plane only)' },
  },
  { category: 'Physics' },
);

export const Collider = defineComponent(
  'Collider',
  {
    shape: { kind: 'enum', default: 'auto', options: ['auto', 'box', 'sphere', 'capsule', 'cylinder'] },
    size: { kind: 'vec3', default: [1, 1, 1], step: 0.1, label: 'size (box)' },
    radius: { kind: 'number', default: 0.5, min: 0.01, step: 0.05 },
    height: { kind: 'number', default: 1, min: 0.01, step: 0.05 },
    offset: { kind: 'vec3', default: [0, 0, 0], step: 0.05 },
    friction: { kind: 'number', default: 0.7, min: 0, max: 2, step: 0.05 },
    restitution: { kind: 'number', default: 0.1, min: 0, max: 1, step: 0.05 },
    sensor: { kind: 'boolean', default: false, label: 'trigger only' },
  },
  { category: 'Physics' },
);

/** Attaches a registered script by name. `props` overrides the script's declared defaults. */
export const Script = defineComponent(
  'Script',
  {
    name: { kind: 'string', default: '' },
    props: { kind: 'json', default: {} },
  },
  { category: 'Scripting' },
);

export const AudioSource = defineComponent(
  'AudioSource',
  {
    clip: { kind: 'asset', default: '', label: 'clip (url)' },
    synth: { kind: 'enum', default: 'none', options: ['none', 'hum', 'water', 'wind', 'chime'] },
    bus: { kind: 'enum', default: 'sfx', options: ['music', 'sfx', 'ambience', 'ui'] },
    volume: { kind: 'number', default: 1, min: 0, max: 4, step: 0.05 },
    loop: { kind: 'boolean', default: true },
    autoplay: { kind: 'boolean', default: true },
    spatial: { kind: 'boolean', default: true },
    refDistance: { kind: 'number', default: 2, min: 0.1, step: 0.1 },
  },
  { category: 'Audio' },
);

/** Plays clips from the entity's glTF model. `clip` is used when no blend tree is set. */
export const Animator = defineComponent(
  'Animator',
  {
    clip: { kind: 'string', default: '' },
    speed: { kind: 'number', default: 1, step: 0.05 },
    blend: { kind: 'json', default: null, label: 'blend tree (JSON)' },
  },
  { category: 'Animation' },
);
