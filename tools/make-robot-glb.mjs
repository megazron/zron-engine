// Exports the built-in robot (skinned mesh, skeleton, five clips) to samples/assets/robot.glb with three's
// GLTFExporter, so the samples also exercise the real glTF loading path (AssetManager, skinning, Animator).
import { writeFileSync, mkdirSync } from 'node:fs';
import { join, dirname } from 'node:path';

// GLTFExporter reads Blobs with FileReader, which Node does not have
globalThis.FileReader = class {
  readAsArrayBuffer(b) { b.arrayBuffer().then((r) => { this.result = r; this.onload?.({ target: this }); this.onloadend?.({ target: this }); }); }
  readAsDataURL(b) { b.arrayBuffer().then((r) => { this.result = `data:${b.type || 'application/octet-stream'};base64,` + Buffer.from(r).toString('base64'); this.onload?.({ target: this }); this.onloadend?.({ target: this }); }); }
};
const { GLTFExporter } = await import('three/examples/jsm/exporters/GLTFExporter.js');
const { createRobot } = await import('../src/engine/animation/character.ts');

const root = join(dirname(new URL(import.meta.url).pathname), '..');
const robot = createRobot({ body: '#d9dee6', trim: '#2a2f38', glow: '#ffc23d', glowIntensity: 3 });
robot.root.name = 'ZronRobot';
const glb = await new GLTFExporter().parseAsync(robot.root, { binary: true, animations: robot.clips });
mkdirSync(join(root, 'samples/assets'), { recursive: true });
writeFileSync(join(root, 'samples/assets/robot.glb'), Buffer.from(glb));
console.log('wrote samples/assets/robot.glb', (glb.byteLength / 1024).toFixed(0), 'KB');
