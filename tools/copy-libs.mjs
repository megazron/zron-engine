// Copies runtime decoders (Draco, Basis/KTX2) and brand files into public/ so every page can load them.
import { cpSync, mkdirSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { createRequire } from 'node:module';

const root = join(dirname(new URL(import.meta.url).pathname), '..');
const require = createRequire(import.meta.url);
// three's package exports do not include package.json, so walk up from its main file
const three = join(dirname(require.resolve('three')), '..');
const out = join(root, 'public', 'zron-libs');
mkdirSync(out, { recursive: true });
cpSync(join(three, 'examples/jsm/libs/draco/gltf'), join(out, 'draco'), { recursive: true });
cpSync(join(three, 'examples/jsm/libs/basis'), join(out, 'basis'), { recursive: true });
cpSync(join(root, 'brand'), join(root, 'public', 'brand'), { recursive: true });
// the website's trailer, captions and posters
if (existsSync(join(root, 'site/media'))) cpSync(join(root, 'site/media'), join(root, 'public', 'media'), { recursive: true });
if (existsSync(join(root, 'samples/assets'))) cpSync(join(root, 'samples/assets'), join(root, 'public', 'samples-assets'), { recursive: true });
console.log('copied decoders and brand files to public/');
