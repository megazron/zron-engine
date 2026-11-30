import { describe, it, expect, beforeAll } from 'vitest';
import * as THREE from 'three';
import {
  compileGraph, convert, defaultGraph, MATERIAL_PRESETS, MATERIAL_PRESET_NAMES, NODE_DEFS, materialGraph, createGraphMaterial, setMaterialParams,
  initSimplifier, simplifyGeometry, triangleCount, lodChain, distanceForScreenSize, screenSizeAt, InstanceField, OcclusionBuffer,
  World, Transform, MeshRenderer, LODGroup, Batched,
} from '../../src/engine/index';

describe('material graphs', () => {
  it('converts between GLSL types', () => {
    expect(convert('a', 'float', 'vec3')).toBe('vec3(a)');
    expect(convert('a', 'vec3', 'float')).toBe('(a).x');
    expect(convert('a', 'vec4', 'vec2')).toBe('(a).xy');
    expect(convert('a', 'vec3', 'vec4')).toBe('vec4(a, 1.0)');
    expect(convert('a', 'vec2', 'vec3')).toBe('vec3(a, 0.0)');
  });

  it('every starter material compiles with no errors', () => {
    expect(MATERIAL_PRESET_NAMES.length).toBeGreaterThanOrEqual(8);
    for (const n of MATERIAL_PRESET_NAMES) {
      const c = compileGraph(MATERIAL_PRESETS[n]);
      expect(c.errors, n).toEqual([]);
      expect(c.fragmentBody).toContain('zBase =');
    }
    expect(compileGraph(MATERIAL_PRESETS.Hologram).output).toBe('unlit');
    expect(compileGraph(MATERIAL_PRESETS.Lava).output).toBe('pbr');
    expect(compileGraph(MATERIAL_PRESETS['Stylised water']).vertexBody).toContain('zOffset');
    expect(compileGraph(MATERIAL_PRESETS['Toon ramp']).usesLight).toBe(true);
  });

  it('every node type can be compiled on its own into a PBR output', () => {
    for (const d of NODE_DEFS) {
      if (d.category === 'Output') continue;
      const out = d.outputs[0];
      const g = materialGraph('t', [['n', d.type, 0, 0], ['out', 'pbrOutput', 200, 0]], [`n.${out.name} > out.baseColor`]);
      const c = compileGraph(g);
      expect(c.errors, d.type).toEqual([]);
    }
  });

  it('reports loops, missing outputs, unknown nodes and fragment-only nodes in the vertex stage', () => {
    expect(compileGraph({ format: 'zron-material', version: 1, nodes: [{ id: 'a', type: 'float' }], links: [] }).errors[0]).toMatch(/output/);
    const loop = materialGraph('l', [['a', 'add', 0, 0], ['b', 'add', 0, 0], ['out', 'pbrOutput', 0, 0]], ['a.out > b.a', 'b.out > a.a', 'a.out > out.metallic']);
    expect(compileGraph(loop).errors.join()).toMatch(/Loop/);
    const unk = materialGraph('u', [['a', 'nope', 0, 0], ['out', 'pbrOutput', 0, 0]], ['a.out > out.metallic']);
    expect(compileGraph(unk).errors.join()).toMatch(/Unknown/);
    const vf = materialGraph('v', [['l', 'mainLight', 0, 0], ['out', 'pbrOutput', 0, 0]], ['l.dir > out.vertexOffset']);
    expect(compileGraph(vf).errors.join()).toMatch(/vertex/);
  });

  it('auto-typed maths widens to the widest input', () => {
    const g = materialGraph('w', [['c', 'color', 0, 0], ['f', 'float', 0, 0], ['m', 'multiply', 0, 0], ['out', 'pbrOutput', 0, 0]], ['c.rgb > m.a', 'f.out > m.b', 'm.out > out.baseColor']);
    const c = compileGraph(g);
    expect(c.fragmentBody).toMatch(/vec3 zf_m_out = .* \* vec3\(/);
  });

  it('parameters become uniforms and instances override them without a new program', () => {
    const c = compileGraph(MATERIAL_PRESETS.Dissolve);
    const names = c.params.map((p) => p.name);
    expect(names).toContain('amount');
    const a = createGraphMaterial(c), b = createGraphMaterial(c, { params: { amount: 0.9 } });
    expect(a.customProgramCacheKey()).toBe(b.customProgramCacheKey());
    expect((b.userData.zGraph.uniforms.zp_amount.value as number)).toBeCloseTo(0.9);
    setMaterialParams(a, { amount: 0.1, edge_colour: '#ff0000' });
    expect(a.userData.zGraph.uniforms.zp_amount.value).toBeCloseTo(0.1);
    expect((a.userData.zGraph.uniforms['zp_edge_colour'].value as THREE.Color).r).toBeCloseTo(1);
    // different graphs get different program keys
    expect(createGraphMaterial(compileGraph(defaultGraph())).customProgramCacheKey()).not.toBe(a.customProgramCacheKey());
  });

  it('the shader hooks find their three.js chunks', () => {
    const c = compileGraph(MATERIAL_PRESETS['Stylised water']);
    const m = createGraphMaterial(c);
    const shader = { uniforms: {}, vertexShader: THREE.ShaderLib.physical.vertexShader, fragmentShader: THREE.ShaderLib.physical.fragmentShader } as any;
    m.onBeforeCompile(shader, null as any);
    expect(shader.vertexShader).toContain('zOffset = ');
    expect(shader.fragmentShader).toContain('roughnessFactor = clamp(zRough');
    expect(shader.fragmentShader).toContain('zTBN(normal');
    expect(shader.fragmentShader).toContain('totalEmissiveRadiance = zEmit');
    expect(shader.uniforms.zTime).toBeTruthy();
  });
});

describe('LOD generation', () => {
  beforeAll(async () => { await initSimplifier(); });

  it('meshoptimizer cuts triangles roughly to the ratio and keeps the bounds', () => {
    const g = new THREE.TorusKnotGeometry(1, 0.3, 200, 32);
    const t0 = triangleCount(g);
    const half = simplifyGeometry(g, { ratio: 0.5, error: 0.05 });
    const tenth = simplifyGeometry(g, { ratio: 0.1, error: 0.2 });
    expect(triangleCount(half)).toBeLessThanOrEqual(t0 * 0.55);
    expect(triangleCount(tenth)).toBeLessThan(triangleCount(half));
    expect(triangleCount(tenth)).toBeGreaterThan(50);
    g.computeBoundingSphere();
    expect(half.boundingSphere!.radius).toBeCloseTo(g.boundingSphere!.radius, 0);
    expect(half.attributes.normal).toBeTruthy();
    const chain = lodChain(g, [0.5, 0.2]);
    expect(chain).toHaveLength(3);
    expect(lodChain(g, [0.5, 0.2])[1]).toBe(chain[1]); // cached
  });

  it('each level of a sphere has fewer triangles than the one before (the sloppy pass never makes it bigger)', () => {
    const g = new THREE.SphereGeometry(0.5, 48, 20);
    const t = lodChain(g, [0.5, 0.2, 0.06], 0.02).map(triangleCount);
    for (let i = 1; i < t.length; i++) expect(t[i], t.join(' / ')).toBeLessThan(t[i - 1]);
  });

  it('screen size and distance are inverses', () => {
    const d = distanceForScreenSize(2, 0.1, 60);
    expect(screenSizeAt(2, d, 60)).toBeCloseTo(0.1);
    expect(distanceForScreenSize(2, 0.05, 60)).toBeCloseTo(d * 2);
  });

  it('components register with defaults', () => {
    const w = new World();
    const e = w.create('rock');
    w.add(e, Transform); w.add(e, MeshRenderer, { shape: 'sphere' });
    const L = w.add(e, LODGroup);
    expect(L.ratios).toEqual([0.5, 0.2, 0.06]);
    expect(w.add(e, Batched).cellSize).toBe(32);
  });
});

describe('instance fields', () => {
  const cam = (pos: [number, number, number], look: [number, number, number]) => {
    const c = new THREE.PerspectiveCamera(60, 16 / 9, 0.1, 5000);
    c.position.set(...pos); c.lookAt(...look); c.updateMatrixWorld(); c.updateProjectionMatrix();
    return c;
  };
  const field = () => {
    const geo = new THREE.ConeGeometry(1, 4, 8).translate(0, 2, 0);
    const f = new InstanceField({ levels: [{ geometry: geo, material: new THREE.MeshStandardMaterial(), screenSize: 0 }, { geometry: new THREE.ConeGeometry(1, 4, 4).translate(0, 2, 0), material: new THREE.MeshStandardMaterial(), screenSize: 0.08 }], cellSize: 50, cullDistance: 600 });
    for (let z = -500; z < 500; z += 10) for (let x = -500; x < 500; x += 10) f.addInstance(x, 0, z, (x * z) % 6, 1);
    f.build();
    return f;
  };

  it('buckets instances into cells and culls by frustum and distance', () => {
    const f = field();
    expect(f.count).toBe(10000);
    expect(f.stats.cells).toBe(400);
    f.update(cam([0, 20, 0], [0, 20, -100]));
    const ahead = f.stats.visibleCells;
    expect(ahead).toBeGreaterThan(10);
    expect(ahead).toBeLessThan(200); // the half behind the camera is gone
    expect(f.switchDistances[0]).toBeGreaterThan(5);
    expect(f.switchDistances[1]).toBeGreaterThan(f.switchDistances[0]);
    // far above and looking away: nothing
    f.update(cam([0, 3000, 0], [0, 6000, 0]));
    expect(f.stats.visibleCells).toBe(0);
    f.dispose();
  });

  it('patches materials so each instance picks its level on the GPU', () => {
    const f = field();
    const mesh = f.children[0] as THREE.InstancedMesh;
    const shader = { uniforms: {}, vertexShader: THREE.ShaderLib.standard.vertexShader, fragmentShader: THREE.ShaderLib.standard.fragmentShader } as any;
    (mesh.material as THREE.Material).onBeforeCompile(shader, null as any);
    expect(shader.vertexShader).toContain('zFade');
    expect(shader.fragmentShader).toContain('discard');
    expect(shader.uniforms.zRange).toBeTruthy();
    f.dispose();
  });
});

describe('occlusion buffer', () => {
  it('a wall hides what is behind it, not what is beside or in front', () => {
    const c = new THREE.PerspectiveCamera(60, 16 / 9, 0.1, 1000);
    c.position.set(0, 2, 10); c.lookAt(0, 2, 0); c.updateMatrixWorld(); c.updateProjectionMatrix();
    const ob = new OcclusionBuffer(128, 72);
    ob.begin(c);
    // a 10 m wide, 6 m tall wall at z = 0
    ob.addBox(new THREE.Matrix4().compose(new THREE.Vector3(0, 2, 0), new THREE.Quaternion(), new THREE.Vector3(10, 6, 0.5)), 1);
    const box = (x: number, z: number) => new THREE.Box3(new THREE.Vector3(x - 0.5, 1, z - 0.5), new THREE.Vector3(x + 0.5, 2, z + 0.5));
    expect(ob.occluded(box(0, -10))).toBe(true);
    expect(ob.occluded(box(0, 5))).toBe(false);
    expect(ob.occluded(box(25, -10))).toBe(false);
    // a box crossing the near plane is never hidden
    expect(ob.occluded(new THREE.Box3(new THREE.Vector3(-1, 0, 8), new THREE.Vector3(1, 4, 12)))).toBe(false);
    ob.enabled = false;
    expect(ob.occluded(box(0, -10))).toBe(false);
  });
});
