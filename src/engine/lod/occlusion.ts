/**
 * Optional CPU occlusion culling: a small software depth buffer (128 x 72 by default) filled each frame with
 * cheap, conservative occluders (a lower-bound copy of the terrain, and Occluder boxes shrunk a little), then
 * boxes are tested against it. A box is hidden only if every pixel it could touch has an occluder in front of it.
 * Runs on the main thread and costs about a millisecond for a terrain plus a few dozen boxes.
 */
import * as THREE from 'three';

const v4 = new THREE.Vector4();

export class OcclusionBuffer {
  readonly depth: Float32Array;
  private vp = new THREE.Matrix4();
  enabled = true;
  /** Triangles drawn into the buffer this frame (for the overlay). */
  occluderTriangles = 0;
  tests = 0;
  hidden = 0;

  constructor(readonly width = 128, readonly height = 72) {
    this.depth = new Float32Array(width * height);
  }

  /** Starts a frame from the camera's view-projection. */
  begin(camera: THREE.Camera) {
    camera.updateMatrixWorld();
    this.vp.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    this.depth.fill(1);
    this.occluderTriangles = 0;
    this.tests = 0;
    this.hidden = 0;
  }

  /** Projects a world point; returns [px, py, depth01] or null when behind the near plane. */
  private project(x: number, y: number, z: number, out: number[], o: number) {
    v4.set(x, y, z, 1).applyMatrix4(this.vp);
    if (v4.w <= 1e-3) return false;
    out[o] = ((v4.x / v4.w) * 0.5 + 0.5) * this.width;
    out[o + 1] = (1 - ((v4.y / v4.w) * 0.5 + 0.5)) * this.height;
    out[o + 2] = (v4.z / v4.w) * 0.5 + 0.5;
    return true;
  }

  /** Rasterises occluder triangles given in world space (flat positions, optional indices). */
  addTriangles(positions: ArrayLike<number>, indices?: ArrayLike<number>) {
    const n = indices ? indices.length : positions.length / 3;
    const p: number[] = new Array(9);
    for (let t = 0; t < n; t += 3) {
      let ok = true;
      for (let k = 0; k < 3 && ok; k++) {
        const vi = indices ? indices[t + k] : t + k;
        ok = this.project(positions[vi * 3], positions[vi * 3 + 1], positions[vi * 3 + 2], p, k * 3);
      }
      // a triangle crossing the near plane is skipped: leaving out an occluder is always safe
      if (!ok) continue;
      this.raster(p);
    }
  }

  private raster(p: number[]) {
    const [x0, y0, z0, x1, y1, z1, x2, y2, z2] = p;
    const area = (x1 - x0) * (y2 - y0) - (x2 - x0) * (y1 - y0);
    if (Math.abs(area) < 1e-6) return;
    const W = this.width, H = this.height;
    const minX = Math.max(0, Math.floor(Math.min(x0, x1, x2))), maxX = Math.min(W - 1, Math.ceil(Math.max(x0, x1, x2)));
    const minY = Math.max(0, Math.floor(Math.min(y0, y1, y2))), maxY = Math.min(H - 1, Math.ceil(Math.max(y0, y1, y2)));
    if (minX > maxX || minY > maxY) return;
    this.occluderTriangles++;
    const inv = 1 / area;
    // depth gradient across the screen (per pixel)
    const dzdx = ((z1 - z0) * (y2 - y0) - (z2 - z0) * (y1 - y0)) * inv;
    const dzdy = ((z2 - z0) * (x1 - x0) - (z1 - z0) * (x2 - x0)) * inv;
    // coverage by pixel centre (watertight across shared edges); depth is the farthest of the pixel's four
    // corners on the triangle's plane, so an occluder never claims to be nearer than it is anywhere in the pixel
    for (let y = minY; y <= maxY; y++)
      for (let x = minX; x <= maxX; x++) {
        const px = x + 0.5, py = y + 0.5;
        const w0 = ((x1 - px) * (y2 - py) - (x2 - px) * (y1 - py)) * inv;
        const w1 = ((x2 - px) * (y0 - py) - (x0 - px) * (y2 - py)) * inv;
        const w2 = 1 - w0 - w1;
        if (w0 < 0 || w1 < 0 || w2 < 0) continue;
        const zc = w0 * z0 + w1 * z1 + w2 * z2;
        const zMax = zc + 0.5 * (Math.abs(dzdx) + Math.abs(dzdy));
        const i = y * W + x;
        if (zMax < this.depth[i]) this.depth[i] = zMax;
      }
  }

  /** Adds a box occluder (world transform of a unit cube), shrunk by `shrink` so it never over-hides. */
  addBox(matrix: THREE.Matrix4, shrink = 0.92) {
    const s = 0.5 * shrink;
    const c: number[] = [];
    const v = new THREE.Vector3();
    for (let i = 0; i < 8; i++) {
      v.set(i & 1 ? s : -s, i & 2 ? s : -s, i & 4 ? s : -s).applyMatrix4(matrix);
      c.push(v.x, v.y, v.z);
    }
    const idx = [0, 1, 3, 0, 3, 2, 4, 6, 7, 4, 7, 5, 0, 4, 5, 0, 5, 1, 2, 3, 7, 2, 7, 6, 0, 2, 6, 0, 6, 4, 1, 5, 7, 1, 7, 3];
    this.addTriangles(c, idx);
  }

  /** True when the world-space box is certainly hidden behind occluders. */
  occluded(box: THREE.Box3): boolean {
    if (!this.enabled) return false;
    this.tests++;
    const p: number[] = [0, 0, 0];
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity, near = Infinity;
    for (let i = 0; i < 8; i++) {
      const x = i & 1 ? box.max.x : box.min.x, y = i & 2 ? box.max.y : box.min.y, z = i & 4 ? box.max.z : box.min.z;
      if (!this.project(x, y, z, p, 0)) return false;
      minX = Math.min(minX, p[0]); maxX = Math.max(maxX, p[0]);
      minY = Math.min(minY, p[1]); maxY = Math.max(maxY, p[1]);
      near = Math.min(near, p[2]);
    }
    const W = this.width, H = this.height;
    const x0 = Math.max(0, Math.floor(minX) - 1), x1 = Math.min(W - 1, Math.ceil(maxX) + 1);
    const y0 = Math.max(0, Math.floor(minY) - 1), y1 = Math.min(H - 1, Math.ceil(maxY) + 1);
    if (x0 > x1 || y0 > y1) return false;
    for (let y = y0; y <= y1; y++)
      for (let x = x0; x <= x1; x++) if (this.depth[y * W + x] >= near) return false;
    this.hidden++;
    return true;
  }
}
