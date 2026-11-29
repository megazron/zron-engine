#!/usr/bin/env node
// zron: the Zron Engine command line.
//   zron new <name> [--template basic]   make a project folder
//   zron dev [dir] [--port 5173]          dev server with hot reload (scripts swap in place)
//   zron build [dir] [--out dist]         static web bundle for any host
//   zron preview [dir]                     serve a finished build
//   zron gen "prompt" [--out dir]          text to game (offline): a game spec + an editor project file
import { cpSync, existsSync, mkdirSync, readFileSync, writeFileSync, readdirSync } from 'node:fs';
import { dirname, join, resolve, basename } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const here = dirname(fileURLToPath(import.meta.url));
const pkgRoot = resolve(here, '..');
const pkg = JSON.parse(readFileSync(join(pkgRoot, 'package.json'), 'utf8'));
const args = process.argv.slice(2);
const cmd = args[0];
const flag = (name, def) => {
  const i = args.indexOf('--' + name);
  return i >= 0 ? args[i + 1] : def;
};
const positional = args.slice(1).filter((a, i, all) => !a.startsWith('--') && !(i > 0 && all[i - 1].startsWith('--')));

const c = { g: (s) => `\x1b[38;2;61;250;154m${s}\x1b[0m`, b: (s) => `\x1b[38;2;43;184;255m${s}\x1b[0m`, d: (s) => `\x1b[2m${s}\x1b[0m`, r: (s) => `\x1b[31m${s}\x1b[0m` };
const banner = () => console.log(`${c.g('▰ Zron Engine')} ${c.d('v' + pkg.version)}`);

function help() {
  banner();
  console.log(`
  ${c.b('zron new')} <name>        make a new game project
  ${c.b('zron dev')} [dir]         run the dev server (hot reload)   --port 5173 --host
  ${c.b('zron build')} [dir]       build a static web bundle         --out dist --base ./
  ${c.b('zron preview')} [dir]     serve the built bundle            --port 4173
  ${c.b('zron gen')} "prompt"      text to game (offline)            --out dir --spec file
  ${c.b('zron version')}

  Docs: ${pkg.homepage}docs/
`);
}

/** Vite settings every Zron project gets: relative base (works in any sub-folder host), decoders copied in. */
function zronPlugin(root) {
  const require = createRequire(join(root, 'package.json'));
  let threeDir;
  // three's exports do not include package.json; its main file sits in build/
  try { threeDir = join(dirname(require.resolve('three')), '..'); } catch { threeDir = join(dirname(createRequire(import.meta.url).resolve('three')), '..'); }
  const libs = [
    ['draco', join(threeDir, 'examples/jsm/libs/draco/gltf')],
    ['basis', join(threeDir, 'examples/jsm/libs/basis')],
  ];
  return {
    name: 'zron',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const m = req.url && req.url.match(/\/zron-libs\/(draco|basis)\/([\w.-]+)$/);
        if (!m) return next();
        const dir = libs.find((l) => l[0] === m[1])[1];
        const f = join(dir, m[2]);
        if (!existsSync(f)) return next();
        res.setHeader('Content-Type', f.endsWith('.js') ? 'text/javascript' : 'application/wasm');
        res.end(readFileSync(f));
      });
    },
    writeBundle(opts) {
      for (const [name, dir] of libs) cpSync(dir, join(opts.dir, 'zron-libs', name), { recursive: true });
    },
  };
}

async function viteConfig(root, mode) {
  return {
    root,
    base: flag('base', './'),
    configFile: existsSync(join(root, 'vite.config.ts')) || existsSync(join(root, 'vite.config.js')) ? undefined : false,
    plugins: [zronPlugin(root)],
    server: { port: Number(flag('port', 5173)), host: args.includes('--host') },
    preview: { port: Number(flag('port', 4173)) },
    build: { outDir: flag('out', 'dist'), target: 'es2022', chunkSizeWarningLimit: 4000 },
    mode,
  };
}

async function main() {
  if (!cmd || cmd === 'help' || cmd === '--help' || cmd === '-h') return help();
  if (cmd === 'version' || cmd === '--version' || cmd === '-v') return console.log(pkg.version);
  if (cmd === 'new') {
    const name = positional[0];
    if (!name) throw new Error('usage: zron new <name>');
    const dest = resolve(name);
    if (existsSync(dest) && readdirSync(dest).length) throw new Error(`${dest} exists and is not empty`);
    const tpl = join(pkgRoot, 'templates', flag('template', 'basic'));
    if (!existsSync(tpl)) throw new Error(`no template ${flag('template')}`);
    mkdirSync(dest, { recursive: true });
    cpSync(tpl, dest, { recursive: true });
    const pj = join(dest, 'package.json');
    const p = JSON.parse(readFileSync(pj, 'utf8'));
    p.name = basename(dest).toLowerCase().replace(/[^a-z0-9-]+/g, '-');
    // a local checkout can point the new project at itself for testing the engine
    if (flag('engine')) p.dependencies['zron-engine'] = flag('engine');
    writeFileSync(pj, JSON.stringify(p, null, 2) + '\n');
    const gi = join(dest, 'gitignore');
    if (existsSync(gi)) cpSync(gi, join(dest, '.gitignore'));
    banner();
    console.log(`\n  made ${c.b(name)}\n\n  next:\n    cd ${name}\n    npm install\n    npx zron dev\n`);
    return;
  }
  if (cmd === 'gen') return gen();
  const root = resolve(positional[0] ?? '.');
  const vite = await import('vite');
  if (cmd === 'dev') {
    const server = await vite.createServer(await viteConfig(root, 'development'));
    await server.listen();
    banner();
    server.printUrls();
    console.log(c.d('  scripts hot-reload in place; edit a file and the running game keeps its state'));
    return;
  }
  if (cmd === 'build') {
    const t0 = Date.now();
    await vite.build(await viteConfig(root, 'production'));
    banner();
    console.log(`  built ${c.b(join(root, flag('out', 'dist')))} in ${((Date.now() - t0) / 1000).toFixed(1)} s. Upload that folder to any static host.`);
    return;
  }
  if (cmd === 'preview') {
    const s = await vite.preview(await viteConfig(root, 'production'));
    banner();
    s.printUrls();
    return;
  }
  help();
  process.exitCode = 1;
}

/** Text to game. Loads the generator from the engine's TypeScript source through Vite (no build step needed). */
async function gen() {
  const prompt = positional.join(' ').trim();
  const specFile = flag('spec');
  if (!prompt && !specFile) throw new Error('usage: zron gen "a fox collects berries in a misty forest" [--out dir] [--spec file.json]');
  const vite = await import('vite');
  const server = await vite.createServer({ root: pkgRoot, configFile: false, logLevel: 'error', server: { middlewareMode: true, hmr: false, watch: null }, appType: 'custom', optimizeDeps: { noDiscovery: true, include: [] } });
  try {
    const G = await server.ssrLoadModule(join(pkgRoot, 'src/engine/game/index.ts'));
    let spec, notes = [], repairs = [];
    if (specFile) {
      const v = G.validateSpec(JSON.parse(readFileSync(resolve(specFile), 'utf8')));
      spec = v.spec; repairs = v.repairs;
    } else {
      const r = G.generateOffline(prompt);
      spec = r.spec; notes = r.notes; repairs = r.repairs;
    }
    const p = G.buildProject(spec);
    const slug = p.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'game';
    const out = resolve(flag('out', slug));
    mkdirSync(out, { recursive: true });
    const { repairs: _r, ...project } = p;
    writeFileSync(join(out, 'game.spec.json'), JSON.stringify(p.spec, null, 2) + '\n');
    writeFileSync(join(out, slug + '.zron.json'), JSON.stringify(project) + '\n');
    banner();
    console.log(`\n  ${c.g(p.name)}  ${c.d(G.objectiveText(p.spec))}`);
    for (const n of notes) console.log(c.d('  - ' + n));
    for (const n of [...repairs, ...p.repairs]) console.log(c.d('  ~ repaired: ' + n));
    console.log(`\n  wrote ${c.b(join(out, 'game.spec.json'))}\n        ${c.b(join(out, slug + '.zron.json'))} (${p.scene.entities.length} entities)`);
    console.log(`\n  open the editor (${pkg.homepage}editor/), Project > Import project file, pick the .zron.json, press Play.\n`);
  } finally {
    await server.close();
  }
}

main().catch((e) => {
  console.error(c.r('zron: ') + e.message);
  process.exit(1);
});
