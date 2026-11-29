import { IDBStorage } from '../engine/index';
import type { Editor, Project, ProjectAsset } from './editor';
import { zip } from './zip';

const db = new IDBStorage('zron-editor', 'kv');
const blobs = new Map<string, Blob>();

export function assetBlob(url: string) {
  return blobs.get(url);
}

/** Imported files live in IndexedDB as blobs and are served to the engine as blob URLs. */
export async function addAssetFile(ed: Editor, file: File | Blob, name: string): Promise<ProjectAsset> {
  const url = 'assets/' + name;
  blobs.set(url, file);
  const prev = ed.assets.find((a) => a.url === url);
  if (prev) ed.assets.splice(ed.assets.indexOf(prev), 1);
  const a: ProjectAsset = { name, type: file.type || guessType(name), size: file.size, url };
  ed.assets.push(a);
  await db.setRaw(`asset:${ed.name}:${name}`, file);
  // drop the cached copy so a re-imported file is used
  ed.app.assets.unload(url);
  ed.emit('assets');
  return a;
}

function guessType(n: string) {
  if (/\.glb$/i.test(n)) return 'model/gltf-binary';
  if (/\.gltf$/i.test(n)) return 'model/gltf+json';
  if (/\.png$/i.test(n)) return 'image/png';
  if (/\.jpe?g$/i.test(n)) return 'image/jpeg';
  if (/\.hdr$/i.test(n)) return 'image/vnd.radiance';
  return 'application/octet-stream';
}

const urlCache = new Map<string, string>();
/** Engine URL resolver: project asset paths become blob URLs. */
export function resolveAsset(url: string) {
  const b = blobs.get(url);
  if (!b) return url;
  let u = urlCache.get(url);
  if (!u || (urlCache as any)[url + ':b'] !== b) {
    if (u) URL.revokeObjectURL(u);
    u = URL.createObjectURL(b);
    urlCache.set(url, u);
    (urlCache as any)[url + ':b'] = b;
  }
  return u;
}

export async function saveProject(ed: Editor) {
  const p = ed.project();
  await db.set(`project:${p.name}`, JSON.stringify({ ...p, assets: ed.assets.map(({ name, type, size, url }) => ({ name, type, size, url })) }));
  await db.set('last-project', p.name);
  ed.dirty = false;
}

export async function listProjects(): Promise<string[]> {
  return (await db.keys('project:')).map((k) => k.slice(8));
}

export async function lastProjectName() {
  return db.get('last-project');
}

export async function openProject(ed: Editor, name: string): Promise<boolean> {
  const raw = await db.get(`project:${name}`);
  if (!raw) return false;
  const p = JSON.parse(raw) as Project & { assets?: ProjectAsset[] };
  ed.assets = [];
  for (const a of p.assets ?? []) {
    const b = await db.getRaw(`asset:${name}:${a.name}`);
    if (b) {
      blobs.set(a.url, b);
      ed.assets.push(a);
    }
  }
  ed.loadProject(p);
  ed.emit('assets');
  await db.set('last-project', name);
  return true;
}

async function b64(b: Blob): Promise<string> {
  const u = new Uint8Array(await b.arrayBuffer());
  let s = '';
  for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000));
  return btoa(s);
}

/** One self-contained `.zron.json` file: scene, scripts and every imported asset (base64). */
export async function exportProject(ed: Editor): Promise<Blob> {
  const p = ed.project();
  const assets: Record<string, { type: string; data: string }> = {};
  for (const a of ed.assets) {
    const b = blobs.get(a.url);
    if (b) assets[a.name] = { type: a.type, data: await b64(b) };
  }
  return new Blob([JSON.stringify({ ...p, embedded: assets })], { type: 'application/json' });
}

export async function importProject(ed: Editor, text: string) {
  const p = JSON.parse(text);
  if (p.format !== 'zron-project') throw new Error('not a Zron project file');
  ed.name = p.name;
  ed.assets = [];
  for (const [name, a] of Object.entries<any>(p.embedded ?? {})) {
    const bytes = Uint8Array.from(atob(a.data), (c) => c.charCodeAt(0));
    await addAssetFile(ed, new Blob([bytes], { type: a.type }), name);
  }
  delete p.embedded;
  ed.loadProject(p);
  await saveProject(ed);
}

export function download(blob: Blob, name: string) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}

/**
 * One-click build: the prebuilt player (its HTML, JS and CSS, found through the site's build manifest)
 * plus project.json and the asset files, zipped as a static site that runs from any web server.
 */
export async function buildBundle(ed: Editor, onProgress: (r: number, msg: string) => void): Promise<Blob> {
  const base = new URL('../', location.href);
  const files: { name: string; data: Uint8Array }[] = [];
  const enc = new TextEncoder();
  onProgress(0.05, 'reading player manifest');
  const res = await fetch(new URL('zron-manifest.json', base));
  if (!res.ok) throw new Error('player manifest not found: builds work from the built editor (npm run build), not the dev server');
  const manifest = await res.json();
  const entry = Object.values<any>(manifest).find((m) => m.isEntry && /player\/index\.html$/.test(m.src ?? ''));
  if (!entry) throw new Error('player entry missing from manifest');
  const need = new Set<string>();
  const walk = (key: string) => {
    const m = manifest[key];
    if (!m || need.has(m.file)) return;
    need.add(m.file);
    for (const c of m.css ?? []) need.add(c);
    for (const a of m.assets ?? []) need.add(a);
    for (const i of m.imports ?? []) walk(i);
    // the WebGPU renderer is only loaded on request (createWebGPURenderer); leave its 1.5 MB out of game builds
    for (const i of m.dynamicImports ?? []) if (!/webgpu/i.test(i)) walk(i);
  };
  walk(Object.keys(manifest).find((k) => manifest[k] === entry)!);
  // the player's index.html sits in player/; its asset paths are relative (../assets/...), rewrite them to ./
  let html = await (await fetch(new URL('player/index.html', base))).text();
  html = html.replaceAll('../assets/', './assets/').replaceAll('../brand/', './brand/').replaceAll('<title>Zron Player</title>', `<title>${escapeHtml(ed.name)}</title>`);
  files.push({ name: 'index.html', data: enc.encode(html) });
  const list = [...need].filter((f) => !f.endsWith('.html'));
  let i = 0;
  for (const f of list) {
    onProgress(0.1 + (0.6 * i++) / list.length, f);
    const b = new Uint8Array(await (await fetch(new URL(f, base))).arrayBuffer());
    files.push({ name: f, data: b });
  }
  // decoders for Draco meshes and KTX2 textures, in case the project's models use them
  for (const f of ['brand/favicon.svg', 'zron-libs/draco/draco_decoder.js', 'zron-libs/draco/draco_decoder.wasm', 'zron-libs/draco/draco_wasm_wrapper.js', 'zron-libs/basis/basis_transcoder.js', 'zron-libs/basis/basis_transcoder.wasm']) {
    const r = await fetch(new URL(f, base));
    if (r.ok) files.push({ name: f, data: new Uint8Array(await r.arrayBuffer()) });
  }
  onProgress(0.75, 'project assets');
  for (const a of ed.assets) {
    const b = blobs.get(a.url);
    if (b) files.push({ name: 'game/' + a.url, data: new Uint8Array(await b.arrayBuffer()) });
  }
  const project = { ...ed.project(), assetBase: 'game/' };
  files.push({ name: 'project.json', data: enc.encode(JSON.stringify(project)) });
  files.push({ name: 'README.txt', data: enc.encode(`${ed.name}\nBuilt with Zron Engine. Upload this folder to any static host (GitHub Pages, Netlify, itch.io HTML5) or run "npx vite preview" / any web server in it.\nOpening index.html straight from disk will not work: browsers block module scripts on file:// URLs.\n`) });
  onProgress(0.9, 'zipping');
  const out = zip(files);
  onProgress(1, `${files.length} files`);
  return out;
}

function escapeHtml(s: string) {
  return s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
}
