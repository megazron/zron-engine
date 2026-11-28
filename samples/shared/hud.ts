// HUD, loading screen and start/pause overlay shared by the samples. Plain DOM, styled with the brand colours.

const CSS = `
.zh { position: fixed; inset: 0; pointer-events: none; font: 15px/1.4 'Segoe UI', system-ui, sans-serif; color: #eef3f8; z-index: 5; }
.zh .tl { position: absolute; left: 22px; top: 18px; text-shadow: 0 2px 8px rgba(0,0,0,.6); }
.zh .tl b { display: block; font-size: 13px; letter-spacing: .18em; text-transform: uppercase; color: #3dfa9a; }
.zh .tl span { font-size: 20px; font-weight: 600; }
.zh .tr { position: absolute; right: 22px; top: 18px; text-align: right; font: 600 22px ui-monospace, Consolas, monospace; text-shadow: 0 2px 8px rgba(0,0,0,.6); }
.zh .tr small { display: block; font: 12px system-ui; color: #a9b6c6; letter-spacing: .1em; text-transform: uppercase; }
.zh .msg { position: absolute; left: 50%; top: 26%; transform: translate(-50%, 0); font-size: 30px; font-weight: 700; letter-spacing: .02em; text-align: center; opacity: 0; transition: opacity .35s, transform .35s; text-shadow: 0 4px 18px rgba(0,0,0,.6); }
.zh .msg small { display: block; font-size: 16px; font-weight: 500; color: #c8d3df; margin-top: 6px; }
.zh .msg.on { opacity: 1; transform: translate(-50%, -8px); }
.zh .hint { position: absolute; left: 50%; bottom: 20px; transform: translateX(-50%); font-size: 13px; color: #b9c5d2; background: rgba(7,9,15,.55); padding: 6px 14px; border-radius: 20px; border: 1px solid rgba(255,255,255,.08); white-space: nowrap; }
.zh .brand { position: absolute; right: 18px; bottom: 16px; display: flex; gap: 7px; align-items: center; font-size: 12px; color: #8a96a8; pointer-events: auto; text-decoration: none; }
.zh .brand img { width: 18px; height: 18px; }
.zo { position: fixed; inset: 0; z-index: 8; display: flex; align-items: center; justify-content: center; background: radial-gradient(ellipse at center, rgba(7,9,15,.55), rgba(7,9,15,.9)); color: #eef3f8; font: 15px system-ui, sans-serif; cursor: pointer; transition: opacity .35s; }
.zo .card { text-align: center; max-width: 520px; padding: 0 20px; }
.zo h1 { font-size: 44px; margin: 6px 0 4px; letter-spacing: .01em; }
.zo p { color: #b9c5d2; line-height: 1.6; }
.zo .go { display: inline-block; margin-top: 16px; padding: 12px 28px; border-radius: 30px; background: linear-gradient(135deg, #3dfa9a, #2bb8ff); color: #04110a; font-weight: 700; letter-spacing: .04em; }
.zo .keys { margin-top: 18px; font-size: 13px; color: #8a96a8; }
.zo .keys kbd { font: 12px ui-monospace, monospace; border: 1px solid #2a3446; border-bottom-width: 2px; border-radius: 4px; padding: 1px 6px; color: #cfd8e3; }
.zo .bar { width: 260px; height: 4px; background: #1d2533; border-radius: 2px; margin: 18px auto 6px; overflow: hidden; }
.zo .bar i { display: block; height: 100%; width: 0; background: linear-gradient(90deg, #3dfa9a, #2bb8ff); transition: width .2s; }
.zo small { color: #8a96a8; }
`;

export class Hud {
  readonly root = document.createElement('div');
  private title = document.createElement('span');
  private counter = document.createElement('div');
  private msgEl = document.createElement('div');
  private hintEl = document.createElement('div');
  private overlay = document.createElement('div');
  private bar: HTMLElement;
  private status: HTMLElement;
  private msgTimer = 0;
  started = false;
  onStart: (() => void) | null = null;

  constructor(name: string, intro: string, keys: string) {
    const st = document.createElement('style');
    st.textContent = CSS;
    document.head.append(st);
    this.root.className = 'zh';
    const tl = document.createElement('div');
    tl.className = 'tl';
    tl.innerHTML = `<b>${name}</b>`;
    tl.append(this.title);
    this.counter.className = 'tr';
    this.msgEl.className = 'msg';
    this.hintEl.className = 'hint';
    const brand = document.createElement('a');
    brand.className = 'brand';
    brand.href = '../../index.html';
    brand.innerHTML = '<img src="../../brand/mark.svg" alt=""> Made with Zron Engine';
    this.root.append(tl, this.counter, this.msgEl, this.hintEl, brand);
    document.body.append(this.root);
    this.overlay.className = 'zo';
    this.overlay.innerHTML = `<div class="card"><small>ZRON ENGINE SAMPLE</small><h1>${name}</h1><p>${intro}</p><div class="bar"><i></i></div><small class="st">Loading</small><div class="keys">${keys}</div></div>`;
    this.bar = this.overlay.querySelector('.bar i')!;
    this.status = this.overlay.querySelector('.st')!;
    document.body.append(this.overlay);
  }

  progress(r: number, label: string) {
    this.bar.style.width = Math.round(r * 100) + '%';
    this.status.textContent = label;
  }

  /** Shows "Click to play"; the click unlocks audio and pointer lock (browsers require a gesture for both). */
  ready() {
    this.status.outerHTML = '<span class="go">Click to play</span>';
    this.overlay.querySelector('.bar')!.remove();
    const start = () => {
      this.overlay.style.opacity = '0';
      this.overlay.style.pointerEvents = 'none';
      setTimeout(() => (this.overlay.style.display = 'none'), 400);
      if (!this.started) {
        this.started = true;
        this.onStart?.();
      }
    };
    this.overlay.addEventListener('click', start);
    window.addEventListener('keydown', (e) => { if (!this.started && (e.code === 'Enter' || e.code === 'Space')) start(); });
    (window as any).__zronStart = start;
  }

  setTitle(t: string) { this.title.textContent = t; }
  setCounter(html: string) { this.counter.innerHTML = html; }
  hint(t: string) { this.hintEl.textContent = t; this.hintEl.style.display = t ? 'block' : 'none'; }
  message(t: string, sub = '', secs = 2.6) {
    this.msgEl.innerHTML = t + (sub ? `<small>${sub}</small>` : '');
    this.msgEl.classList.add('on');
    clearTimeout(this.msgTimer);
    if (secs > 0) this.msgTimer = window.setTimeout(() => this.msgEl.classList.remove('on'), secs * 1000);
  }
}
