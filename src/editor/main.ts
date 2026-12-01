import './style.css';
import * as THREE from 'three';
import { Editor } from './editor';
import { Hierarchy, Inspector, Console, ScriptPanel, ADD_ITEMS, h, menu, toast } from './panels';
import { icon } from './icons';
import { starterScene } from './starter';
import { addAssetFile, buildBundle, download, exportProject, importProject, lastProjectName, listProjects, openProject, resolveAsset, saveProject } from './project';
import { allPrefabs, instantiate, Transform, MeshRenderer, loadRecast } from '../engine/index';
import { TextToGamePanel, setKnownProjects } from './textgame';
import { TilePalette } from './tilepaint';
import { mountTools } from './tools/index';
import { TerrainTool } from './terrain-tool';
import { MaterialEditor } from './material-editor';
import { LodTool } from './lod-tool';

const ed = new Editor();
(window as any).__zronEditor = ed;

const btn = (label: string, ic: string, run: () => void, title = label, cls = '') => {
  const b = h('button', { class: 'btn ' + cls, title }, icon(ic), label);
  b.onclick = run;
  // toolbar buttons never take focus, so Space and Enter go to the game in play mode, not to the button
  b.onmousedown = (e) => e.preventDefault();
  return b;
};
const ibtn = (ic: string, run: () => void, title: string) => {
  const b = h('button', { class: 'btn icon', title }, icon(ic));
  b.onclick = run;
  b.onmousedown = (e) => e.preventDefault();
  return b;
};

// ---------------- layout ----------------
const nameIn = h('input', { value: 'Untitled' }) as HTMLInputElement;
const tMove = ibtn('move', () => ed.setTool('translate'), 'Move (W)');
const tRot = ibtn('rotate', () => ed.setTool('rotate'), 'Rotate (E)');
const tScale = ibtn('scale', () => ed.setTool('scale'), 'Scale (R)');
const tSpace = h('button', { class: 'btn', title: 'Gizmo space' }, 'World');
tSpace.onclick = () => ed.toggleSpace();
const bUndo = ibtn('undo', () => ed.undo(), 'Undo (Ctrl+Z)');
const bRedo = ibtn('redo', () => ed.redo(), 'Redo (Ctrl+Y)');
const bPlay = btn('Play', 'play', () => ed.play(), 'Play in this tab (Ctrl+P)', 'play');
const bAdd = btn('Add', 'plus', () => {
  const r = bAdd.getBoundingClientRect();
  menu(r.left, r.bottom + 4, ADD_ITEMS(ed));
});
const fileMenu = btn('Project', 'open', () => {
  const r = fileMenu.getBoundingClientRect();
  void (async () => {
    const names = await listProjects();
    menu(r.left, r.bottom + 4, [
      { label: 'New project', icon: 'new', run: () => newProject() },
      { label: 'Save (Ctrl+S)', icon: 'save', run: () => save() },
      { label: 'Export project file', icon: 'download', run: () => exportFile() },
      { label: 'Import project file', icon: 'upload', run: () => importFile() },
      ...(names.length ? ['Open from browser storage', ...names.map((n) => ({ label: n, icon: 'file', run: () => void openProject(ed, n).then(() => toast(`Opened ${n}`)) }))] : []),
    ]);
  })();
});
const bBuild = btn('Build', 'build', () => void build(), 'Build a static web bundle (.zip)', 'primary');
const bGen = btn('Text to Game', 'spark', () => tg.toggle(), 'Describe a game and get a playable project', 'gen');
const appEl = () => document.getElementById('app')!;
const togglePanel = (k: 'left' | 'right' | 'bottom') => { appEl().classList.toggle('no-' + k); localStorage.setItem('zron.panels', appEl().className); };
const bLeft = h('button', { class: 'btn icon pt', title: 'Show/hide hierarchy (Alt+1)' }, '\u25E7');
bLeft.onclick = () => togglePanel('left');
const bRight = h('button', { class: 'btn icon pt', title: 'Show/hide inspector (Alt+2)' }, '\u25E8');
bRight.onclick = () => togglePanel('right');
const bBottom = h('button', { class: 'btn icon pt', title: 'Show/hide assets and console (Alt+3)' }, '\u2B13');
bBottom.onclick = () => togglePanel('bottom');
const setTheme = (t: string) => { document.documentElement.dataset.theme = t; localStorage.setItem('zron.theme', t); };
setTheme(localStorage.getItem('zron.theme') ?? 'dark');
const bTheme = h('button', { class: 'btn icon', title: 'Light or dark theme' }, '\u25D0');
bTheme.onclick = () => setTheme(document.documentElement.dataset.theme === 'light' ? 'dark' : 'light');
const bPerf = ibtn('perf', () => ed.app.overlay.toggle(), 'Performance overlay (F3)');
const bMat = btn('Materials', 'sphere', () => matEd.toggle(), 'Material editor: node graphs, starter library, instances');
const bLod = btn('LOD', 'perf', () => lodTool.toggle(), 'LODs, batching and culling');

const top = h('div', { class: 'top' },
  h('div', { class: 'brand' }, h('img', { src: '../brand/mark.svg', alt: '' }), 'Zron', h('small', {}, 'Editor')),
  fileMenu,
  h('div', { class: 'proj' }, nameIn),
  h('div', { class: 'sep' }),
  tMove, tRot, tScale, tSpace,
  h('div', { class: 'sep' }),
  bUndo, bRedo,
  h('div', { class: 'sep' }),
  bAdd,
  h('div', { class: 'sep' }),
  bGen,
  bMat,
  bLod,
  h('div', { class: 'grow' }),
  bPlay,
  h('div', { class: 'grow' }),
  bLeft, bRight, bBottom, bTheme,
  bPerf,
  bBuild,
);

const hier = new Hierarchy(ed);
const insp = new Inspector(ed);
const con = new Console();
const scripts = new ScriptPanel(ed);
ed.log = (k, m) => con.add(k, m);

const canvas = h('canvas') as HTMLCanvasElement;
const hud = h('div', { class: 'hud' });
const view = h('div', { class: 'view' }, canvas, hud, h('div', { class: 'mode' }, 'PLAYING  (Esc to stop)'), h('div', { class: 'drop' }, 'Drop .glb / .gltf models, .png / .jpg textures or .hdr skies'));

const addBtn = h('button', { class: 'btn' }, icon('plus'), 'Add');
addBtn.onclick = (e) => { const r = (e.currentTarget as HTMLElement).getBoundingClientRect(); menu(r.left, r.bottom + 4, ADD_ITEMS(ed)); };
const left = h('div', { class: 'panel left' }, h('h3', {}, 'Hierarchy', h('span', { class: 'grow' }), addBtn), h('div', { class: 'body' }, hier.el));
const right = h('div', { class: 'panel right' }, h('h3', {}, 'Inspector'), h('div', { class: 'body' }, insp.el));

// bottom: assets / scripts / console
const assetsEl = h('div', { class: 'assets' });
const tabs = ['Assets', 'Scripts', 'Console'];
const bodies: Record<string, HTMLElement> = { Assets: assetsEl, Scripts: scripts.el, Console: con.el };
const tabBar = h('div', { class: 'tabs' });
const bottomBody = h('div', { class: 'body' });
const importBtn = h('button', { class: 'btn', style: 'height:24px;margin:0 6px 3px 0' }, icon('upload'), 'Import files');
importBtn.onclick = () => pickFiles();
let tab = 'Assets';
const showTab = (t: string) => {
  tab = t;
  tabBar.textContent = '';
  for (const n of tabs) { const el = h('div', { class: 'tab' + (n === t ? ' on' : '') }, n); el.onclick = () => showTab(n); tabBar.append(el); }
  tabBar.append(h('span', { class: 'grow' }), importBtn);
  bottomBody.textContent = '';
  bottomBody.append(bodies[t]);
  if (t === 'Scripts') scripts.render();
};
const bottom = h('div', { class: 'panel bottom' }, tabBar, bottomBody);
const tg = new TextToGamePanel(ed, () => { renderAssets(); syncToolbar(); void save(); });
const tiles = new TilePalette(ed);
const terrainTool = new TerrainTool(ed, canvas);
const matEd = new MaterialEditor(ed);
const lodTool = new LodTool(ed);
(window as any).__zronTools = { terrainTool, matEd, lodTool };
document.getElementById('app')!.append(top, left, view, right, bottom, tg.el, tiles.el, terrainTool.el, matEd.el, lodTool.el);
{ const saved = localStorage.getItem('zron.panels'); if (saved) for (const c of saved.split(' ')) if (/^no-(left|right|bottom)$/.test(c)) appEl().classList.add(c); }
showTab('Assets');

const SHAPES: [string, string, string][] = [['box', 'Cube', 'cube'], ['sphere', 'Sphere', 'sphere'], ['capsule', 'Capsule', 'sphere'], ['cylinder', 'Cylinder', 'cube'], ['plane', 'Plane', 'plane'], ['light', 'Point light', 'light'], ['sun', 'Sun', 'light'], ['camera', 'Camera', 'camera'], ['player', 'Player', 'player'], ['empty', 'Empty', 'empty']];
function renderAssets() {
  assetsEl.textContent = '';
  const tile = (name: string, kind: string, ic: string, drag: string, click: () => void) => {
    const t = h('div', { class: 'asset', draggable: 'true', title: `${name} (drag into the viewport, or click to add)` }, h('div', { class: 'th' }, icon(ic)), h('div', { class: 'an' }, name), h('div', { class: 'ak' }, kind));
    t.ondragstart = (e) => e.dataTransfer!.setData('text/zron-asset', drag);
    t.onclick = click;
    assetsEl.append(t);
  };
  for (const [k, n, ic] of SHAPES) tile(n, 'built in', ic, 'shape:' + k, () => ed.addEntity(k));
  for (const p of allPrefabs()) tile(p.name, 'prefab', 'prefab', 'prefab:' + p.name, () => placePrefab(p.name));
  for (const a of ed.assets) {
    const kind = /\.(glb|gltf)$/i.test(a.name) ? 'model' : /\.(png|jpe?g|webp)$/i.test(a.name) ? 'texture' : /\.hdr$/i.test(a.name) ? 'sky (hdr)' : 'file';
    tile(a.name, `${kind} · ${(a.size / 1024).toFixed(0)} KB`, kind === 'model' ? 'model' : kind === 'texture' ? 'image' : 'file', 'file:' + a.url, () => useAsset(a.url, a.name));
  }
}
ed.on('assets', renderAssets);

function placePrefab(name: string, at?: THREE.Vector3) {
  let e = 0;
  ed.change(() => {
    e = instantiate(ed.world, name);
    const t = ed.world.get(e, Transform);
    const p = at ?? ed.orbit.target;
    if (t) t.position = [p.x, Math.max(t.position[1], p.y), p.z];
  });
  ed.world.runPhase('late', 0);
  ed.select(e);
}

function useAsset(url: string, name: string, at?: THREE.Vector3) {
  if (/\.(glb|gltf)$/i.test(name)) ed.addModel(url, name, at);
  else if (/\.hdr$/i.test(name)) ed.change(() => { ed.app.renderer.settings.environment = resolveAsset(url); ed.app.renderer.apply(); });
  else if (/\.(png|jpe?g|webp)$/i.test(name)) {
    const e = ed.selection;
    const m = e ? ed.world.get(e, MeshRenderer) : undefined;
    if (m) ed.change(() => { m.map = url; ed.world.changed(e, MeshRenderer); });
    else toast('Select an entity with a MeshRenderer to apply a texture');
  }
}

// ---------------- viewport drop ----------------
function groundPoint(ev: DragEvent): THREE.Vector3 {
  const r = canvas.getBoundingClientRect();
  const ray = new THREE.Raycaster();
  ray.setFromCamera(new THREE.Vector2(((ev.clientX - r.left) / r.width) * 2 - 1, -((ev.clientY - r.top) / r.height) * 2 + 1), ed.cam);
  const targets = [...ed.app.sync.nodes.values()].map((n) => n.obj);
  const hit = ray.intersectObjects(targets, true)[0];
  if (hit) return hit.point;
  const p = new THREE.Vector3();
  return ray.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), p) ?? ed.orbit.target.clone();
}
view.addEventListener('dragover', (e) => { e.preventDefault(); view.classList.add('dragging'); });
view.addEventListener('dragleave', () => view.classList.remove('dragging'));
view.addEventListener('drop', async (e) => {
  e.preventDefault();
  view.classList.remove('dragging');
  if (ed.playing) return;
  const at = groundPoint(e);
  const tag = e.dataTransfer?.getData('text/zron-asset');
  if (tag) {
    const [kind, ...rest] = tag.split(':');
    const v = rest.join(':');
    if (kind === 'shape') ed.addEntity(v, at);
    else if (kind === 'prefab') placePrefab(v, at);
    else if (kind === 'file') useAsset(v, v, at);
    return;
  }
  for (const f of Array.from(e.dataTransfer?.files ?? [])) {
    const a = await addAssetFile(ed, f, f.name);
    con.add('ok', `imported ${f.name} (${(f.size / 1024).toFixed(0)} KB)`);
    useAsset(a.url, a.name, at);
  }
});

function pickFiles() {
  const inp = h('input', { type: 'file', multiple: true, accept: '.glb,.gltf,.png,.jpg,.jpeg,.webp,.hdr,.mp3,.ogg,.wav' }) as HTMLInputElement;
  inp.onchange = async () => {
    for (const f of Array.from(inp.files ?? [])) {
      await addAssetFile(ed, f, f.name);
      con.add('ok', `imported ${f.name}`);
    }
    showTab('Assets');
  };
  inp.click();
}

// ---------------- toolbar state ----------------
function syncToolbar() {
  tMove.classList.toggle('on', ed.tool === 'translate');
  tRot.classList.toggle('on', ed.tool === 'rotate');
  tScale.classList.toggle('on', ed.tool === 'scale');
  tSpace.textContent = ed.space === 'world' ? 'World' : 'Local';
  (bUndo as HTMLButtonElement).disabled = !ed.canUndo;
  (bRedo as HTMLButtonElement).disabled = !ed.canRedo;
  bPlay.classList.toggle('on', ed.playing);
  bPlay.replaceChildren(icon(ed.playing ? 'stop' : 'play'), ed.playing ? 'Stop' : 'Play');
  view.classList.toggle('playing', ed.playing);
  nameIn.value = ed.name;
}
for (const ev of ['tool', 'history', 'play', 'project', 'scene']) ed.on(ev, syncToolbar);
// play mode fills the window (localStorage zron.playMax = 'off' keeps the panels)
ed.on('play', () => appEl().classList.toggle('play-max', ed.playing && localStorage.getItem('zron.playMax') !== 'off'));
nameIn.onkeydown = (e) => { e.stopPropagation(); if (e.key === 'Enter') nameIn.blur(); };
nameIn.onchange = () => { ed.name = nameIn.value.trim() || 'Untitled'; void save(); };

// ---------------- commands ----------------
async function save() {
  await saveProject(ed);
  toast(`Saved "${ed.name}" in this browser`);
  con.add('ok', `saved ${ed.name} to IndexedDB`);
}
async function exportFile() {
  download(await exportProject(ed), `${ed.name.replace(/[^\w-]+/g, '_')}.zron.json`);
}
function importFile() {
  const inp = h('input', { type: 'file', accept: '.json' }) as HTMLInputElement;
  inp.onchange = async () => {
    const f = inp.files?.[0];
    if (!f) return;
    try { await importProject(ed, await f.text()); toast(`Imported ${ed.name}`); }
    catch (err) { con.add('e', String(err)); toast('Import failed: see Console'); }
  };
  inp.click();
}
function newProject() {
  let n = 'Untitled', i = 2;
  void listProjects().then((names) => {
    while (names.includes(n)) n = `Untitled ${i++}`;
    ed.assets = [];
    ed.loadProject({ format: 'zron-project', version: 1, name: n, scene: starterScene(), scripts: {} });
    renderAssets();
    con.add('i', `new project ${n}`);
  });
}
async function build() {
  if (ed.playing) ed.stop();
  const bar = h('i');
  const msg = h('p', {}, 'Packing the player, your scene, scripts and assets...');
  const close = h('button', { class: 'btn' }, 'Close');
  const bg = h('div', { class: 'modal-bg' }, h('div', { class: 'modal' }, h('h2', {}, 'Build for the web'), msg, h('div', { class: 'bar' }, bar), h('div', { class: 'row2' }, close)));
  close.onclick = () => bg.remove();
  document.body.append(bg);
  try {
    const zip = await buildBundle(ed, (r, m) => { bar.style.width = r * 100 + '%'; msg.textContent = m; });
    const name = `${ed.name.replace(/[^\w-]+/g, '_')}-web.zip`;
    download(zip, name);
    msg.textContent = `${name} (${(zip.size / 1024 / 1024).toFixed(2)} MB). Unzip it and upload the folder to any static host.`;
    con.add('ok', `built ${name}`);
  } catch (err) {
    msg.textContent = String((err as Error).message);
    con.add('e', `build failed: ${(err as Error).message}`);
  }
}

window.addEventListener('keydown', (e) => {
  const t = e.target as HTMLElement;
  if (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT') return;
  const mod = e.ctrlKey || e.metaKey;
  if (e.altKey && (e.code === 'Digit1' || e.code === 'Digit2' || e.code === 'Digit3')) { e.preventDefault(); togglePanel(e.code === 'Digit1' ? 'left' : e.code === 'Digit2' ? 'right' : 'bottom'); return; }
  if (e.altKey && e.code === 'KeyG') { e.preventDefault(); tg.toggle(); return; }
  if (mod && e.code === 'KeyS') { e.preventDefault(); void save(); return; }
  if (mod && e.code === 'KeyP') { e.preventDefault(); ed.play(); return; }
  if (e.code === 'Escape' && ed.playing) { ed.stop(); return; }
  if (ed.playing) return;
  if (mod && e.code === 'KeyZ') { e.preventDefault(); e.shiftKey ? ed.redo() : ed.undo(); }
  else if (mod && e.code === 'KeyY') { e.preventDefault(); ed.redo(); }
  else if (mod && e.code === 'KeyD') { e.preventDefault(); ed.duplicate(); }
  else if (e.code === 'Delete' || e.code === 'Backspace') ed.remove();
  else if (e.code === 'KeyW' && !mod) ed.setTool('translate');
  else if (e.code === 'KeyE' && !mod) ed.setTool('rotate');
  else if (e.code === 'KeyR' && !mod) ed.setTool('scale');
  else if (e.code === 'KeyF') ed.focus();
});
// leaving play mode when pointer lock is released with Esc needs a second Esc; make the first one count
document.addEventListener('pointerlockchange', () => {
  if (!document.pointerLockElement && ed.playing) hud.textContent = 'Click the view to capture the mouse, Esc to stop';
});
window.addEventListener('beforeunload', (e) => { if (ed.dirty) e.preventDefault(); });
// autosave: every 20 seconds while there are unsaved edits (never during play mode, which edits a copy)
let lastAuto = 0;
setInterval(() => {
  if (!ed.dirty || ed.playing || localStorage.getItem('zron.autosave') === 'off') return;
  void saveProject(ed).then(() => { lastAuto = Date.now(); con.add('i', `autosaved ${ed.name}`); });
}, 20000);
(window as any).__zronAutosave = () => lastAuto;

// ---------------- start ----------------
(async () => {
  await ed.init(canvas);
  ed.app.assets.resolve = resolveAsset;
  // Navigation, Particles and Animator windows (toolbar buttons after Text to Game); ?tool=nav,fx,anim opens them
  const tools = mountTools(ed, top, bGen.nextSibling);
  // ?new opens the Starter scene instead of the last project (links that should always look the same, recordings)
  const last = new URLSearchParams(location.search).has('new') ? null : await lastProjectName();
  if (!(last && (await openProject(ed, last)))) {
    ed.loadProject({ format: 'zron-project', version: 1, name: 'Starter', scene: starterScene(), scripts: {} });
  }
  renderAssets();
  syncToolbar();
  setKnownProjects(await listProjects());
  // a Game Over card's "Play again" restarts play mode
  ed.world.services.set('restart', () => { ed.stop(); ed.play(); });
  const params = new URLSearchParams(location.search);
  const genPrompt = params.get('gen');
  if (genPrompt !== null) {
    tg.toggle(true);
    if (genPrompt.trim()) await tg.generate(genPrompt.trim());
    if (params.has('play')) ed.play();
  } else if (params.has('tg')) tg.toggle(true);
  for (const t of (params.get('tool') ?? '').split(',')) {
    const p = t === 'nav' ? tools.nav : t === 'fx' ? tools.fx : t === 'anim' ? tools.anim : null;
    if (p) document.querySelector<HTMLButtonElement>(`.zt-open[title^="${t === 'nav' ? 'Navigation' : t === 'fx' ? 'Particles' : 'Animation'}"]`)?.click();
  }
  setInterval(() => {
    const p = ed.app.perf;
    const st = p.stats();
    hud.textContent = `${ed.playing ? 'play' : 'edit'}  ${st.fps.toFixed(0)} fps  ${p.calls} draws  ${(p.triangles / 1000).toFixed(1)}k tris  ${ed.world.entities.length} entities`;
  }, 500);
  con.add('ok', `Zron Editor ready (WebGL2, ${ed.app.renderer.three.capabilities.maxSamples}x MSAA available)`);
  // the navigation library is a lazy chunk; fetch it once the editor is up, so a game with chasing enemies still
  // builds and plays if the connection drops after the page loaded (an offline take showed the chunk failing)
  const warmNav = () => loadRecast().catch(() => {});
  if ('requestIdleCallback' in window) (window as any).requestIdleCallback(warmNav, { timeout: 4000 }); else setTimeout(warmNav, 2000);
  (window as any).__zronBuild = buildBundle;
  (window as any).__zron = { ready: true, editor: ed, app: ed.app, textToGame: tg, tools };
})();
