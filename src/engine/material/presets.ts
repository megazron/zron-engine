/**
 * The starter material library: graphs built from the same nodes anyone can use in the material editor.
 * Open one in the editor to see how it works, or duplicate it as a starting point.
 */
import type { MaterialGraph, GraphNode, GraphLink } from './graph';

type NodeSpec = [id: string, type: string, x: number, y: number, params?: Record<string, unknown>, inputs?: Record<string, number | number[]>];

/** Builds a graph from compact node specs and "from.out > to.in" link strings. */
export function materialGraph(name: string, nodes: NodeSpec[], links: string[]): MaterialGraph {
  const ns: GraphNode[] = nodes.map(([id, type, x, y, params, inputs]) => ({ id, type, x, y, ...(params ? { params } : {}), ...(inputs ? { inputs } : {}) }));
  const ls: GraphLink[] = links.map((s) => {
    const [a, b] = s.split('>').map((t) => t.trim());
    const [from, out] = a.split('.');
    const [to, inp] = b.split('.');
    return { from, out, to, in: inp };
  });
  return { format: 'zron-material', version: 1, name, nodes: ns, links: ls };
}

export const MATERIAL_PRESETS: Record<string, MaterialGraph> = {
  'Stylised water': materialGraph('Stylised water', [
    ['t', 'time', 0, 0, { speed: 0.6 }],
    ['pos', 'position', 0, 120],
    ['toff', 'combine', 200, 0],
    ['pp', 'add', 200, 120],
    ['n1', 'fbm', 400, 0, { octaves: 4 }, { scale: 3 }],
    ['nrm', 'normalFromHeight', 600, 0, {}, { strength: 2.5 }],
    ['fr', 'fresnel', 400, 160, {}, { power: 4 }],
    ['deep', 'param', 400, 280, { name: 'deep', kind: 'color', value: '#0b3f5c' }],
    ['shallow', 'param', 400, 380, { name: 'shallow', kind: 'color', value: '#2fc3b5' }],
    ['mix', 'lerp', 640, 300],
    ['foam', 'smoothstep', 640, 160, {}, { edge0: 0.62, edge1: 0.7 }],
    ['col', 'lerp', 820, 260, {}, { b: [0.9, 0.97, 1] }],
    ['wav', 'noise', 200, 420, {}, { scale: 0.35 }],
    ['wy', 'multiply', 400, 520, {}, { b: 0.18 }],
    ['wv', 'combine', 600, 520],
    ['out', 'pbrOutput', 1040, 160, { transparent: true }, { roughness: 0.06, metallic: 0, alpha: 0.88 }],
  ], ['t.t > toff.x', 't.t > toff.z', 'pos.world > pp.a', 'toff.xyz > pp.b', 'pp.out > n1.pos', 'n1.out > nrm.height', 'deep.out > mix.a', 'shallow.out > mix.b', 'fr.out > mix.t',
    'n1.out > foam.x', 'mix.out > col.a', 'foam.out > col.t', 'col.out > out.baseColor', 'nrm.normal > out.normal',
    'pp.out > wav.pos', 'wav.out > wy.a', 'wy.out > wv.y', 'wv.xyz > out.vertexOffset']),

  Lava: materialGraph('Lava', [
    ['t', 'time', 0, 0, { speed: 0.08 }],
    ['pos', 'position', 0, 120],
    ['off', 'combine', 200, 0],
    ['p', 'add', 380, 60],
    ['n', 'fbm', 560, 60, { octaves: 6 }, { scale: 1.6 }],
    ['cells', 'voronoi', 560, 220, {}, { scale: 2.2 }],
    ['crust', 'smoothstep', 760, 220, {}, { edge0: 0.02, edge1: 0.16 }],
    ['heat', 'multiply', 940, 120],
    ['ramp', 'ramp', 1120, 60, { stops: [[0, '#0a0503'], [0.35, '#5a0d04'], [0.6, '#e0400a'], [0.85, '#ffb020'], [1, '#fff3c0']] }],
    ['glow', 'param', 1120, 220, { name: 'glow', kind: 'float', value: 6, min: 0, max: 20 }],
    ['em', 'multiply', 1300, 160],
    ['rough', 'remap', 1120, 320, {}, { outMin: 0.35, outMax: 0.95 }],
    ['out', 'pbrOutput', 1500, 100, {}, { metallic: 0 }],
  ], ['t.t > off.x', 't.t > off.z', 'pos.world > p.a', 'off.xyz > p.b', 'p.out > n.pos', 'p.out > cells.pos', 'cells.edge > crust.x', 'n.out > heat.a', 'crust.out > heat.b',
    'heat.out > ramp.t', 'ramp.rgb > out.baseColor', 'ramp.rgb > em.a', 'glow.out > em.b', 'em.out > out.emissive', 'crust.out > rough.x', 'rough.out > out.roughness']),

  Glass: materialGraph('Glass', [
    ['fr', 'fresnel', 0, 0, {}, { power: 3 }],
    ['a', 'remap', 220, 0, {}, { outMin: 0.12, outMax: 0.95 }],
    ['tint', 'param', 0, 140, { name: 'tint', kind: 'color', value: '#bfe9ff' }],
    ['rim', 'multiply', 220, 140],
    ['em', 'multiply', 420, 140, {}, { b: 0.25 }],
    ['out', 'pbrOutput', 640, 0, { transparent: true, doubleSided: false }, { metallic: 0.1, roughness: 0.04 }],
  ], ['fr.out > a.x', 'a.out > out.alpha', 'tint.out > out.baseColor', 'tint.out > rim.a', 'fr.out > rim.b', 'rim.out > em.a', 'em.out > out.emissive']),

  Foliage: materialGraph('Foliage', [
    ['uv', 'uv', 0, 0],
    ['pos', 'position', 0, 120],
    ['ramp', 'ramp', 240, 0, { stops: [[0, '#1f3d17'], [0.6, '#4f8a2e'], [1, '#a6d05a']] }],
    ['tip', 'param', 240, 140, { name: 'tint', kind: 'color', value: '#ffffff' }],
    ['col', 'multiply', 460, 40],
    ['cells', 'voronoi', 240, 260, {}, { scale: 6 }],
    ['clip', 'step', 460, 260, {}, { edge: 0.08 }],
    ['t', 'time', 0, 360, { speed: 1.6 }],
    ['ph', 'add', 200, 380],
    ['s', 'sin', 380, 380],
    ['amp', 'multiply', 560, 380],
    ['sway', 'param', 380, 480, { name: 'sway', kind: 'float', value: 0.08, min: 0, max: 0.5 }],
    ['amp2', 'multiply', 720, 420],
    ['off', 'combine', 900, 420],
    ['out', 'pbrOutput', 900, 60, { doubleSided: true }, { roughness: 0.8, alphaClip: 0.5 }],
  ], ['uv.v > ramp.t', 'ramp.rgb > col.a', 'tip.out > col.b', 'col.out > out.baseColor', 'cells.edge > clip.x', 'clip.out > out.alpha', 'pos.world > cells.pos',
    't.t > ph.a', 'pos.y > ph.b', 'ph.out > s.x', 's.out > amp.a', 'uv.v > amp.b', 'amp.out > amp2.a', 'sway.out > amp2.b', 'amp2.out > off.x', 'off.xyz > out.vertexOffset']),

  Dissolve: materialGraph('Dissolve', [
    ['pos', 'position', 0, 0],
    ['n', 'fbm', 200, 0, { octaves: 4 }, { scale: 2.5 }],
    ['amt', 'param', 0, 140, { name: 'amount', kind: 'float', value: 0.45, min: 0, max: 1 }],
    ['t', 'time', 0, 240, { speed: 0.5 }],
    ['ts', 'sin', 200, 240],
    ['anim', 'remap', 380, 240, {}, { inMin: -1, inMax: 1, outMin: 0.15, outMax: 0.85 }],
    ['useAnim', 'param', 380, 360, { name: 'animate', kind: 'float', value: 1, min: 0, max: 1 }],
    ['a', 'lerp', 560, 160],
    ['edge', 'subtract', 740, 60],
    ['band', 'smoothstep', 900, 60, {}, { edge0: 0.08, edge1: 0 }],
    ['glowc', 'param', 900, 200, { name: 'edge colour', kind: 'color', value: '#3dfa9a' }],
    ['em', 'multiply', 1080, 120, {}, {}],
    ['em2', 'multiply', 1240, 120, {}, { b: 5 }],
    ['base', 'param', 900, 320, { name: 'base', kind: 'color', value: '#9aa3ad' }],
    ['out', 'pbrOutput', 1420, 40, {}, { roughness: 0.45, metallic: 0.3 }],
  ], ['pos.world > n.pos', 't.t > ts.x', 'ts.out > anim.x', 'amt.out > a.a', 'anim.out > a.b', 'useAnim.out > a.t', 'n.out > edge.a', 'a.out > edge.b',
    'edge.out > out.alpha', 'edge.out > band.x', 'band.out > em.a', 'glowc.out > em.b', 'em.out > em2.a', 'em2.out > out.emissive', 'base.out > out.baseColor']),

  Hologram: materialGraph('Hologram', [
    ['pos', 'position', 0, 0],
    ['t', 'time', 0, 120, { speed: 1 }],
    ['scan', 'multiply', 200, 0, {}, { b: 28 }],
    ['scanT', 'subtract', 380, 40],
    ['lines', 'fract', 540, 40],
    ['ls', 'smoothstep', 700, 40, {}, { edge0: 0.2, edge1: 0.9 }],
    ['fr', 'fresnel', 380, 200, {}, { power: 2 }],
    ['k', 'add', 860, 120],
    ['col', 'param', 700, 260, { name: 'colour', kind: 'color', value: '#3dfa9a' }],
    ['c2', 'multiply', 1040, 180],
    ['bright', 'multiply', 1200, 180, {}, { b: 0.85 }],
    ['fl', 'noise', 540, 360, {}, { scale: 1 }],
    ['flick', 'remap', 700, 360, {}, { inMin: -1, inMax: 1, outMin: 0.75, outMax: 1 }],
    ['a', 'multiply', 1040, 320],
    ['tc', 'combine', 380, 360],
    ['out', 'unlitOutput', 1380, 160, { transparent: true, blend: 'additive', doubleSided: true }],
  ], ['pos.y > scan.a', 'scan.out > scanT.a', 't.t > scanT.b', 'scanT.out > lines.x', 'lines.out > ls.x', 'ls.out > k.a', 'fr.out > k.b', 'col.out > c2.a', 'k.out > c2.b',
    'c2.out > bright.a', 'bright.out > out.color', 't.t > tc.x', 'tc.xyz > fl.pos', 'fl.out > flick.x', 'k.out > a.a', 'flick.out > a.b', 'a.out > out.alpha']),

  'Toon ramp': materialGraph('Toon ramp', [
    ['light', 'mainLight', 0, 0],
    ['ramp', 'ramp', 220, 0, { mode: 'steps', stops: [[0, '#2a3550'], [0.25, '#6a7fb0'], [0.6, '#ffffff']] }],
    ['base', 'param', 220, 160, { name: 'base', kind: 'color', value: '#ff8a5c' }],
    ['lit', 'multiply', 440, 60],
    ['lc', 'multiply', 620, 60],
    ['fr', 'fresnel', 440, 220, {}, { power: 5 }],
    ['rimS', 'step', 620, 220, {}, { edge: 0.55 }],
    ['rim', 'multiply', 800, 220, {}, { b: 0.6 }],
    ['sum', 'add', 980, 100],
    ['out', 'unlitOutput', 1160, 100],
  ], ['light.ndotl > ramp.t', 'ramp.rgb > lit.a', 'base.out > lit.b', 'lit.out > lc.a', 'light.color > lc.b', 'fr.out > rimS.x', 'rimS.out > rim.a', 'lc.out > sum.a', 'rim.out > sum.b', 'sum.out > out.color']),

  Painterly: materialGraph('Painterly', [
    ['light', 'mainLight', 0, 0],
    ['pos', 'position', 0, 140],
    ['n', 'fbm', 200, 140, { octaves: 3 }, { scale: 6 }],
    ['wob', 'remap', 380, 140, {}, { outMin: -0.25, outMax: 0.25 }],
    ['nl', 'add', 380, 0],
    ['ramp', 'ramp', 560, 0, { mode: 'steps', stops: [[0, '#3b2f4a'], [0.2, '#7a5a7a'], [0.45, '#d9a066'], [0.75, '#f6e0a8']] }],
    ['cells', 'voronoi', 380, 280, {}, { scale: 14 }],
    ['stroke', 'remap', 560, 280, {}, { outMin: 0.88, outMax: 1.08 }],
    ['col', 'multiply', 760, 120],
    ['out', 'unlitOutput', 940, 120],
  ], ['pos.world > n.pos', 'n.out > wob.x', 'light.ndotl > nl.a', 'wob.out > nl.b', 'nl.out > ramp.t', 'pos.world > cells.pos', 'cells.id > stroke.x', 'ramp.rgb > col.a', 'stroke.out > col.b', 'col.out > out.color']),
};

export const MATERIAL_PRESET_NAMES = Object.keys(MATERIAL_PRESETS);
