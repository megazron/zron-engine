/**
 * Heightmap import and export (16-bit greyscale PNG, 8/16-bit PNG of any colour type, 16-bit or 8-bit RAW) and
 * the compact text form a terrain is stored as in scene JSON.
 * The PNG writer and reader are self-contained (no canvas), so 16-bit precision survives a round trip.
 */
import { TerrainData, MAX_LAYERS } from './heightfield';

// ---------------- CRC / Adler ----------------
const CRC = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();
function crc32(b: Uint8Array, start = 0, end = b.length) {
  let c = 0xffffffff;
  for (let i = start; i < end; i++) c = CRC[(c ^ b[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function adler32(b: Uint8Array) {
  let a = 1, s = 0;
  for (let i = 0; i < b.length; i++) { a = (a + b[i]) % 65521; s = (s + a) % 65521; }
  return ((s << 16) | a) >>> 0;
}

/** zlib stream made of stored (uncompressed) deflate blocks: valid everywhere, no compressor needed. */
function zlibStored(raw: Uint8Array) {
  const blocks = Math.max(1, Math.ceil(raw.length / 65535));
  const out = new Uint8Array(2 + raw.length + blocks * 5 + 4);
  out[0] = 0x78; out[1] = 0x01;
  let o = 2;
  for (let b = 0; b < blocks; b++) {
    const s = b * 65535, n = Math.min(65535, raw.length - s);
    out[o++] = b === blocks - 1 ? 1 : 0;
    out[o++] = n & 0xff; out[o++] = n >> 8; out[o++] = ~n & 0xff; out[o++] = (~n >> 8) & 0xff;
    out.set(raw.subarray(s, s + n), o); o += n;
  }
  const ad = adler32(raw);
  out[o++] = ad >>> 24; out[o++] = (ad >>> 16) & 0xff; out[o++] = (ad >>> 8) & 0xff; out[o++] = ad & 0xff;
  return out;
}

function chunk(type: string, data: Uint8Array) {
  const out = new Uint8Array(12 + data.length);
  const dv = new DataView(out.buffer);
  dv.setUint32(0, data.length);
  for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
  out.set(data, 8);
  dv.setUint32(8 + data.length, crc32(out, 4, 8 + data.length));
  return out;
}

/** Encodes 0..1 values as a 16-bit greyscale PNG (w x h). */
export function encodePNG16(values: ArrayLike<number>, w: number, h: number): Uint8Array {
  const raw = new Uint8Array(h * (1 + w * 2));
  for (let y = 0; y < h; y++) {
    const row = y * (1 + w * 2);
    raw[row] = 0;
    for (let x = 0; x < w; x++) {
      const v = Math.round(Math.max(0, Math.min(1, values[y * w + x])) * 65535);
      raw[row + 1 + x * 2] = v >> 8; raw[row + 2 + x * 2] = v & 0xff;
    }
  }
  const ihdr = new Uint8Array(13);
  const dv = new DataView(ihdr.buffer);
  dv.setUint32(0, w); dv.setUint32(4, h);
  ihdr[8] = 16; ihdr[9] = 0; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  const sig = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
  const parts = [sig, chunk('IHDR', ihdr), chunk('IDAT', zlibStored(raw)), chunk('IEND', new Uint8Array(0))];
  const out = new Uint8Array(parts.reduce((a, p) => a + p.length, 0));
  let o = 0;
  for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
}

async function inflate(z: Uint8Array): Promise<Uint8Array> {
  const ds = new DecompressionStream('deflate');
  const stream = new Blob([z as BlobPart]).stream().pipeThrough(ds);
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

/**
 * Decodes a PNG (greyscale, grey+alpha, RGB, RGBA or palette; 8 or 16 bit; not interlaced) to 0..1 values
 * taken from the first channel (red or grey).
 */
export async function decodePNG(bytes: Uint8Array): Promise<{ width: number; height: number; values: Float32Array }> {
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (dv.getUint32(0) !== 0x89504e47) throw new Error('not a PNG');
  let o = 8, w = 0, h = 0, depth = 8, ctype = 0, interlace = 0;
  let pal: Uint8Array | null = null;
  const idat: Uint8Array[] = [];
  while (o < bytes.length) {
    const len = dv.getUint32(o), type = String.fromCharCode(...bytes.subarray(o + 4, o + 8));
    const data = bytes.subarray(o + 8, o + 8 + len);
    if (type === 'IHDR') { w = dv.getUint32(o + 8); h = dv.getUint32(o + 12); depth = data[8]; ctype = data[9]; interlace = data[12]; }
    else if (type === 'PLTE') pal = data;
    else if (type === 'IDAT') idat.push(data);
    else if (type === 'IEND') break;
    o += 12 + len;
  }
  if (interlace) throw new Error('interlaced PNGs are not supported; save it without interlacing');
  if (depth < 8) throw new Error('PNG bit depth below 8 is not supported');
  const z = new Uint8Array(idat.reduce((a, p) => a + p.length, 0));
  let q = 0;
  for (const p of idat) { z.set(p, q); q += p.length; }
  const raw = await inflate(z);
  const ch = ({ 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 } as Record<number, number>)[ctype] ?? 1;
  const bpp = ch * (depth / 8), stride = w * bpp;
  const cur = new Uint8Array(stride), prev = new Uint8Array(stride);
  const values = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    const f = raw[y * (stride + 1)];
    const row = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1));
    for (let x = 0; x < stride; x++) {
      const a = x >= bpp ? cur[x - bpp] : 0, b = prev[x], c = x >= bpp ? prev[x - bpp] : 0;
      let v = row[x];
      if (f === 1) v += a;
      else if (f === 2) v += b;
      else if (f === 3) v += (a + b) >> 1;
      else if (f === 4) { const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c); v += pa <= pb && pa <= pc ? a : pb <= pc ? b : c; }
      cur[x] = v & 0xff;
    }
    for (let x = 0; x < w; x++) {
      const k = x * bpp;
      let v: number;
      if (ctype === 3 && pal) v = pal[cur[k] * 3] / 255;
      else v = depth === 16 ? ((cur[k] << 8) | cur[k + 1]) / 65535 : cur[k] / 255;
      values[y * w + x] = v;
    }
    prev.set(cur);
  }
  return { width: w, height: h, values };
}

/** 16-bit little-endian RAW (the common heightmap exchange format), square. */
export function encodeRAW16(values: ArrayLike<number>): Uint8Array {
  const out = new Uint8Array(values.length * 2);
  for (let i = 0; i < values.length; i++) {
    const v = Math.round(Math.max(0, Math.min(1, values[i])) * 65535);
    out[i * 2] = v & 0xff; out[i * 2 + 1] = v >> 8;
  }
  return out;
}

/** Reads a square RAW heightmap: 16-bit (little endian unless `bigEndian`) or 8-bit, told apart by file size. */
export function decodeRAW(bytes: Uint8Array, bigEndian = false): { res: number; values: Float32Array } {
  const r16 = Math.round(Math.sqrt(bytes.length / 2));
  if (r16 * r16 * 2 === bytes.length) {
    const v = new Float32Array(r16 * r16);
    for (let i = 0; i < v.length; i++) v[i] = (bigEndian ? (bytes[i * 2] << 8) | bytes[i * 2 + 1] : bytes[i * 2] | (bytes[i * 2 + 1] << 8)) / 65535;
    return { res: r16, values: v };
  }
  const r8 = Math.round(Math.sqrt(bytes.length));
  if (r8 * r8 === bytes.length) return { res: r8, values: Float32Array.from(bytes, (b) => b / 255) };
  throw new Error(`RAW size ${bytes.length} bytes is not a square 8-bit or 16-bit heightmap`);
}

/** Imports a heightmap file (PNG or RAW) into the terrain, resampled to its resolution. */
export async function importHeightmap(t: TerrainData, bytes: Uint8Array, heightScale: number, opts: { bigEndian?: boolean } = {}) {
  if (bytes[0] === 0x89 && bytes[1] === 0x50) {
    const p = await decodePNG(bytes);
    if (p.width !== p.height) {
      // stretch non-square images over the square terrain
      const r = Math.max(p.width, p.height), sq = new Float32Array(r * r);
      for (let j = 0; j < r; j++) for (let i = 0; i < r; i++) sq[j * r + i] = p.values[Math.floor((j / r) * p.height) * p.width + Math.floor((i / r) * p.width)];
      t.setNormalised(sq, r, heightScale);
    } else t.setNormalised(p.values, p.width, heightScale);
  } else {
    const r = decodeRAW(bytes, opts.bigEndian);
    t.setNormalised(r.values, r.res, heightScale);
  }
}

/** Exports heights as a 16-bit PNG or RAW. The height range used is returned so it can be re-imported exactly. */
export function exportHeightmap(t: TerrainData, format: 'png' | 'raw'): { bytes: Uint8Array; min: number; max: number } {
  const [min, max] = t.minMax();
  const v = t.normalised([min, max]);
  return { bytes: format === 'png' ? encodePNG16(v, t.res, t.res) : encodeRAW16(v), min, max };
}

// ---------------- compact storage in scene JSON ----------------

const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
export function toBase64(b: Uint8Array): string {
  let s = '';
  for (let i = 0; i < b.length; i += 3) {
    const n = (b[i] << 16) | ((b[i + 1] ?? 0) << 8) | (b[i + 2] ?? 0);
    s += B64[n >> 18] + B64[(n >> 12) & 63] + (i + 1 < b.length ? B64[(n >> 6) & 63] : '=') + (i + 2 < b.length ? B64[n & 63] : '=');
  }
  return s;
}
const B64I = new Int16Array(128).fill(-1);
for (let i = 0; i < 64; i++) B64I[B64.charCodeAt(i)] = i;
export function fromBase64(s: string): Uint8Array {
  const clean = s.replace(/[^A-Za-z0-9+/]/g, '');
  const out = new Uint8Array(Math.floor((clean.length * 3) / 4));
  let o = 0;
  for (let i = 0; i < clean.length; i += 4) {
    const n = (B64I[clean.charCodeAt(i)] << 18) | (B64I[clean.charCodeAt(i + 1)] << 12) | ((B64I[clean.charCodeAt(i + 2)] & 63) << 6) | (B64I[clean.charCodeAt(i + 3)] & 63);
    if (o < out.length) out[o++] = n >> 16;
    if (o < out.length) out[o++] = (n >> 8) & 0xff;
    if (o < out.length) out[o++] = n & 0xff;
  }
  return out;
}

/** Byte run-length encoding: (count, value) pairs, count 1..255. Splat and hole maps shrink a lot. */
export function rle(b: Uint8Array): Uint8Array {
  const out: number[] = [];
  for (let i = 0; i < b.length; ) {
    let n = 1;
    while (n < 255 && i + n < b.length && b[i + n] === b[i]) n++;
    out.push(n, b[i]);
    i += n;
  }
  return Uint8Array.from(out);
}
export function unrle(b: Uint8Array, size: number): Uint8Array {
  const out = new Uint8Array(size);
  let o = 0;
  for (let i = 0; i + 1 < b.length && o < size; i += 2) { out.fill(b[i + 1], o, Math.min(size, o + b[i])); o += b[i]; }
  return out;
}

/** RGBA interleaved -> four planes, so long runs of one layer's weight compress. */
function planar(b: Uint8Array): Uint8Array {
  const n = b.length / 4, out = new Uint8Array(b.length);
  for (let i = 0; i < n; i++) for (let c = 0; c < 4; c++) out[c * n + i] = b[i * 4 + c];
  return out;
}
function interleaved(b: Uint8Array): Uint8Array {
  const n = b.length / 4, out = new Uint8Array(b.length);
  for (let i = 0; i < n; i++) for (let c = 0; c < 4; c++) out[i * 4 + c] = b[c * n + i];
  return out;
}

/**
 * Packs heights (16-bit against their range, delta-coded so smooth ground compresses), splat, holes and
 * foliage into one string: "zt1:res:splatRes:min:max:<heights>:<splat0>:<splat1>:<holes>:<foliage>".
 */
export function packTerrain(t: TerrainData): string {
  const [min, max] = t.minMax();
  const d = max - min || 1;
  const q = new Uint8Array(t.heights.length * 2);
  let prev = 0;
  for (let i = 0; i < t.heights.length; i++) {
    const v = Math.round(((t.heights[i] - min) / d) * 65535);
    const delta = (v - prev) & 0xffff;
    q[i * 2] = delta & 0xff; q[i * 2 + 1] = delta >> 8;
    prev = v;
  }
  const fol = t.foliage.map((f) => toBase64(new Uint8Array(f.data.buffer.slice(0, f.count * 16)))).join(',');
  return ['zt1', t.res, t.splatRes, min, max, toBase64(q), toBase64(rle(planar(t.splat[0]))), toBase64(rle(planar(t.splat[1]))), toBase64(rle(t.holes)), fol].join(':');
}

export function unpackTerrain(s: string, size: number): TerrainData {
  const p = s.split(':');
  if (p[0] !== 'zt1') throw new Error('unknown terrain data format');
  const res = Number(p[1]), splatRes = Number(p[2]), min = Number(p[3]), max = Number(p[4]);
  const t = new TerrainData(res, size, splatRes);
  const q = fromBase64(p[5]);
  const d = max - min || 1;
  let v = 0;
  for (let i = 0; i < t.heights.length; i++) {
    v = (v + (q[i * 2] | (q[i * 2 + 1] << 8))) & 0xffff;
    t.heights[i] = min + (v / 65535) * d;
  }
  t.splat[0].set(interleaved(unrle(fromBase64(p[6]), t.splat[0].length)));
  t.splat[1].set(interleaved(unrle(fromBase64(p[7]), t.splat[1].length)));
  t.holes.set(unrle(fromBase64(p[8]), t.holes.length));
  if (p[9]) for (const f of p[9].split(',')) {
    const b = fromBase64(f);
    const data = new Float32Array(b.buffer, b.byteOffset, Math.floor(b.length / 4)).slice();
    t.foliage.push({ data, count: data.length / 4 });
  }
  void MAX_LAYERS;
  return t;
}
