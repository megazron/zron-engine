import * as THREE from 'three';
import { h, toast } from '../panels';
import type { Editor } from '../editor';
import * as Z from '../../engine/index';
import { FloatWindow, num, check, btn, row, section } from './ui';

/**
 * Navigation window: navmesh settings and bake, debug drawing in the editor view, a path tester (click
 * two points in the view), quick-add buttons for agents, obstacles, jump links and a patrolling enemy,
 * and live agent readouts while playing.
 */
export class NavPanel {
  readonly win: FloatWindow;
  private debug = new Z.NavDebug();
  private raf = 0;
  private picking: 'a' | 'b' | null = null;
  private a: THREE.Vector3 | null = null;
  private b: THREE.Vector3 | null = null;
  private testLine = new THREE.Line(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: 0xffc23d, depthTest: false }));
  private marks = new THREE.Group();
  private info = h('div', { class: 'zt-stat' });
  private liveEl = h('div', { class: 'zt-stat' });
  private mine = false;
  private showOn = true;

  constructor(private ed: Editor) {
    this.win = new FloatWindow('nav', 'Navigation', { x: 260, y: 64, w: 330, h: Math.min(640, innerHeight - 90) });
    this.testLine.renderOrder = 30;
    this.testLine.frustumCulled = false;
    this.debug.group.add(this.testLine, this.marks);
    for (const ev of ['select', 'history', 'play', 'project']) ed.on(ev, () => this.render());
    ed.on('scene', () => { if (!this.mine) this.render(); });
    ed.app.world.on('nav:baked', () => this.render());
    this.win.onClose = () => { cancelAnimationFrame(this.raf); this.debug.group.removeFromParent(); this.picking = null; };
    // path tester: clicks in the view while picking set the two ends
    ed.app.renderer.canvas.addEventListener('pointerdown', (e) => this.pick(e), true);
  }

  toggle(on?: boolean) {
    const o = this.win.toggle(on);
    cancelAnimationFrame(this.raf);
    if (o) {
      this.render();
      const tick = () => {
        this.raf = requestAnimationFrame(tick);
        this.ed.app.renderer.scene.add(this.debug.group);
        this.debug.group.visible = this.showOn;
        if (this.showOn) this.debug.update(this.ed.app.nav, this.ed.world);
        this.updateLive();
      };
      tick();
    }
    return o;
  }

  private surface(): Z.Entity | 0 {
    return this.ed.world.query([Z.NavMeshSurface]).entities[0] ?? 0;
  }

  private commit = () => {
    if (!this.ed.playing) this.ed.endChange();
    this.mine = true;
    this.ed.emit('scene');
    this.mine = false;
  };

  render() {
    if (!this.win.open) return;
    const b = this.win.body;
    b.textContent = '';
    const s = this.surface();
    const nav = this.ed.app.nav;
    if (!s) {
      b.append(h('div', { class: 'zt-empty' }, 'No navmesh surface in this scene yet.', h('br'), h('br'),
        btn('Add navmesh surface', () => { this.ed.change(() => { const e = this.ed.world.create('Navigation'); this.ed.world.add(e, Z.Transform); this.ed.world.add(e, Z.NavMeshSurface); }); }, 'primary'),
        h('div', { class: 'zt-note', style: 'margin-top:10px' }, 'The navmesh is baked from static colliders (fixed bodies and colliders without a body). Moving bodies, triggers, agents and anything tagged nav-ignore are left out.')));
    } else {
      const c = this.ed.world.get(s, Z.NavMeshSurface)!;
      const f = (label: string, k: keyof typeof c, o: { min?: number; max?: number; step?: number; int?: boolean } = {}) =>
        row(label, num(() => c[k] as number, (v) => { if (!this.ed.playing) this.ed.beginChange(); (c as any)[k] = v; }, { ...o, onCommit: this.commit }));
      const r = nav.lastBake;
      b.append(
        h('div', { class: 'zt-ctl', style: 'margin-bottom:6px;flex-wrap:wrap' },
          btn('Bake', () => void this.bake(), 'primary'),
          btn(this.showOn ? 'Hide mesh' : 'Show mesh', () => { this.showOn = !this.showOn; this.render(); }),
          btn(this.picking ? 'Click start, then end…' : 'Test a path', () => { this.picking = 'a'; this.a = this.b = null; this.render(); toast('Click the start point in the view'); }, this.picking ? 'on' : '')),
        this.info,
        section('nav-agent', 'Agent size',
          f('radius m', 'agentRadius', { min: 0.05, step: 0.05 }),
          f('height m', 'agentHeight', { min: 0.2, step: 0.1 }),
          f('step height m', 'maxClimb', { min: 0, step: 0.05 }),
          f('max slope °', 'maxSlope', { min: 0, max: 89, step: 1 }),
        ),
        section('nav-voxel', 'Voxels and tiles',
          f('cell size m', 'cellSize', { min: 0.05, max: 1, step: 0.05 }),
          f('cell height m', 'cellHeight', { min: 0.02, max: 1, step: 0.02 }),
          f('tile (cells)', 'tileSize', { min: 16, max: 256, int: true, step: 8 }),
          row('meshes too', check(() => c.includeMeshes, (v) => this.ed.change(() => (c.includeMeshes = v)))),
          row('bake on play', check(() => c.autoBake, (v) => this.ed.change(() => (c.autoBake = v)))),
          row('draw in play', check(() => c.showDebug, (v) => this.ed.change(() => (c.showDebug = v)))),
        ),
      );
      this.info.innerHTML = r ? (r.ok ? `baked <b>${r.polygons}</b> polygons in <b>${r.tiles}</b> tiles from ${r.triangles} triangles, ${r.ms.toFixed(0)} ms` : `<span style="color:#ff6b3d">${r.error}</span>`) : 'not baked yet';
    }
    b.append(
      section('nav-add', 'Add',
        h('div', { class: 'zt-ctl', style: 'flex-wrap:wrap' },
          btn('Agent', () => this.add('agent')),
          btn('Patrolling enemy', () => this.add('enemy')),
          btn('Obstacle (carves)', () => this.add('obstacle')),
          btn('Jump link', () => this.add('link'))),
        h('div', { class: 'zt-note' }, 'Agents steer with Detour crowd avoidance. A NavBrain on an agent gives it patrol, wander, chase, flee or guard. Links let agents jump gaps and drops; obstacles cut holes that move with them.')),
      section('nav-live', 'Live (play mode)', this.liveEl),
    );
    this.selectionUI(b);
  }

  /** Extra controls for the selected entity's nav components. */
  private selectionUI(b: HTMLElement) {
    const e = this.ed.selection;
    if (!e) return;
    const w = this.ed.world;
    const brain = w.get(e, Z.NavBrain);
    if (brain) {
      const wps = (Array.isArray(brain.waypoints) ? brain.waypoints : []) as unknown[];
      b.append(section('nav-brain', `Waypoints of ${w.name(e)}`,
        h('div', { class: 'zt-note' }, `${wps.length} waypoint${wps.length === 1 ? '' : 's'} (${brain.loop}).`),
        h('div', { class: 'zt-ctl', style: 'flex-wrap:wrap' },
          btn('Add here (view target)', () => this.ed.change(() => { const p = this.ed.orbit.target; brain.waypoints = [...wps, [round(p.x), round(p.y), round(p.z)]]; })),
          btn('Add at entity', () => this.ed.change(() => { const t = w.get(e, Z.Transform)!; brain.waypoints = [...wps, [...t.position]]; })),
          btn('Clear', () => this.ed.change(() => (brain.waypoints = [])), 'danger'))));
    }
  }

  private async bake() {
    const r = await this.ed.app.nav.bake(this.ed.world);
    if (r.ok) toast(`Navmesh baked: ${r.polygons} polygons, ${r.ms.toFixed(0)} ms`);
    else toast(`Bake failed: ${r.error}`);
    this.render();
  }

  private pick(e: PointerEvent) {
    if (!this.picking || !this.win.open || e.button !== 0) return;
    e.stopPropagation();
    e.preventDefault();
    const canvas = this.ed.app.renderer.canvas;
    const r = canvas.getBoundingClientRect();
    const ray = new THREE.Raycaster();
    ray.setFromCamera(new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1), this.ed.cam);
    const targets = [...this.ed.app.sync.nodes.values()].map((n) => n.obj);
    const hit = ray.intersectObjects(targets, true)[0];
    const p = hit?.point ?? ray.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), new THREE.Vector3());
    if (!p) return;
    const nav = this.ed.app.nav;
    const snapped = nav.closest([p.x, p.y, p.z]);
    const q = snapped ? new THREE.Vector3(...snapped) : p.clone();
    if (this.picking === 'a') { this.a = q; this.picking = 'b'; toast('Now click the end point'); }
    else { this.b = q; this.picking = null; this.showPath(); }
    this.drawMarks();
    this.render();
  }

  private drawMarks() {
    this.marks.clear();
    for (const [p, c] of [[this.a, 0x3dfa9a], [this.b, 0xff6b3d]] as const) {
      if (!p) continue;
      const m = new THREE.Mesh(new THREE.SphereGeometry(0.18, 12, 8), new THREE.MeshBasicMaterial({ color: c, depthTest: false }));
      m.position.copy(p);
      m.renderOrder = 31;
      this.marks.add(m);
    }
  }

  private showPath() {
    const nav = this.ed.app.nav;
    if (!this.a || !this.b) return;
    if (!nav.ready) { toast('Bake the navmesh first'); return; }
    const p = nav.path(this.a.toArray(), this.b.toArray());
    if (!p) { this.testLine.geometry.setFromPoints([]); toast('No path between those points'); return; }
    const pts = p.map((q) => new THREE.Vector3(q[0], q[1] + 0.12, q[2]));
    this.testLine.geometry.setFromPoints(pts);
    let len = 0;
    for (let i = 1; i < pts.length; i++) len += pts[i].distanceTo(pts[i - 1]);
    toast(`Path: ${len.toFixed(1)} m, ${pts.length} corners`);
  }

  private updateLive() {
    if (!this.ed.playing) { this.liveEl.textContent = 'Press Play to watch agents.'; return; }
    const w = this.ed.world;
    const lines: string[] = [];
    for (const e of w.query([Z.NavAgent])) {
      const brain = w.get(e, Z.NavBrain);
      const ag = this.ed.app.nav.agent(e);
      const v = ag?.velocity();
      lines.push(`${w.name(e)}: ${brain?.mode || (w.get(e, Z.NavAgent)!.hasTarget ? 'moving' : 'idle')}${v ? `, ${Math.hypot(v.x, v.z).toFixed(1)} m/s` : ''}`);
    }
    this.liveEl.textContent = lines.length ? lines.slice(0, 12).join('\n') : 'No agents.';
    this.liveEl.style.whiteSpace = 'pre';
  }

  private add(kind: 'agent' | 'enemy' | 'obstacle' | 'link') {
    const w = this.ed.world;
    const p = this.ed.orbit.target;
    let e = 0 as Z.Entity;
    this.ed.change(() => {
      if (kind === 'link') {
        e = w.create('Jump link');
        w.add(e, Z.Transform, { position: [round(p.x), round(p.y), round(p.z)] });
        w.add(e, Z.NavLink, { start: [0, 0, 0], end: [0, 0, 3] });
        return;
      }
      e = w.create(kind === 'obstacle' ? 'Obstacle' : kind === 'enemy' ? 'Enemy' : 'Agent');
      w.add(e, Z.Transform, { position: [round(p.x), kind === 'obstacle' ? 0.5 : 0, round(p.z)], scale: kind === 'obstacle' ? [1.5, 1, 1.5] : [1, 1, 1] });
      if (kind === 'obstacle') {
        w.add(e, Z.MeshRenderer, { shape: 'box', color: '#ffc23d' });
        w.add(e, Z.NavObstacle, { shape: 'box' });
        return;
      }
      const body = w.create('Body', e);
      w.add(body, Z.Transform, { position: [0, 0.9, 0], scale: [0.8, 0.9, 0.8] });
      w.add(body, Z.MeshRenderer, { shape: 'capsule', color: kind === 'enemy' ? '#ff6b3d' : '#2bb8ff' });
      w.add(e, Z.NavAgent, { speed: kind === 'enemy' ? 3 : 3.5 });
      if (kind === 'enemy') {
        w.tag(e, 'enemy');
        w.add(e, Z.NavBrain, { behaviour: 'chase', waypoints: [[round(p.x - 4), 0, round(p.z)], [round(p.x + 4), 0, round(p.z)]], loop: 'pingpong' });
      } else w.add(e, Z.NavBrain, { behaviour: 'wander', range: 6 });
    });
    this.ed.select(e);
  }
}

const round = (v: number) => Math.round(v * 10) / 10;
