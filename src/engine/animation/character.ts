import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/**
 * A built-in skinned character (a small robot) with a real skeleton and authored clips: idle, walk, run,
 * jump and fall. It exists so prototypes and the samples have an animated character without any
 * downloaded art, and it is a normal three.js SkinnedMesh, so it can be exported to glTF
 * (`tools/make-robot-glb.mjs` does exactly that) and the same blend trees, IK and retargeting apply.
 */

export interface RobotOptions {
  body?: string;
  trim?: string;
  glow?: string;
  glowIntensity?: number;
}

/** Bone layout: name, parent, bind position relative to the parent (metres). */
const BONES: [string, string | null, [number, number, number]][] = [
  ['hips', null, [0, 0.95, 0]],
  ['spine', 'hips', [0, 0.12, 0]],
  ['chest', 'spine', [0, 0.2, 0]],
  ['neck', 'chest', [0, 0.24, 0]],
  ['head', 'neck', [0, 0.08, 0]],
  ['upperArm.L', 'chest', [0.24, 0.17, 0]],
  ['lowerArm.L', 'upperArm.L', [0, -0.28, 0]],
  ['hand.L', 'lowerArm.L', [0, -0.26, 0]],
  ['upperArm.R', 'chest', [-0.24, 0.17, 0]],
  ['lowerArm.R', 'upperArm.R', [0, -0.28, 0]],
  ['hand.R', 'lowerArm.R', [0, -0.26, 0]],
  ['upperLeg.L', 'hips', [0.11, -0.05, 0]],
  ['lowerLeg.L', 'upperLeg.L', [0, -0.42, 0]],
  ['foot.L', 'lowerLeg.L', [0, -0.42, 0]],
  ['upperLeg.R', 'hips', [-0.11, -0.05, 0]],
  ['lowerLeg.R', 'upperLeg.R', [0, -0.42, 0]],
  ['foot.R', 'lowerLeg.R', [0, -0.42, 0]],
];

export const ROBOT_BONES = BONES.map((b) => b[0]);

function worldPos(name: string): THREE.Vector3 {
  const b = BONES.find((x) => x[0] === name)!;
  const p = new THREE.Vector3(...b[2]);
  return b[1] ? p.add(worldPos(b[1])) : p;
}

/** Puts a part on one bone: moves geometry to the bone's bind position and writes rigid skin weights. */
function part(g: THREE.BufferGeometry, bone: string, offset: [number, number, number], group: number): THREE.BufferGeometry {
  const idx = ROBOT_BONES.indexOf(bone);
  const p = worldPos(bone).add(new THREE.Vector3(...offset));
  // geometry stays indexed (all built-in shapes are), which keeps the mesh and its glTF small
  g.translate(p.x, p.y, p.z);
  const n = g.attributes.position.count;
  const si = new Uint16Array(n * 4), sw = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) { si[i * 4] = idx; sw[i * 4] = 1; }
  g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(si, 4));
  g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(sw, 4));
  g.deleteAttribute('uv');
  g.userData.group = group;
  return g;
}

export function createRobot(opts: RobotOptions = {}): { root: THREE.Group; mesh: THREE.SkinnedMesh; clips: THREE.AnimationClip[] } {
  const bones = new Map<string, THREE.Bone>();
  for (const [name, parent, pos] of BONES) {
    const b = new THREE.Bone();
    b.name = name;
    b.position.set(...pos);
    if (parent) {
      const pb = bones.get(parent)!;
      pb.add(b);
      // children are stored relative to the parent bone
      b.position.set(...pos);
    }
    bones.set(name, b);
  }
  const C = (r: number, h: number) => new THREE.CapsuleGeometry(r, h, 6, 14);
  const B = (x: number, y: number, z: number, r = 0.03) => roundedBox(x, y, z, r);
  // group 0 = body, 1 = trim (dark joints), 2 = glow
  const parts: THREE.BufferGeometry[] = [
    part(B(0.34, 0.2, 0.22, 0.05), 'hips', [0, 0.02, 0], 1),
    part(B(0.3, 0.16, 0.2, 0.05), 'spine', [0, 0.08, 0], 0),
    part(B(0.46, 0.3, 0.28, 0.08), 'chest', [0, 0.1, 0], 0),
    part(B(0.2, 0.08, 0.04, 0.02), 'chest', [0, 0.13, 0.14], 2),
    part(C(0.05, 0.06), 'neck', [0, 0.02, 0], 1),
    part(B(0.24, 0.24, 0.26, 0.08), 'head', [0, 0.13, 0], 0),
    part(B(0.19, 0.06, 0.04, 0.02), 'head', [0, 0.15, 0.125], 2),
    ...(['L', 'R'] as const).flatMap((s) => [
      part(new THREE.SphereGeometry(0.075, 14, 10), `upperArm.${s}`, [0, 0, 0], 1),
      part(C(0.06, 0.16), `upperArm.${s}`, [0, -0.14, 0], 0),
      part(new THREE.SphereGeometry(0.055, 12, 8), `lowerArm.${s}`, [0, 0, 0], 1),
      part(C(0.05, 0.15), `lowerArm.${s}`, [0, -0.13, 0], 0),
      part(B(0.08, 0.1, 0.06, 0.02), `hand.${s}`, [0, -0.04, 0], 1),
      part(new THREE.SphereGeometry(0.08, 14, 10), `upperLeg.${s}`, [0, 0, 0], 1),
      part(C(0.075, 0.26), `upperLeg.${s}`, [0, -0.21, 0], 0),
      part(new THREE.SphereGeometry(0.065, 12, 8), `lowerLeg.${s}`, [0, 0, 0], 1),
      part(C(0.065, 0.26), `lowerLeg.${s}`, [0, -0.21, 0], 0),
      part(B(0.11, 0.07, 0.22, 0.025), `foot.${s}`, [0, -0.02, 0.04], 1),
    ]),
  ];
  // order geometry by material group
  const byGroup = [0, 1, 2].map((g) => parts.filter((p) => p.userData.group === g));
  const merged = mergeGeometries(byGroup.map((list) => mergeGeometries(list)), true)!;
  merged.computeBoundingSphere();
  const mats = [
    new THREE.MeshStandardMaterial({ color: opts.body ?? '#e9ecef', roughness: 0.35, metalness: 0.1, name: 'robot-body' }),
    new THREE.MeshStandardMaterial({ color: opts.trim ?? '#22262e', roughness: 0.55, metalness: 0.6, name: 'robot-trim' }),
    new THREE.MeshStandardMaterial({ color: '#000000', emissive: opts.glow ?? '#3dfa9a', emissiveIntensity: opts.glowIntensity ?? 4, name: 'robot-glow' }),
  ];
  const mesh = new THREE.SkinnedMesh(merged, mats);
  mesh.name = 'robot';
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  mesh.frustumCulled = false;
  const hips = bones.get('hips')!;
  mesh.add(hips);
  mesh.bind(new THREE.Skeleton([...bones.values()]));
  const root = new THREE.Group();
  root.name = 'robot-root';
  root.add(mesh);
  return { root, mesh, clips: robotClips() };
}

function roundedBox(x: number, y: number, z: number, r: number) {
  // a segmented box whose vertices are pulled onto a rounded shell of radius r
  const g = new THREE.BoxGeometry(x, y, z, 4, 4, 4);
  const p = g.attributes.position as THREE.BufferAttribute;
  const hx = x / 2 - r, hy = y / 2 - r, hz = z / 2 - r;
  const v = new THREE.Vector3(), c = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    c.set(THREE.MathUtils.clamp(v.x, -hx, hx), THREE.MathUtils.clamp(v.y, -hy, hy), THREE.MathUtils.clamp(v.z, -hz, hz));
    const d = v.clone().sub(c);
    if (d.lengthSq() > 0) v.copy(c.add(d.normalize().multiplyScalar(r)));
    p.setXYZ(i, v.x, v.y, v.z);
  }
  g.computeVertexNormals();
  return g;
}

type Pose = Partial<Record<string, [number, number, number]>>;

/** Samples a pose function into a looping clip (Euler degrees per bone, plus hip height). */
function bake(name: string, duration: number, fn: (t: number) => { pose: Pose; hipY?: number; hipZ?: number }, fps = 30): THREE.AnimationClip {
  const frames = Math.round(duration * fps) + 1;
  const times = Array.from({ length: frames }, (_, i) => (i / (frames - 1)) * duration);
  const samples = times.map((t) => fn(t / duration));
  const bones = new Set<string>();
  samples.forEach((s) => Object.keys(s.pose).forEach((b) => bones.add(b)));
  const tracks: THREE.KeyframeTrack[] = [];
  const e = new THREE.Euler(), q = new THREE.Quaternion();
  const D = Math.PI / 180;
  for (const b of bones) {
    const vals: number[] = [];
    for (const s of samples) {
      const r = s.pose[b] ?? [0, 0, 0];
      q.setFromEuler(e.set(r[0] * D, r[1] * D, r[2] * D));
      vals.push(q.x, q.y, q.z, q.w);
    }
    tracks.push(new THREE.QuaternionKeyframeTrack(`${b}.quaternion`, times, vals));
  }
  const hp: number[] = [];
  for (const s of samples) hp.push(0, 0.95 + (s.hipY ?? 0), s.hipZ ?? 0);
  tracks.push(new THREE.VectorKeyframeTrack('hips.position', times, hp));
  return new THREE.AnimationClip(name, duration, tracks);
}

const TAU = Math.PI * 2;

export function robotClips(): THREE.AnimationClip[] {
  const idle = bake('idle', 3, (t) => {
    const b = Math.sin(t * TAU);
    return {
      hipY: b * 0.006,
      pose: {
        spine: [b * 1.2, 0, 0], chest: [b * 1.5, 0, 0], head: [-b * 1.5, Math.sin(t * TAU * 0.5) * 6, 0],
        'upperArm.L': [2, 0, 8 + b * 1.5], 'upperArm.R': [2, 0, -8 - b * 1.5],
        'lowerArm.L': [-10, 0, 0], 'lowerArm.R': [-10, 0, 0],
        'upperLeg.L': [0, 0, 1.5], 'upperLeg.R': [0, 0, -1.5],
        'lowerLeg.L': [3, 0, 0], 'lowerLeg.R': [3, 0, 0],
      },
    };
  });
  const gait = (name: string, dur: number, amp: number, lean: number, bob: number, arm: number) =>
    bake(name, dur, (t) => {
      const s = Math.sin(t * TAU), c = Math.cos(t * TAU);
      const kneeL = Math.max(0, Math.sin(t * TAU + 1.2)) * amp * 1.6 + 5;
      const kneeR = Math.max(0, Math.sin(t * TAU + Math.PI + 1.2)) * amp * 1.6 + 5;
      return {
        hipY: -Math.abs(Math.sin(t * TAU * 2)) * bob + bob * 0.5,
        pose: {
          hips: [0, s * 6, 0],
          spine: [lean, -s * 4, 0], chest: [lean * 0.5, -s * 6, 0], head: [-lean * 1.2, s * 4, 0],
          'upperLeg.L': [-s * amp, 0, 0], 'upperLeg.R': [s * amp, 0, 0],
          'lowerLeg.L': [kneeL, 0, 0], 'lowerLeg.R': [kneeR, 0, 0],
          'foot.L': [s * amp * 0.3 - 4, 0, 0], 'foot.R': [-s * amp * 0.3 - 4, 0, 0],
          'upperArm.L': [s * arm, 0, 9], 'upperArm.R': [-s * arm, 0, -9],
          'lowerArm.L': [-18 - Math.max(0, c) * arm * 0.6, 0, 0], 'lowerArm.R': [-18 - Math.max(0, -c) * arm * 0.6, 0, 0],
        },
      };
    });
  const walk = gait('walk', 1.0, 28, 4, 0.03, 26);
  const run = gait('run', 0.66, 46, 14, 0.06, 55);
  const jump = bake('jump', 0.5, (t) => ({
    hipY: 0,
    pose: {
      spine: [8, 0, 0], 'upperLeg.L': [-40, 0, 0], 'lowerLeg.L': [70, 0, 0], 'upperLeg.R': [-10, 0, 0], 'lowerLeg.R': [30, 0, 0],
      'upperArm.L': [-60 - t * 10, 0, 20], 'upperArm.R': [-30, 0, -20], 'lowerArm.L': [-30, 0, 0], 'lowerArm.R': [-40, 0, 0],
    },
  }));
  const fall = bake('fall', 1, (t) => {
    const w = Math.sin(t * TAU) * 6;
    return {
      pose: {
        'upperLeg.L': [-20 + w, 0, 4], 'lowerLeg.L': [35, 0, 0], 'upperLeg.R': [5 - w, 0, -4], 'lowerLeg.R': [20, 0, 0],
        'upperArm.L': [-20, 0, 50 + w], 'upperArm.R': [-20, 0, -50 - w], 'lowerArm.L': [-20, 0, 0], 'lowerArm.R': [-20, 0, 0],
      },
    };
  });
  return [idle, walk, run, jump, fall];
}
