/**
 * Material graphs: a node graph (JSON) compiled to GLSL that is injected into three.js's standard PBR material
 * (lights, shadows, fog, environment all keep working) or into an unlit material. The renderer is WebGL2, so
 * the graph compiles to GLSL rather than to TSL node materials; the graph format itself does not depend on that.
 */
import * as THREE from 'three';

export type VType = 'float' | 'vec2' | 'vec3' | 'vec4';
export type PortType = VType | 'auto';

export interface PortDef {
  name: string;
  type: PortType;
  /** Constant (number or array) or a builtin: '@uv', '@pos', '@local', '@normal', '@view', '@time'. */
  default?: number | number[] | string;
}
export interface ParamDef {
  name: string;
  kind: 'number' | 'color' | 'vec2' | 'vec3' | 'enum' | 'string' | 'boolean' | 'ramp';
  default: unknown;
  options?: string[];
  min?: number;
  max?: number;
  step?: number;
}
export interface NodeDef {
  type: string;
  label: string;
  category: 'Input' | 'Texture' | 'Math' | 'Vector' | 'Noise' | 'UV' | 'Surface' | 'Color' | 'Output';
  inputs: PortDef[];
  outputs: { name: string; type: PortType }[];
  params?: ParamDef[];
  /** Only valid in the fragment stage (uses derivatives or lights). */
  fragmentOnly?: boolean;
  help?: string;
}

export interface GraphNode {
  id: string;
  type: string;
  x?: number;
  y?: number;
  params?: Record<string, unknown>;
  /** Constant values for unconnected inputs. */
  inputs?: Record<string, number | number[]>;
}
export interface GraphLink {
  from: string;
  out: string;
  to: string;
  in: string;
}
export interface MaterialGraph {
  format: 'zron-material';
  version: 1;
  name?: string;
  nodes: GraphNode[];
  links: GraphLink[];
}

const N = (type: string, label: string, category: NodeDef['category'], inputs: PortDef[], outputs: NodeDef['outputs'], extra: Partial<NodeDef> = {}): NodeDef => ({ type, label, category, inputs, outputs, ...extra });
const A = (name: string, d: PortDef['default'] = 0): PortDef => ({ name, type: 'auto', default: d });
const F = (name: string, d: PortDef['default'] = 0): PortDef => ({ name, type: 'float', default: d });
const V2 = (name: string, d: PortDef['default'] = [0, 0]): PortDef => ({ name, type: 'vec2', default: d });
const V3 = (name: string, d: PortDef['default'] = [0, 0, 0]): PortDef => ({ name, type: 'vec3', default: d });
const out = (name: string, type: PortType) => ({ name, type });

/** Every node type the compiler knows. The editor's palette is built from this list. */
export const NODE_DEFS: NodeDef[] = [
  // inputs
  N('float', 'Number', 'Input', [], [out('out', 'float')], { params: [{ name: 'value', kind: 'number', default: 1, step: 0.01 }] }),
  N('color', 'Colour', 'Input', [], [out('rgb', 'vec3')], { params: [{ name: 'value', kind: 'color', default: '#3dfa9a' }] }),
  N('vec2', 'Vector 2', 'Input', [], [out('out', 'vec2')], { params: [{ name: 'value', kind: 'vec2', default: [1, 1] }] }),
  N('vec3', 'Vector 3', 'Input', [], [out('out', 'vec3')], { params: [{ name: 'value', kind: 'vec3', default: [0, 1, 0] }] }),
  N('param', 'Parameter', 'Input', [], [out('out', 'auto')], {
    params: [
      { name: 'name', kind: 'string', default: 'tint' },
      { name: 'kind', kind: 'enum', default: 'color', options: ['float', 'color', 'vec2', 'vec3'] },
      { name: 'value', kind: 'string', default: '#ffffff' },
      { name: 'min', kind: 'number', default: 0 },
      { name: 'max', kind: 'number', default: 1 },
    ],
    help: 'A value material instances can override.',
  }),
  N('uv', 'UV', 'Input', [], [out('uv', 'vec2'), out('u', 'float'), out('v', 'float')]),
  N('position', 'Position', 'Input', [], [out('world', 'vec3'), out('local', 'vec3'), out('y', 'float')]),
  N('normal', 'Normal', 'Input', [], [out('world', 'vec3'), out('up', 'float')]),
  N('viewDir', 'View direction', 'Input', [], [out('dir', 'vec3')]),
  N('time', 'Time', 'Input', [], [out('t', 'float'), out('sin', 'float'), out('cos', 'float')], { params: [{ name: 'speed', kind: 'number', default: 1, step: 0.1 }] }),
  N('mainLight', 'Main light', 'Input', [], [out('ndotl', 'float'), out('color', 'vec3'), out('dir', 'vec3')], { fragmentOnly: true, help: 'The first directional light in the scene (for toon and painterly looks).' }),
  // textures
  N('texture', 'Texture', 'Texture', [V2('uv', '@uv')], [out('rgb', 'vec3'), out('r', 'float'), out('g', 'float'), out('b', 'float'), out('a', 'float')], {
    params: [{ name: 'src', kind: 'string', default: 'proc:checker' }, { name: 'srgb', kind: 'boolean', default: true }],
    help: 'An image URL, or a built-in: proc:checker, proc:noise, proc:cells, proc:bricks, proc:stripes.',
  }),
  N('triplanar', 'Triplanar texture', 'Texture', [V3('pos', '@pos'), V3('normal', '@normal'), F('scale', 1)], [out('rgb', 'vec3'), out('r', 'float')], { params: [{ name: 'src', kind: 'string', default: 'proc:noise' }, { name: 'srgb', kind: 'boolean', default: true }] }),
  // maths
  N('add', 'Add', 'Math', [A('a'), A('b')], [out('out', 'auto')]),
  N('subtract', 'Subtract', 'Math', [A('a'), A('b')], [out('out', 'auto')]),
  N('multiply', 'Multiply', 'Math', [A('a', 1), A('b', 1)], [out('out', 'auto')]),
  N('divide', 'Divide', 'Math', [A('a', 1), A('b', 1)], [out('out', 'auto')]),
  N('power', 'Power', 'Math', [A('a', 1), A('b', 2)], [out('out', 'auto')]),
  N('min', 'Min', 'Math', [A('a'), A('b')], [out('out', 'auto')]),
  N('max', 'Max', 'Math', [A('a'), A('b')], [out('out', 'auto')]),
  N('mod', 'Modulo', 'Math', [A('a'), A('b', 1)], [out('out', 'auto')]),
  N('step', 'Step', 'Math', [A('edge', 0.5), A('x')], [out('out', 'auto')]),
  N('lerp', 'Lerp', 'Math', [A('a'), A('b', 1), A('t', 0.5)], [out('out', 'auto')]),
  N('clamp', 'Clamp', 'Math', [A('x'), A('min', 0), A('max', 1)], [out('out', 'auto')]),
  N('smoothstep', 'Smoothstep', 'Math', [A('edge0', 0), A('edge1', 1), A('x')], [out('out', 'auto')]),
  N('remap', 'Remap', 'Math', [A('x'), A('inMin', 0), A('inMax', 1), A('outMin', 0), A('outMax', 1)], [out('out', 'auto')]),
  N('oneMinus', 'One minus', 'Math', [A('x')], [out('out', 'auto')]),
  N('abs', 'Absolute', 'Math', [A('x')], [out('out', 'auto')]),
  N('negate', 'Negate', 'Math', [A('x')], [out('out', 'auto')]),
  N('saturate', 'Saturate', 'Math', [A('x')], [out('out', 'auto')]),
  N('sin', 'Sine', 'Math', [A('x')], [out('out', 'auto')]),
  N('cos', 'Cosine', 'Math', [A('x')], [out('out', 'auto')]),
  N('fract', 'Fraction', 'Math', [A('x')], [out('out', 'auto')]),
  N('floor', 'Floor', 'Math', [A('x')], [out('out', 'auto')]),
  N('sqrt', 'Square root', 'Math', [A('x', 1)], [out('out', 'auto')]),
  // vectors
  N('dot', 'Dot', 'Vector', [V3('a'), V3('b')], [out('out', 'float')]),
  N('cross', 'Cross', 'Vector', [V3('a', [1, 0, 0]), V3('b', [0, 1, 0])], [out('out', 'vec3')]),
  N('length', 'Length', 'Vector', [A('x')], [out('out', 'float')]),
  N('distance', 'Distance', 'Vector', [A('a'), A('b')], [out('out', 'float')]),
  N('normalize', 'Normalize', 'Vector', [V3('x', [0, 1, 0])], [out('out', 'vec3')]),
  N('split', 'Split', 'Vector', [{ name: 'v', type: 'vec4', default: [0, 0, 0, 0] }], [out('x', 'float'), out('y', 'float'), out('z', 'float'), out('w', 'float'), out('xy', 'vec2'), out('xyz', 'vec3')]),
  N('combine', 'Combine', 'Vector', [F('x'), F('y'), F('z'), F('w', 1)], [out('xyz', 'vec3'), out('xy', 'vec2'), out('xyzw', 'vec4')]),
  // noise
  N('noise', 'Gradient noise', 'Noise', [V3('pos', '@pos'), F('scale', 1)], [out('out', 'float'), out('01', 'float')], { help: 'Smooth noise, about -1..1 (01 output: 0..1).' }),
  N('fbm', 'Fractal noise', 'Noise', [V3('pos', '@pos'), F('scale', 1)], [out('out', 'float')], { params: [{ name: 'octaves', kind: 'number', default: 5, min: 1, max: 8, step: 1 }], help: 'Layered noise, 0..1.' }),
  N('voronoi', 'Cells', 'Noise', [V3('pos', '@pos'), F('scale', 1)], [out('dist', 'float'), out('edge', 'float'), out('id', 'float')]),
  // uv
  N('tiling', 'Tiling and offset', 'UV', [V2('uv', '@uv'), V2('tiling', [1, 1]), V2('offset', [0, 0])], [out('uv', 'vec2')]),
  N('rotateUV', 'Rotate UV', 'UV', [V2('uv', '@uv'), V2('center', [0.5, 0.5]), F('angle', 0)], [out('uv', 'vec2')]),
  N('panner', 'Panner', 'UV', [V2('uv', '@uv'), V2('speed', [0.1, 0]), F('time', '@time')], [out('uv', 'vec2')]),
  N('polar', 'Polar', 'UV', [V2('uv', '@uv'), V2('center', [0.5, 0.5])], [out('radius', 'float'), out('angle', 'float'), out('uv', 'vec2')]),
  // surface
  N('fresnel', 'Fresnel', 'Surface', [F('power', 3), V3('normal', '@normal')], [out('out', 'float')]),
  N('normalFromHeight', 'Normal from height', 'Surface', [F('height'), F('strength', 1)], [out('normal', 'vec3')], { fragmentOnly: true, help: 'Tangent-space normal from a height value (uses screen derivatives).' }),
  N('normalMap', 'Normal map', 'Surface', [V2('uv', '@uv'), F('strength', 1)], [out('normal', 'vec3')], { params: [{ name: 'src', kind: 'string', default: 'proc:bumps' }] }),
  N('normalBlend', 'Normal blend', 'Surface', [V3('a', [0, 0, 1]), V3('b', [0, 0, 1])], [out('normal', 'vec3')]),
  N('normalStrength', 'Normal strength', 'Surface', [V3('normal', [0, 0, 1]), F('strength', 1)], [out('normal', 'vec3')]),
  // colour
  N('ramp', 'Colour ramp', 'Color', [F('t', 0.5)], [out('rgb', 'vec3')], {
    params: [{ name: 'stops', kind: 'ramp', default: [[0, '#07090f'], [1, '#3dfa9a']] }, { name: 'mode', kind: 'enum', default: 'smooth', options: ['smooth', 'steps'] }],
  }),
  N('posterize', 'Posterize', 'Color', [A('x'), F('steps', 4)], [out('out', 'auto')]),
  N('hsv', 'Hue / saturation / value', 'Color', [V3('rgb', [1, 1, 1]), F('hue', 0), F('saturation', 1), F('value', 1)], [out('rgb', 'vec3')]),
  N('luminance', 'Luminance', 'Color', [V3('rgb', [1, 1, 1])], [out('out', 'float')]),
  // outputs
  N('pbrOutput', 'PBR output', 'Output', [V3('baseColor', [0.8, 0.8, 0.8]), F('metallic', 0), F('roughness', 0.5), V3('emissive', [0, 0, 0]), V3('normal', [0, 0, 1]), F('alpha', 1), F('alphaClip', 0), V3('vertexOffset', [0, 0, 0])], [], {
    params: [{ name: 'transparent', kind: 'boolean', default: false }, { name: 'doubleSided', kind: 'boolean', default: false }, { name: 'blend', kind: 'enum', default: 'normal', options: ['normal', 'additive'] }],
  }),
  N('unlitOutput', 'Unlit output', 'Output', [V3('color', [1, 1, 1]), F('alpha', 1), F('alphaClip', 0), V3('vertexOffset', [0, 0, 0])], [], {
    params: [{ name: 'transparent', kind: 'boolean', default: false }, { name: 'doubleSided', kind: 'boolean', default: false }, { name: 'blend', kind: 'enum', default: 'normal', options: ['normal', 'additive'] }],
  }),
];
export const NODE_BY_TYPE = new Map(NODE_DEFS.map((d) => [d.type, d]));

// ---------------- GLSL library ----------------

const LIB = /* glsl */ `
float zHash31(vec3 p) { return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }
vec3 zGrad(vec3 p) {
  return normalize(vec3(zHash31(p), zHash31(p + 19.19), zHash31(p + 47.47)) * 2.0 - 1.0 + 1e-4);
}
float zNoise(vec3 p) {
  vec3 i = floor(p), f = fract(p);
  vec3 u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  float n000 = dot(zGrad(i), f), n100 = dot(zGrad(i + vec3(1, 0, 0)), f - vec3(1, 0, 0));
  float n010 = dot(zGrad(i + vec3(0, 1, 0)), f - vec3(0, 1, 0)), n110 = dot(zGrad(i + vec3(1, 1, 0)), f - vec3(1, 1, 0));
  float n001 = dot(zGrad(i + vec3(0, 0, 1)), f - vec3(0, 0, 1)), n101 = dot(zGrad(i + vec3(1, 0, 1)), f - vec3(1, 0, 1));
  float n011 = dot(zGrad(i + vec3(0, 1, 1)), f - vec3(0, 1, 1)), n111 = dot(zGrad(i + vec3(1, 1, 1)), f - vec3(1, 1, 1));
  return mix(mix(mix(n000, n100, u.x), mix(n010, n110, u.x), u.y), mix(mix(n001, n101, u.x), mix(n011, n111, u.x), u.y), u.z) * 1.5;
}
float zFbm(vec3 p, int oct) {
  float s = 0.0, a = 0.5, n = 0.0;
  for (int o = 0; o < 8; o++) { if (o >= oct) break; s += a * (zNoise(p) * 0.5 + 0.5); n += a; a *= 0.5; p = p * 2.03 + 11.7; }
  return s / n;
}
vec3 zVoronoi(vec3 p) {
  vec3 i = floor(p), f = fract(p);
  float d1 = 9.0, d2 = 9.0, id = 0.0;
  for (int z = -1; z <= 1; z++) for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
    vec3 c = vec3(float(x), float(y), float(z));
    vec3 o = vec3(zHash31(i + c), zHash31(i + c + 7.7), zHash31(i + c + 3.3));
    float d = length(c + o - f);
    if (d < d1) { d2 = d1; d1 = d; id = zHash31(i + c + 1.1); } else if (d < d2) d2 = d;
  }
  return vec3(d1, d2 - d1, id);
}
vec3 zRgb2hsv(vec3 c) {
  vec4 K = vec4(0.0, -1.0 / 3.0, 2.0 / 3.0, -1.0);
  vec4 p = mix(vec4(c.bg, K.wz), vec4(c.gb, K.xy), step(c.b, c.g));
  vec4 q = mix(vec4(p.xyw, c.r), vec4(c.r, p.yzx), step(p.x, c.r));
  float d = q.x - min(q.w, q.y);
  return vec3(abs(q.z + (q.w - q.y) / (6.0 * d + 1e-10)), d / (q.x + 1e-10), q.x);
}
vec3 zHsv2rgb(vec3 c) {
  vec3 p = abs(fract(c.xxx + vec3(1.0, 2.0 / 3.0, 1.0 / 3.0)) * 6.0 - 3.0);
  return c.z * mix(vec3(1.0), clamp(p - 1.0, 0.0, 1.0), c.y);
}
`;
const FRAG_LIB = /* glsl */ `
mat3 zTBN(vec3 N, vec3 p, vec2 uv) {
  vec3 dp1 = dFdx(p), dp2 = dFdy(p); vec2 duv1 = dFdx(uv), duv2 = dFdy(uv);
  vec3 dp2perp = cross(dp2, N), dp1perp = cross(N, dp1);
  vec3 T = dp2perp * duv1.x + dp1perp * duv2.x, B = dp2perp * duv1.y + dp1perp * duv2.y;
  float invmax = inversesqrt(max(dot(T, T), dot(B, B)) + 1e-12);
  return mat3(T * invmax, B * invmax, N);
}
vec3 zNormalFromHeight(float h, vec2 uv, float k) {
  vec2 dh = vec2(dFdx(h), dFdy(h));
  mat2 J = mat2(dFdx(uv), dFdy(uv));
  float det = J[0][0] * J[1][1] - J[0][1] * J[1][0];
  vec2 g = abs(det) < 1e-12 ? vec2(0.0) : inverse(transpose(J)) * dh;
  return normalize(vec3(-g * k * 0.02, 1.0));
}
`;

// ---------------- compiler ----------------

export interface ExposedParam {
  name: string;
  kind: 'float' | 'color' | 'vec2' | 'vec3';
  value: number | number[] | string;
  min?: number;
  max?: number;
}

export interface CompiledGraph {
  key: string;
  output: 'pbr' | 'unlit';
  vertexPars: string;
  vertexBody: string;
  fragmentPars: string;
  fragmentBody: string;
  /** Uniform name -> initial value (textures as { src, srgb }). */
  uniforms: Record<string, { kind: 'float' | 'vec2' | 'vec3' | 'color' | 'texture'; value: any }>;
  params: ExposedParam[];
  transparent: boolean;
  doubleSided: boolean;
  additive: boolean;
  usesLight: boolean;
  errors: string[];
}

const DIM: Record<VType, number> = { float: 1, vec2: 2, vec3: 3, vec4: 4 };
const TYPES: VType[] = ['float', 'vec2', 'vec3', 'vec4'];
const num = (v: number) => (Number.isFinite(v) ? (Number.isInteger(v) ? v.toFixed(1) : String(v)) : '0.0');

/** Converts an expression between GLSL types. */
export function convert(expr: string, from: VType, to: VType): string {
  if (from === to) return expr;
  const df = DIM[from], dt = DIM[to];
  if (df === 1) return `${to}(${expr})`;
  if (dt === 1) return `(${expr}).x`;
  if (dt < df) return `(${expr}).${'xyzw'.slice(0, dt)}`;
  if (df === 2 && dt === 3) return `vec3(${expr}, 0.0)`;
  if (df === 2 && dt === 4) return `vec4(${expr}, 0.0, 1.0)`;
  return `vec4(${expr}, 1.0)`; // vec3 -> vec4
}

function literal(v: number | number[] | string, t: VType): string {
  if (typeof v === 'string') {
    const c = new THREE.Color(v);
    return convert(`vec3(${num(c.r)}, ${num(c.g)}, ${num(c.b)})`, 'vec3', t);
  }
  if (Array.isArray(v)) {
    const vt = TYPES[Math.max(0, Math.min(3, v.length - 1))];
    return convert(v.length === 1 ? num(v[0]) : `${vt}(${v.map(num).join(', ')})`, vt, t);
  }
  return convert(num(v), 'float', t);
}

const safe = (s: string) => s.replace(/[^A-Za-z0-9_]/g, '_');

/** Default (empty) graph: a PBR output fed by a colour. */
export function defaultGraph(): MaterialGraph {
  return {
    format: 'zron-material', version: 1, name: 'New material',
    nodes: [
      { id: 'c', type: 'color', x: 40, y: 80, params: { value: '#7fd6a8' } },
      { id: 'out', type: 'pbrOutput', x: 360, y: 60, inputs: { roughness: 0.45 } },
    ],
    links: [{ from: 'c', out: 'rgb', to: 'out', in: 'baseColor' }],
  };
}

/** A short stable hash of a string (program cache key). */
export function graphHash(s: string) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return (h >>> 0).toString(36);
}

export function compileGraph(g: MaterialGraph): CompiledGraph {
  const errors: string[] = [];
  const nodes = new Map(g.nodes.map((n) => [n.id, n]));
  const outNode = g.nodes.find((n) => n.type === 'pbrOutput') ?? g.nodes.find((n) => n.type === 'unlitOutput');
  const res: CompiledGraph = { key: '', output: 'pbr', vertexPars: '', vertexBody: '', fragmentPars: '', fragmentBody: '', uniforms: {}, params: [], transparent: false, doubleSided: false, additive: false, usesLight: false, errors };
  if (!outNode) { errors.push('The graph needs a PBR output or an Unlit output node.'); return finish(res, g); }
  res.output = outNode.type === 'unlitOutput' ? 'unlit' : 'pbr';
  const op = outNode.params ?? {};
  res.transparent = !!op.transparent;
  res.doubleSided = !!op.doubleSided;
  res.additive = op.blend === 'additive';
  const linkTo = new Map<string, GraphLink>();
  for (const l of g.links) linkTo.set(l.to + '.' + l.in, l);

  type Stage = 'v' | 'f';
  const emitted: Record<Stage, Map<string, Map<string, { v: string; t: VType }>>> = { v: new Map(), f: new Map() };
  const body: Record<Stage, string[]> = { v: [], f: [] };
  const visiting = new Set<string>();

  const builtin = (b: string, st: Stage): { v: string; t: VType } => {
    switch (b) {
      case '@uv': return { v: st === 'v' ? 'uv' : 'vUv', t: 'vec2' };
      case '@pos': return { v: st === 'v' ? 'zWPos0' : 'zWPos', t: 'vec3' };
      case '@local': return { v: st === 'v' ? 'zObjPos' : 'zLPos', t: 'vec3' };
      case '@normal': return { v: st === 'v' ? 'zWNrm0' : 'zWN', t: 'vec3' };
      case '@view': return { v: st === 'v' ? 'normalize(cameraPosition - zWPos0)' : 'normalize(cameraPosition - zWPos)', t: 'vec3' };
      case '@time': return { v: 'zTime', t: 'float' };
    }
    return { v: '0.0', t: 'float' };
  };

  const inputOf = (n: GraphNode, p: PortDef, st: Stage): { v: string; t: VType } => {
    const l = linkTo.get(n.id + '.' + p.name);
    if (l) {
      const r = evalOut(l.from, l.out, st);
      if (r) return r;
    }
    const c = n.inputs?.[p.name];
    const d = c ?? p.default ?? 0;
    if (typeof d === 'string' && d.startsWith('@')) return builtin(d, st);
    const t: VType = p.type === 'auto' ? (Array.isArray(d) ? TYPES[Math.max(0, Math.min(3, d.length - 1))] : 'float') : p.type;
    return { v: literal(d as any, t), t };
  };

  const evalOut = (id: string, outName: string, st: Stage): { v: string; t: VType } | null => {
    const n = nodes.get(id);
    if (!n) { errors.push(`Link from a missing node "${id}".`); return null; }
    let m = emitted[st].get(id);
    if (!m) {
      if (visiting.has(id + st)) { errors.push(`Loop through node "${id}" (${n.type}).`); return null; }
      visiting.add(id + st);
      m = emitNode(n, st);
      visiting.delete(id + st);
      emitted[st].set(id, m);
    }
    const r = m.get(outName) ?? [...m.values()][0];
    if (!r) { errors.push(`Node "${id}" has no output "${outName}".`); return null; }
    return r;
  };

  const emitNode = (n: GraphNode, st: Stage): Map<string, { v: string; t: VType }> => {
    const def = NODE_BY_TYPE.get(n.type);
    const outs = new Map<string, { v: string; t: VType }>();
    if (!def) { errors.push(`Unknown node type "${n.type}".`); return outs; }
    if (def.fragmentOnly && st === 'v') { errors.push(`"${def.label}" cannot feed the vertex offset.`); outs.set('out', { v: '0.0', t: 'float' }); for (const o of def.outputs) outs.set(o.name, { v: literal(0, o.type === 'auto' ? 'float' : o.type), t: o.type === 'auto' ? 'float' : o.type }); return outs; }
    const P = { ...Object.fromEntries((def.params ?? []).map((p) => [p.name, p.default])), ...(n.params ?? {}) } as Record<string, any>;
    const ins: Record<string, { v: string; t: VType }> = {};
    for (const p of def.inputs) ins[p.name] = inputOf(n, p, st);
    const v = `z${st}_${safe(n.id)}`;
    const line = (s: string) => body[st].push('  ' + s);
    // widest type among auto inputs
    const autoT = (): VType => {
      let best: VType = 'float';
      for (const p of def.inputs) if (p.type === 'auto' && DIM[ins[p.name].t] > DIM[best]) best = ins[p.name].t;
      return best;
    };
    const I = (name: string, t: VType) => convert(ins[name].v, ins[name].t, t);
    const set = (name: string, t: VType, expr: string) => { line(`${t} ${v}_${safe(name)} = ${expr};`); outs.set(name, { v: `${v}_${safe(name)}`, t }); };
    const unary = (fn: (x: string) => string) => { const t = autoT(); set('out', t, fn(I('x', t))); };
    const binary = (fn: (a: string, b: string, t: VType) => string) => { const t = autoT(); set('out', t, fn(I('a', t), I('b', t), t)); };
    switch (n.type) {
      case 'float': set('out', 'float', num(Number(P.value) || 0)); break;
      case 'color': set('rgb', 'vec3', literal(String(P.value), 'vec3')); break;
      case 'vec2': set('out', 'vec2', literal(P.value as number[], 'vec2')); break;
      case 'vec3': set('out', 'vec3', literal(P.value as number[], 'vec3')); break;
      case 'param': {
        const name = safe(String(P.name || 'p'));
        const kind = (['float', 'color', 'vec2', 'vec3'].includes(P.kind) ? P.kind : 'float') as ExposedParam['kind'];
        const t: VType = kind === 'color' ? 'vec3' : (kind as VType);
        const u = 'zp_' + name;
        if (!res.uniforms[u]) {
          let value: any = P.value;
          if (kind === 'float') value = Number(P.value) || 0;
          else if (kind === 'vec2' || kind === 'vec3') value = typeof P.value === 'string' ? P.value.split(/[ ,]+/).map(Number) : P.value;
          res.uniforms[u] = { kind: kind === 'color' ? 'color' : kind, value };
          res.params.push({ name, kind, value, min: P.min, max: P.max });
        }
        outs.set('out', { v: u, t });
        break;
      }
      case 'uv': { const b = builtin('@uv', st); outs.set('uv', b); outs.set('u', { v: b.v + '.x', t: 'float' }); outs.set('v', { v: b.v + '.y', t: 'float' }); break; }
      case 'position': { const w = builtin('@pos', st), l = builtin('@local', st); outs.set('world', w); outs.set('local', l); outs.set('y', { v: w.v + '.y', t: 'float' }); break; }
      case 'normal': { const b = builtin('@normal', st); outs.set('world', b); outs.set('up', { v: b.v + '.y', t: 'float' }); break; }
      case 'viewDir': outs.set('dir', builtin('@view', st)); break;
      case 'time': set('t', 'float', `zTime * ${num(Number(P.speed) || 0)}`); outs.set('sin', { v: `sin(${v}_t)`, t: 'float' }); outs.set('cos', { v: `cos(${v}_t)`, t: 'float' }); break;
      case 'mainLight':
        res.usesLight = true;
        outs.set('ndotl', { v: 'max(dot(zWN, zSunDir), 0.0)', t: 'float' });
        outs.set('color', { v: 'zSunColor', t: 'vec3' });
        outs.set('dir', { v: 'zSunDir', t: 'vec3' });
        break;
      case 'texture':
      case 'normalMap':
      case 'triplanar': {
        const u = 'zt_' + safe(n.id);
        res.uniforms[u] = { kind: 'texture', value: { src: String(P.src || 'proc:checker'), srgb: n.type === 'normalMap' ? false : P.srgb !== false } };
        if (n.type === 'texture') {
          line(`vec4 ${v} = texture(${u}, ${I('uv', 'vec2')});`);
          outs.set('rgb', { v: v + '.rgb', t: 'vec3' });
          for (const c of ['r', 'g', 'b', 'a']) outs.set(c, { v: `${v}.${c}`, t: 'float' });
        } else if (n.type === 'normalMap') {
          set('normal', 'vec3', `normalize(vec3((texture(${u}, ${I('uv', 'vec2')}).xy * 2.0 - 1.0) * ${I('strength', 'float')}, 1.0))`);
        } else {
          const p = I('pos', 'vec3'), nn = I('normal', 'vec3'), s = I('scale', 'float');
          line(`vec3 ${v}_w = pow(abs(${nn}), vec3(4.0)); ${v}_w /= (${v}_w.x + ${v}_w.y + ${v}_w.z + 1e-5);`);
          line(`vec4 ${v} = texture(${u}, (${p}).zy * ${s}) * ${v}_w.x + texture(${u}, (${p}).xz * ${s}) * ${v}_w.y + texture(${u}, (${p}).xy * ${s}) * ${v}_w.z;`);
          outs.set('rgb', { v: v + '.rgb', t: 'vec3' });
          outs.set('r', { v: v + '.r', t: 'float' });
        }
        break;
      }
      case 'add': binary((a, b) => `${a} + ${b}`); break;
      case 'subtract': binary((a, b) => `${a} - ${b}`); break;
      case 'multiply': binary((a, b) => `${a} * ${b}`); break;
      case 'divide': binary((a, b, t) => `${a} / max(abs(${b}), ${t}(1e-5)) * sign(${b} + ${t}(1e-12))`); break;
      case 'power': binary((a, b) => `pow(max(${a}, 0.0 * ${a}), ${b})`); break;
      case 'min': binary((a, b) => `min(${a}, ${b})`); break;
      case 'max': binary((a, b) => `max(${a}, ${b})`); break;
      case 'mod': binary((a, b) => `mod(${a}, ${b})`); break;
      case 'step': { const t = autoT(); set('out', t, `step(${I('edge', t)}, ${I('x', t)})`); break; }
      case 'lerp': { const t = autoT(); set('out', t, `mix(${I('a', t)}, ${I('b', t)}, ${ins.t.t === 'float' ? I('t', 'float') : I('t', t)})`); break; }
      case 'clamp': { const t = autoT(); set('out', t, `clamp(${I('x', t)}, ${I('min', t)}, ${I('max', t)})`); break; }
      case 'smoothstep': { const t = autoT(); set('out', t, `smoothstep(${I('edge0', t)}, ${I('edge1', t)}, ${I('x', t)})`); break; }
      case 'remap': { const t = autoT(); set('out', t, `${I('outMin', t)} + (${I('x', t)} - ${I('inMin', t)}) / (${I('inMax', t)} - ${I('inMin', t)} + ${t}(1e-6)) * (${I('outMax', t)} - ${I('outMin', t)})`); break; }
      case 'oneMinus': unary((x) => `1.0 - ${x}`); break;
      case 'abs': unary((x) => `abs(${x})`); break;
      case 'negate': unary((x) => `-(${x})`); break;
      case 'saturate': unary((x) => `clamp(${x}, 0.0, 1.0)`); break;
      case 'sin': unary((x) => `sin(${x})`); break;
      case 'cos': unary((x) => `cos(${x})`); break;
      case 'fract': unary((x) => `fract(${x})`); break;
      case 'floor': unary((x) => `floor(${x})`); break;
      case 'sqrt': unary((x) => `sqrt(max(${x}, 0.0 * ${x}))`); break;
      case 'dot': set('out', 'float', `dot(${I('a', 'vec3')}, ${I('b', 'vec3')})`); break;
      case 'cross': set('out', 'vec3', `cross(${I('a', 'vec3')}, ${I('b', 'vec3')})`); break;
      case 'length': set('out', 'float', `length(${ins.x.v})`); break;
      case 'distance': { const t = autoT(); set('out', 'float', `distance(${I('a', t)}, ${I('b', t)})`); break; }
      case 'normalize': set('out', 'vec3', `normalize(${I('x', 'vec3')} + 1e-6)`); break;
      case 'split': {
        line(`vec4 ${v} = ${I('v', 'vec4')};`);
        for (const c of ['x', 'y', 'z', 'w']) outs.set(c, { v: `${v}.${c}`, t: 'float' });
        outs.set('xy', { v: v + '.xy', t: 'vec2' });
        outs.set('xyz', { v: v + '.xyz', t: 'vec3' });
        break;
      }
      case 'combine':
        line(`vec4 ${v} = vec4(${I('x', 'float')}, ${I('y', 'float')}, ${I('z', 'float')}, ${I('w', 'float')});`);
        outs.set('xyz', { v: v + '.xyz', t: 'vec3' }); outs.set('xy', { v: v + '.xy', t: 'vec2' }); outs.set('xyzw', { v, t: 'vec4' });
        break;
      case 'noise': set('out', 'float', `zNoise(${I('pos', 'vec3')} * ${I('scale', 'float')})`); outs.set('01', { v: `(${v}_out * 0.5 + 0.5)`, t: 'float' }); break;
      case 'fbm': set('out', 'float', `zFbm(${I('pos', 'vec3')} * ${I('scale', 'float')}, ${Math.max(1, Math.min(8, Math.round(Number(P.octaves) || 5)))})`); break;
      case 'voronoi':
        line(`vec3 ${v} = zVoronoi(${I('pos', 'vec3')} * ${I('scale', 'float')});`);
        outs.set('dist', { v: v + '.x', t: 'float' }); outs.set('edge', { v: v + '.y', t: 'float' }); outs.set('id', { v: v + '.z', t: 'float' });
        break;
      case 'tiling': set('uv', 'vec2', `${I('uv', 'vec2')} * ${I('tiling', 'vec2')} + ${I('offset', 'vec2')}`); break;
      case 'rotateUV': {
        line(`float ${v}_a = ${I('angle', 'float')}; vec2 ${v}_d = ${I('uv', 'vec2')} - ${I('center', 'vec2')};`);
        set('uv', 'vec2', `vec2(cos(${v}_a) * ${v}_d.x - sin(${v}_a) * ${v}_d.y, sin(${v}_a) * ${v}_d.x + cos(${v}_a) * ${v}_d.y) + ${I('center', 'vec2')}`);
        break;
      }
      case 'panner': set('uv', 'vec2', `${I('uv', 'vec2')} + ${I('speed', 'vec2')} * ${I('time', 'float')}`); break;
      case 'polar': {
        line(`vec2 ${v}_d = ${I('uv', 'vec2')} - ${I('center', 'vec2')};`);
        set('radius', 'float', `length(${v}_d)`);
        set('angle', 'float', `atan(${v}_d.y, ${v}_d.x) / 6.2831853 + 0.5`);
        set('uv', 'vec2', `vec2(${v}_angle, ${v}_radius)`);
        break;
      }
      case 'fresnel': set('out', 'float', `pow(1.0 - clamp(dot(normalize(${I('normal', 'vec3')}), ${builtin('@view', st).v}), 0.0, 1.0), ${I('power', 'float')})`); break;
      case 'normalFromHeight': set('normal', 'vec3', `zNormalFromHeight(${I('height', 'float')}, vUv, ${I('strength', 'float')})`); break;
      case 'normalBlend': { line(`vec3 ${v}_a = ${I('a', 'vec3')}, ${v}_b = ${I('b', 'vec3')};`); set('normal', 'vec3', `normalize(vec3(${v}_a.xy + ${v}_b.xy, ${v}_a.z * ${v}_b.z))`); break; }
      case 'normalStrength': { line(`vec3 ${v}_n = ${I('normal', 'vec3')};`); set('normal', 'vec3', `normalize(vec3(${v}_n.xy * ${I('strength', 'float')}, ${v}_n.z))`); break; }
      case 'ramp': {
        const stops = (Array.isArray(P.stops) ? P.stops : []).map((s: any) => [Number(s[0]) || 0, String(s[1] ?? '#ffffff')] as [number, string]).sort((a: any, b: any) => a[0] - b[0]);
        if (!stops.length) stops.push([0, '#000000'], [1, '#ffffff']);
        line(`float ${v}_t = clamp(${I('t', 'float')}, 0.0, 1.0);`);
        line(`vec3 ${v}_c = ${literal(stops[0][1], 'vec3')};`);
        for (let i = 1; i < stops.length; i++) {
          const [p0] = stops[i - 1], [p1, c1] = stops[i];
          if (P.mode === 'steps') line(`if (${v}_t >= ${num(p1)}) ${v}_c = ${literal(c1, 'vec3')};`);
          else line(`${v}_c = mix(${v}_c, ${literal(c1, 'vec3')}, smoothstep(${num(p0)}, ${num(Math.max(p1, p0 + 1e-4))}, ${v}_t));`);
        }
        outs.set('rgb', { v: v + '_c', t: 'vec3' });
        break;
      }
      case 'posterize': { const t = autoT(); set('out', t, `floor(${I('x', t)} * ${I('steps', 'float')}) / max(${I('steps', 'float')}, 1.0)`); break; }
      case 'hsv': {
        line(`vec3 ${v}_h = zRgb2hsv(${I('rgb', 'vec3')});`);
        set('rgb', 'vec3', `zHsv2rgb(vec3(fract(${v}_h.x + ${I('hue', 'float')}), clamp(${v}_h.y * ${I('saturation', 'float')}, 0.0, 1.0), ${v}_h.z * ${I('value', 'float')}))`);
        break;
      }
      case 'luminance': set('out', 'float', `dot(${I('rgb', 'vec3')}, vec3(0.2126, 0.7152, 0.0722))`); break;
      default:
        errors.push(`Node "${def.label}" cannot be used here.`);
    }
    return outs;
  };

  // vertex stage: only the vertex offset
  const offLink = linkTo.get(outNode.id + '.vertexOffset');
  const vdef = NODE_BY_TYPE.get(outNode.type)!;
  if (offLink || outNode.inputs?.vertexOffset) {
    const r = inputOf(outNode, vdef.inputs.find((p) => p.name === 'vertexOffset')!, 'v');
    body.v.push(`  zOffset = ${convert(r.v, r.t, 'vec3')};`);
  }
  // fragment stage
  const fin = (name: string, t: VType) => {
    const p = vdef.inputs.find((q) => q.name === name);
    if (!p) return null;
    const r = inputOf(outNode, p, 'f');
    return convert(r.v, r.t, t);
  };
  const has = (name: string) => linkTo.has(outNode.id + '.' + name) || outNode.inputs?.[name] !== undefined;
  if (res.output === 'pbr') {
    body.f.push(`  zBase = ${fin('baseColor', 'vec3')};`);
    body.f.push(`  zMetal = ${fin('metallic', 'float')};`);
    body.f.push(`  zRough = ${fin('roughness', 'float')};`);
    body.f.push(`  zEmit = ${fin('emissive', 'vec3')};`);
    if (has('normal')) body.f.push(`  zNTS = ${fin('normal', 'vec3')}; zHasN = true;`);
  } else body.f.push(`  zBase = ${fin('color', 'vec3')};`);
  body.f.push(`  zAlpha = ${fin('alpha', 'float')};`);
  body.f.push(`  zClip = ${fin('alphaClip', 'float')};`);
  res.vertexBody = body.v.join('\n');
  res.fragmentBody = body.f.join('\n');
  return finish(res, g);
}

function finish(res: CompiledGraph, g: MaterialGraph): CompiledGraph {
  const decl = Object.entries(res.uniforms).map(([k, u]) => `uniform ${u.kind === 'texture' ? 'sampler2D' : u.kind === 'color' ? 'vec3' : u.kind} ${k};`).join('\n');
  const common = `uniform float zTime; uniform vec3 zSunDir; uniform vec3 zSunColor;\n${decl}\n${LIB}`;
  res.vertexPars = `${common}\nvarying vec3 zWPos; varying vec3 zLPos; varying vec3 zWNrm;\n`;
  res.fragmentPars = `${common}\n${FRAG_LIB}\nvarying vec3 zWPos; varying vec3 zLPos; varying vec3 zWNrm;\n`;
  res.key = graphHash(res.vertexBody + '|' + res.fragmentBody + '|' + decl + '|' + res.output + res.transparent + res.doubleSided + res.additive);
  void g;
  return res;
}
