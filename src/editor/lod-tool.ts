// The LOD and culling panel: what the selected object's LOD levels cost, which level shows now, one-click LODs,
// batching of every copy of the selected mesh, occlusion culling, and the scene's instancing counters.
import './tools-b.css';
import { h, toast } from './panels';
import type { Editor } from './editor';
import * as Z from '../engine/index';

export class LodTool {
  readonly el = h('div', { class: 'zb', id: 'zron-lod-tool', style: 'top:64px;right:656px;width:280px' });
  private open = false;
  private body = h('div', {});

  constructor(private ed: Editor) {
    const close = h('button', { class: 'btn icon', title: 'Close' }, '×');
    close.onclick = () => this.toggle(false);
    this.el.append(h('h3', {}, 'LOD and culling', h('span', { class: 'grow' }), close), this.body);
    for (const ev of ['select', 'scene']) ed.on(ev, () => this.open && this.draw());
    setInterval(() => this.open && this.live(), 300);
  }

  toggle(on = !this.open) {
    this.open = on;
    this.el.classList.toggle('on', on);
    if (on) this.draw();
  }

  private sameMesh(e: Z.Entity): Z.Entity[] {
    const w = this.ed.world, m = w.get(e, Z.MeshRenderer);
    if (!m) return [];
    const key = (x: any) => JSON.stringify([x.shape, x.model, x.color, x.metalness, x.roughness, x.emissive, x.map, x.uvScale]);
    const k = key(m);
    return [...w.query([Z.Transform, Z.MeshRenderer])].filter((q) => key(w.get(q, Z.MeshRenderer)) === k);
  }

  private settings(create: boolean) {
    for (const e of this.ed.world.query([Z.CullingSettings])) return this.ed.world.get(e, Z.CullingSettings)!;
    if (!create) return null;
    let s: ReturnType<typeof Z.CullingSettings.create> | null = null;
    this.ed.change(() => { const e = this.ed.world.create('Culling'); s = this.ed.world.add(e, Z.CullingSettings); });
    return s;
  }

  draw() {
    const w = this.ed.world, e = this.ed.selection;
    const rows: Node[] = [];
    const lod = this.ed.app.lod;
    if (e && w.has(e, Z.MeshRenderer)) {
      const name = w.name(e);
      const has = w.has(e, Z.LODGroup), bat = w.has(e, Z.Batched);
      const addL = h('button', { class: 'btn' + (has ? ' on' : '') }, has ? 'Remove LODs' : 'Generate LODs');
      addL.onclick = () => this.ed.change(() => { if (has) w.remove(e, Z.LODGroup); else w.add(e, Z.LODGroup); });
      const same = this.sameMesh(e);
      const addB = h('button', { class: 'btn' + (bat ? ' on' : '') }, bat ? 'Unbatch copies' : `Batch ${same.length} copies`);
      addB.onclick = () => this.ed.change(() => {
        for (const q of same) { if (bat) w.remove(q, Z.Batched); else if (!w.has(q, Z.Batched)) w.add(q, Z.Batched); }
        toast(bat ? 'Unbatched' : `${same.length} objects now draw as instances`);
      });
      rows.push(h('h4', {}, name), h('div', { class: 'row' }, addL, addB), h('div', { class: 'info', id: 'zlod-sel' }));
    } else rows.push(h('p', { class: 'hint' }, 'Select an object with a Mesh Renderer to give it LODs or batch its copies.'));
    const force = h('select', {}, ...['auto', 'L0', 'L1', 'L2', 'L3'].map((n, i) => h('option', { value: String(i - 1), selected: lod.forceLevel === i - 1 ? 'selected' : undefined }, n))) as HTMLSelectElement;
    force.onchange = () => { lod.forceLevel = Number(force.value); };
    const cs = this.settings(false);
    const occ = h('input', { type: 'checkbox' }) as HTMLInputElement;
    occ.checked = !!cs?.occlusion;
    occ.onchange = () => { const s = this.settings(true); if (s) this.ed.change(() => { s.occlusion = occ.checked; }); };
    const perf = h('button', { class: 'btn' }, 'Profiler overlay');
    perf.onclick = () => this.ed.app.overlay.toggle();
    rows.push(h('h4', {}, 'Scene'), h('div', { class: 'row' }, 'Show level', force, h('label', {}, occ, ' occlusion culling')), h('div', { class: 'row' }, perf), h('div', { class: 'info', id: 'zlod-scene' }),
      h('p', { class: 'hint' }, 'LODs are made with meshoptimizer when the component is added. Batched copies are drawn as GPU instances in cells that are culled by view, distance and (optionally) occlusion.'));
    this.body.replaceChildren(...rows);
    this.live();
  }

  private live() {
    const lod = this.ed.app.lod, e = this.ed.selection;
    const sel = this.el.querySelector('#zlod-sel');
    if (sel && e) {
      const i = lod.info(e), b = lod.batchInfo(e);
      const lines: string[] = [];
      if (i) lines.push(`levels ${i.triangles.map((t, k) => `L${k} ${t}`).join('  ')} tris`, `now L${i.current >= i.levels ? '- (hidden)' : i.current}  screen ${(i.screenSize * 100).toFixed(1)} %`);
      if (b) for (const f of b.fields) lines.push(`batch of ${b.members}: cells ${f.visibleCells}/${f.cells}  draws ${f.draws}  per level ${f.perLevel.join('/')}`);
      if (!lines.length) lines.push(this.ed.world.has(e, Z.LODGroup) ? 'building LODs...' : 'no LODs, not batched');
      sel.textContent = lines.join('\n');
    }
    const sc = this.el.querySelector('#zlod-scene');
    if (sc) {
      const s = lod.stats;
      sc.textContent = `LOD groups ${s.groups}  L0-3 ${s.perLevel.join('/')}  hidden ${s.culled}\nfields ${s.fields}  cells ${s.visibleCells}/${s.cells}  draws ${s.draws}\ninstances ${s.instances}  submitted tris ${(s.triangles / 1e6).toFixed(2)} M` +
        (lod.occlusionEnabled ? `\nocclusion ${lod.occlusion.hidden}/${lod.occlusion.tests} hidden, ${s.occlusionMs.toFixed(2)} ms` : '');
    }
  }
}
