import * as THREE from 'three';
import type { World } from '../ecs/world';
import { NavAgent } from './components';
import type { NavSystem } from './system';

/**
 * Debug drawing for navigation: the baked mesh (filled + edges), off-mesh links as arcs, agent paths
 * (the corners Detour is steering through) and targets. Add `group` to a scene; call `update` each frame.
 */
export class NavDebug {
  readonly group = new THREE.Group();
  private fill: THREE.Mesh;
  private edges: THREE.LineSegments;
  private links: THREE.LineSegments;
  private paths: THREE.LineSegments;
  private version = -1;
  showMesh = true;
  showPaths = true;

  constructor() {
    this.group.name = 'nav-debug';
    this.fill = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial({ color: 0x3dfa9a, transparent: true, opacity: 0.18, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }));
    this.edges = new THREE.LineSegments(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: 0x3dfa9a, transparent: true, opacity: 0.55, depthWrite: false }));
    this.links = new THREE.LineSegments(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: 0xffc23d, depthWrite: false }));
    this.paths = new THREE.LineSegments(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: 0x2bb8ff, depthWrite: false, depthTest: false }));
    for (const o of [this.fill, this.edges, this.links, this.paths]) { o.frustumCulled = false; o.renderOrder = 20; this.group.add(o); }
  }

  /** Rebuilds the mesh drawing after a bake or carve, and the paths every call. */
  update(nav: NavSystem, world: World) {
    if (nav.version !== this.version) {
      this.version = nav.version;
      const { positions, indices } = nav.mesh.debugTriangles();
      // lift a little so it does not z-fight with the floor
      const lifted = positions.map((v, i) => (i % 3 === 1 ? v + 0.03 : v));
      const g = this.fill.geometry;
      g.setAttribute('position', new THREE.Float32BufferAttribute(lifted, 3));
      g.setIndex(indices);
      g.computeBoundingSphere();
      const e: number[] = [];
      for (let i = 0; i < indices.length; i += 3)
        for (const [a, b] of [[0, 1], [1, 2], [2, 0]]) {
          const ia = indices[i + a] * 3, ib = indices[i + b] * 3;
          e.push(lifted[ia], lifted[ia + 1] + 0.005, lifted[ia + 2], lifted[ib], lifted[ib + 1] + 0.005, lifted[ib + 2]);
        }
      this.edges.geometry.setAttribute('position', new THREE.Float32BufferAttribute(e, 3));
      const l: number[] = [];
      for (const k of nav.mesh.links) {
        const h = Math.max(0.3, k.jumpHeight ?? 0.5);
        let prev = k.start;
        for (let s = 1; s <= 12; s++) {
          const u = s / 12;
          const p: [number, number, number] = [k.start[0] + (k.end[0] - k.start[0]) * u, k.start[1] + (k.end[1] - k.start[1]) * u + Math.sin(Math.PI * u) * h, k.start[2] + (k.end[2] - k.start[2]) * u];
          l.push(...prev, ...p);
          prev = p;
        }
      }
      this.links.geometry.setAttribute('position', new THREE.Float32BufferAttribute(l, 3));
    }
    this.fill.visible = this.edges.visible = this.links.visible = this.showMesh;
    const p: number[] = [];
    if (this.showPaths)
      for (const e of world.query([NavAgent])) {
        const ag = nav.agent(e);
        if (!ag) continue;
        const a = ag.position();
        let prev = [a.x, a.y + 0.1, a.z];
        for (const c of ag.corners()) {
          const n = [c.x, c.y + 0.1, c.z];
          p.push(...prev, ...n);
          prev = n;
        }
      }
    this.paths.geometry.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
    this.paths.visible = this.showPaths;
  }

  dispose() {
    for (const o of [this.fill, this.edges, this.links, this.paths]) { o.geometry.dispose(); (o.material as THREE.Material).dispose(); }
    this.group.removeFromParent();
  }
}
