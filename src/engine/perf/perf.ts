/**
 * Performance tools: a frame-time history, draw-call and triangle counters, and a long-frame log
 * that records what was happening when a frame went over budget (so hitches can be traced to a cause).
 */

export interface LongFrame {
  at: number;
  ms: number;
  frame: number;
  /** Marks set during that frame with `mark()`, e.g. "spawned 20 crates", "loaded level.glb". */
  marks: string[];
  calls: number;
  programs: number;
}

export class PerfMonitor {
  readonly history: Float32Array;
  private i = 0;
  private n = 0;
  readonly longFrames: LongFrame[] = [];
  private marks: string[] = [];
  /** Frames longer than this are logged. 50 ms is a visible hitch at 60 Hz. */
  longFrameMs = 50;
  calls = 0;
  triangles = 0;
  programs = 0;
  geometries = 0;
  textures = 0;
  frame = 0;
  /** Extra lines for the overlay, set by systems (LOD, instancing, occlusion...). */
  readonly counters = new Map<string, string>();
  private lastPrograms = -1;
  private programIds = new Set<number>();

  constructor(readonly size = 240) {
    this.history = new Float32Array(size);
  }

  /** Annotates the current frame (shown in the long-frame log if it turns out slow). */
  mark(label: string) {
    this.marks.push(label);
  }

  /** Records one frame. `info` is three's renderer.info. */
  record(ms: number, info?: { render: { calls: number; triangles: number }; programs?: unknown[] | null; memory: { geometries: number; textures: number } }) {
    this.history[this.i] = ms;
    this.i = (this.i + 1) % this.size;
    this.n = Math.min(this.n + 1, this.size);
    this.frame++;
    if (info) {
      this.calls = info.render.calls;
      this.triangles = info.render.triangles;
      this.programs = info.programs?.length ?? 0;
      this.geometries = info.memory.geometries;
      this.textures = info.memory.textures;
    }
    // a new shader program appearing mid-game is the usual cause of a hitch; say so. Programs are compared by
    // id, not count: three.js frees unused programs, so a light-count change can swap programs at a flat count.
    if (info?.programs) {
      let fresh = 0;
      const ids = new Set<number>();
      for (const p of info.programs as { id: number }[]) {
        ids.add(p.id);
        if (this.lastPrograms >= 0 && !this.programIds.has(p.id)) fresh++;
      }
      if (fresh) this.marks.push(`+${fresh} shader program(s) compiled`);
      this.programIds = ids;
      this.lastPrograms = this.programs;
    }
    // the first frames always compile; only log after warm-up
    if (ms > this.longFrameMs && this.frame > 3) {
      this.longFrames.push({ at: performance.now(), ms, frame: this.frame, marks: this.marks.slice(), calls: this.calls, programs: this.programs });
      if (this.longFrames.length > 100) this.longFrames.shift();
    }
    this.marks.length = 0;
  }

  /** Frame times oldest first. */
  samples(): number[] {
    const out: number[] = [];
    for (let k = 0; k < this.n; k++) out.push(this.history[(this.i - this.n + k + this.size) % this.size]);
    return out;
  }

  stats() {
    const s = this.samples();
    if (!s.length) return { avg: 0, p95: 0, max: 0, fps: 0 };
    const sorted = [...s].sort((a, b) => a - b);
    const avg = s.reduce((a, b) => a + b, 0) / s.length;
    return { avg, p95: sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95))], max: sorted[sorted.length - 1], fps: 1000 / avg };
  }
}

/** A small overlay: frame-time graph with 16.7/33 ms lines, counters, and the last long frames. Toggle with F3 or `toggle()`. */
export class PerfOverlay {
  readonly el: HTMLDivElement;
  private cv: HTMLCanvasElement;
  private txt: HTMLDivElement;
  private visible = false;
  private tick = 0;

  constructor(readonly perf: PerfMonitor, parent: HTMLElement = document.body, key = 'F3') {
    this.el = document.createElement('div');
    this.el.className = 'zron-perf';
    this.el.style.cssText =
      'position:absolute;left:8px;top:8px;z-index:50;background:rgba(7,9,15,.82);border:1px solid rgba(61,250,154,.35);border-radius:6px;padding:6px 8px;font:11px/1.35 ui-monospace,Menlo,Consolas,monospace;color:#cfe;display:none;pointer-events:none;min-width:220px';
    this.cv = document.createElement('canvas');
    this.cv.width = 220;
    this.cv.height = 60;
    this.cv.style.cssText = 'display:block;width:220px;height:60px';
    this.txt = document.createElement('div');
    this.el.append(this.cv, this.txt);
    parent.appendChild(this.el);
    window.addEventListener('keydown', (e) => {
      if (e.code === key) {
        e.preventDefault();
        this.toggle();
      }
    });
  }

  toggle(on = !this.visible) {
    this.visible = on;
    this.el.style.display = on ? 'block' : 'none';
  }

  update() {
    if (!this.visible || this.tick++ % 6) return;
    const c = this.cv.getContext('2d')!;
    const s = this.perf.samples();
    const W = this.cv.width, H = this.cv.height, maxMs = 50;
    c.clearRect(0, 0, W, H);
    c.strokeStyle = 'rgba(255,255,255,.15)';
    for (const ms of [16.7, 33.3]) {
      const y = H - (ms / maxMs) * H;
      c.beginPath(); c.moveTo(0, y); c.lineTo(W, y); c.stroke();
    }
    const bw = W / this.perf.size;
    s.forEach((ms, i) => {
      c.fillStyle = ms > 33.3 ? '#ff6b3d' : ms > 17.5 ? '#ffc23d' : '#3dfa9a';
      const h = Math.min(H, (ms / maxMs) * H);
      c.fillRect(i * bw, H - h, Math.max(1, bw - 0.2), h);
    });
    const st = this.perf.stats();
    const lf = this.perf.longFrames.slice(-3).reverse();
    this.txt.innerHTML =
      `${st.fps.toFixed(0)} fps  avg ${st.avg.toFixed(1)} ms  p95 ${st.p95.toFixed(1)}  max ${st.max.toFixed(0)}<br>` +
      `draws ${this.perf.calls}  tris ${(this.perf.triangles / 1000).toFixed(1)}k  programs ${this.perf.programs}<br>` +
      `geo ${this.perf.geometries}  tex ${this.perf.textures}  long frames ${this.perf.longFrames.length}` +
      [...this.perf.counters].map(([k, v]) => `<br><span style="color:#8fe8bd">${k}</span> ${v}`).join('') +
      lf.map((f) => `<br><span style="color:#ff9b7d">#${f.frame} ${f.ms.toFixed(0)} ms ${f.marks.join(', ').slice(0, 60)}</span>`).join('');
  }
}
