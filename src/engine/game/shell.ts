/**
 * GameShell: the parts every finished game needs around its gameplay, so example games (and yours) do not
 * rebuild them: a loading bar, a title menu (Play, How to play, High scores), a HUD row, pause (Esc or P,
 * or the pause button on touch screens), a win/lose screen with the score, and a local high-score table
 * (top five, kept in this browser's localStorage). Styled in the Zron look (dark glass, green accent).
 *
 * The shell never runs the game: it calls your `onStart`, `onPause(paused)` and `onRestart` hooks.
 */
export interface ShellOptions {
  /** Used for the high-score key; keep it stable. */
  id: string;
  title: string;
  tagline?: string;
  /** HTML for the How to play card (keys, goal). */
  how: string;
  /** How a score is shown ("1 240 pts", "0:42.31"). */
  format?: (score: number) => string;
  /** True when a smaller score is better (race times). */
  lowerIsBetter?: boolean;
  accent?: string;
}

export interface ScoreRow { name: string; score: number; date: string }

const CSS = `
.zs{position:fixed;inset:0;pointer-events:none;font:14px/1.45 system-ui,-apple-system,"Segoe UI",sans-serif;color:#e6fff3;z-index:50}
.zs *{box-sizing:border-box}
.zs-card{pointer-events:auto;position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);min-width:320px;max-width:min(520px,92vw);padding:26px 28px;border-radius:18px;background:rgba(6,12,10,.74);border:1px solid rgba(61,250,154,.25);backdrop-filter:blur(16px);-webkit-backdrop-filter:blur(16px);box-shadow:0 20px 60px rgba(0,0,0,.45);text-align:center}
.zs-card h1{margin:0 0 4px;font-size:30px;letter-spacing:.02em}
.zs-card h2{margin:0 0 10px;font-size:22px}
.zs-card p{margin:6px 0 14px;color:#b6d8c8}
.zs-btns{display:flex;flex-direction:column;gap:8px;margin-top:14px}
.zs-b{pointer-events:auto;cursor:pointer;padding:11px 16px;border-radius:12px;border:1px solid rgba(61,250,154,.3);background:rgba(61,250,154,.08);color:#e6fff3;font:600 15px system-ui,sans-serif}
.zs-b:hover,.zs-b:focus-visible{background:rgba(61,250,154,.2);outline:none}
.zs-b.main{background:var(--zs-accent,#3dfa9a);color:#04110b;border-color:transparent}
.zs-hud{position:absolute;left:14px;top:12px;display:flex;gap:8px;flex-wrap:wrap}
.zs-chip{padding:6px 12px;border-radius:999px;background:rgba(6,12,10,.6);border:1px solid rgba(61,250,154,.2);backdrop-filter:blur(10px);font-weight:600}
.zs-chip small{opacity:.65;font-weight:500;margin-right:6px;text-transform:uppercase;font-size:11px;letter-spacing:.06em}
.zs-msg{position:absolute;left:50%;top:22%;transform:translateX(-50%);font-size:26px;font-weight:700;text-shadow:0 2px 18px rgba(0,0,0,.6);transition:opacity .3s;opacity:0;white-space:nowrap}
.zs-pause{pointer-events:auto;position:absolute;left:50%;transform:translateX(-50%);top:12px;width:40px;height:40px;border-radius:12px;border:1px solid rgba(61,250,154,.25);background:rgba(6,12,10,.6);color:#e6fff3;font-size:16px;cursor:pointer}
.zs-load{position:absolute;left:50%;top:58%;transform:translateX(-50%);width:240px;height:4px;border-radius:4px;background:rgba(255,255,255,.1);overflow:hidden}
.zs-load i{display:block;height:100%;width:0;background:var(--zs-accent,#3dfa9a);transition:width .2s}
.zs table{width:100%;border-collapse:collapse;margin:8px 0}
.zs td{padding:4px 6px;border-bottom:1px solid rgba(255,255,255,.06);text-align:left}
.zs td:last-child{text-align:right;font-variant-numeric:tabular-nums}
.zs tr.new td{color:var(--zs-accent,#3dfa9a);font-weight:700}
.zs kbd{display:inline-block;padding:1px 6px;border-radius:6px;border:1px solid rgba(255,255,255,.25);font:12px ui-monospace,monospace}
.zs input{pointer-events:auto;width:100%;padding:9px 12px;border-radius:10px;border:1px solid rgba(61,250,154,.3);background:rgba(0,0,0,.35);color:#e6fff3;font:600 15px system-ui;text-align:center;text-transform:uppercase}
`;

const el = (tag: string, cls = '', html = '') => { const e = document.createElement(tag); if (cls) e.className = cls; if (html) e.innerHTML = html; return e; };

export class GameShell {
  readonly root = el('div', 'zs');
  private hudEl = el('div', 'zs-hud');
  private msgEl = el('div', 'zs-msg');
  private pauseBtn = el('button', 'zs-pause', 'II') as HTMLButtonElement;
  private card: HTMLElement | null = null;
  private msgT = 0;
  state: 'loading' | 'menu' | 'playing' | 'paused' | 'over' = 'loading';
  onStart: () => void = () => {};
  onPause: (paused: boolean) => void = () => {};
  onRestart: () => void = () => {};
  private keys = (e: KeyboardEvent) => this.key(e);

  constructor(readonly opts: ShellOptions) {
    if (!document.getElementById('zs-css')) { const s = el('style'); s.id = 'zs-css'; s.textContent = CSS; document.head.append(s); }
    if (opts.accent) this.root.style.setProperty('--zs-accent', opts.accent);
    this.pauseBtn.title = 'Pause (Esc)';
    this.pauseBtn.onclick = () => this.togglePause();
    this.pauseBtn.style.display = 'none';
    this.root.append(this.hudEl, this.msgEl, this.pauseBtn);
    document.body.append(this.root);
    window.addEventListener('keydown', this.keys);
    this.show(`<h1>${esc(opts.title)}</h1><p>Loading</p><div class="zs-load"><i></i></div>`);
  }

  /** 0..1 while loading. */
  progress(r: number) {
    const bar = this.card?.querySelector('.zs-load i') as HTMLElement | null;
    if (bar) bar.style.width = Math.round(r * 100) + '%';
  }

  /** The title menu. `?autostart=1` in the page URL skips it (tests, recordings). */
  menu() {
    this.state = 'menu';
    this.pauseBtn.style.display = 'none';
    if (new URLSearchParams(location.search).has('autostart')) { this.start(); return; }
    const c = this.show(`<h1>${esc(this.opts.title)}</h1>${this.opts.tagline ? `<p>${esc(this.opts.tagline)}</p>` : ''}<div class="zs-btns"></div>`);
    this.buttons(c, [['Play', () => this.start(), true], ['How to play', () => this.howTo()], ['High scores', () => this.scores()]]);
  }

  private howTo() {
    const c = this.show(`<h2>How to play</h2><div style="text-align:left">${this.opts.how}</div><div class="zs-btns"></div>`);
    this.buttons(c, [['Play', () => this.start(), true], ['Back', () => this.menu()]]);
  }

  private scores(highlight = -1) {
    const rows = this.highScores();
    const c = this.show(`<h2>High scores</h2>${rows.length ? `<table>${rows.map((r, i) => `<tr class="${i === highlight ? 'new' : ''}"><td>${i + 1}. ${esc(r.name)}</td><td>${esc(this.fmt(r.score))}</td></tr>`).join('')}</table>` : '<p>No scores yet. Be the first.</p>'}<div class="zs-btns"></div>`);
    this.buttons(c, [['Play', () => this.start(), true], ['Back', () => this.menu()]]);
  }

  start() {
    this.hide();
    this.state = 'playing';
    this.pauseBtn.style.display = '';
    this.onStart();
  }

  /** The HUD row: label/value chips. */
  hud(items: [string, string][]) {
    const html = items.map(([k, v]) => `<span class="zs-chip"><small>${esc(k)}</small>${esc(v)}</span>`).join('');
    if (this.hudEl.innerHTML !== html) this.hudEl.innerHTML = html;
  }

  /** A short centred message that fades. */
  message(text: string, secs = 1.6) {
    this.msgEl.textContent = text;
    this.msgEl.style.opacity = '1';
    clearTimeout(this.msgT);
    this.msgT = window.setTimeout(() => (this.msgEl.style.opacity = '0'), secs * 1000);
  }

  togglePause() {
    if (this.state === 'playing') {
      this.state = 'paused';
      this.onPause(true);
      const c = this.show('<h2>Paused</h2><div class="zs-btns"></div>');
      this.buttons(c, [['Resume', () => this.togglePause(), true], ['Restart', () => { this.hide(); this.state = 'playing'; this.onPause(false); this.onRestart(); }], ['How to play', () => this.pausedHow()], ['Quit to menu', () => { this.onPause(false); this.onRestart(); this.menu(); }]]);
    } else if (this.state === 'paused') {
      this.hide();
      this.state = 'playing';
      this.onPause(false);
    }
  }

  private pausedHow() {
    const c = this.show(`<h2>How to play</h2><div style="text-align:left">${this.opts.how}</div><div class="zs-btns"></div>`);
    this.buttons(c, [['Resume', () => { this.state = 'paused'; this.togglePause(); }, true]]);
  }

  /** The end screen. A qualifying score asks for a name (three letters) and goes into the table. */
  over(won: boolean, score: number | null, line = '') {
    this.state = 'over';
    this.pauseBtn.style.display = 'none';
    // a score only enters the table when it is worth something (no 0 pts entries after a first-level loss)
    const rank = score === null || (!this.opts.lowerIsBetter && score <= 0) || (this.opts.lowerIsBetter && !won) ? -1 : this.rankOf(score);
    const c = this.show(`<h2>${won ? 'You win!' : 'Game over'}</h2>${line ? `<p>${esc(line)}</p>` : ''}${score !== null ? `<p style="font-size:22px;color:#fff;font-weight:700">${esc(this.fmt(score))}</p>` : ''}${rank >= 0 ? '<p>A new high score! Your initials:</p><input maxlength="3" value="ZRN">' : ''}<div class="zs-btns"></div>`);
    const input = c.querySelector('input') as HTMLInputElement | null;
    if (input) { input.onkeydown = (e) => { e.stopPropagation(); if (e.key === 'Enter') save(); }; setTimeout(() => input.select(), 50); }
    const save = () => { if (score !== null && rank >= 0) { const at = this.add(score, input?.value || 'ZRN'); this.scores(at); } };
    this.buttons(c, [
      ...(rank >= 0 ? [['Save score', save, true] as [string, () => void, boolean]] : []),
      ['Play again', () => { if (rank >= 0) this.add(score!, input?.value || 'ZRN'); this.hide(); this.onRestart(); this.start(); }, rank < 0],
      ['Menu', () => { if (rank >= 0) this.add(score!, input?.value || 'ZRN'); this.onRestart(); this.menu(); }],
    ]);
  }

  highScores(): ScoreRow[] {
    try { const v = JSON.parse(localStorage.getItem('zron.hs.' + this.opts.id) ?? '[]'); return Array.isArray(v) ? v.slice(0, 5) : []; } catch { return []; }
  }

  private rankOf(score: number) {
    const rows = this.highScores();
    const better = (a: number, b: number) => (this.opts.lowerIsBetter ? a < b : a > b);
    let i = rows.findIndex((r) => better(score, r.score));
    if (i < 0) i = rows.length;
    return i < 5 ? i : -1;
  }

  private added = false;
  private add(score: number, name: string): number {
    if (this.added) return -1;
    this.added = true;
    setTimeout(() => (this.added = false), 500);
    const rows = this.highScores();
    const i = this.rankOf(score);
    if (i < 0) return -1;
    rows.splice(i, 0, { name: name.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 3) || 'ZRN', score, date: new Date().toISOString().slice(0, 10) });
    try { localStorage.setItem('zron.hs.' + this.opts.id, JSON.stringify(rows.slice(0, 5))); } catch { /* storage may be off */ }
    return i;
  }

  private fmt(s: number) { return this.opts.format ? this.opts.format(s) : `${Math.round(s)} pts`; }

  private key(e: KeyboardEvent) {
    if ((e.code === 'Escape' || e.code === 'KeyP') && (this.state === 'playing' || this.state === 'paused')) { e.preventDefault(); this.togglePause(); }
    else if ((e.code === 'Enter' || e.code === 'Space') && this.state === 'menu' && this.card) { e.preventDefault(); this.start(); }
  }

  private show(html: string) {
    this.hide();
    const c = el('div', 'zs-card', html);
    this.root.append(c);
    this.card = c;
    return c;
  }

  private hide() { this.card?.remove(); this.card = null; }

  private buttons(c: HTMLElement, list: [string, () => void, boolean?][]) {
    const box = c.querySelector('.zs-btns')!;
    for (const [label, run, main] of list) {
      const b = el('button', 'zs-b' + (main ? ' main' : ''), esc(label)) as HTMLButtonElement;
      b.onclick = () => run();
      box.append(b);
    }
    setTimeout(() => (box.querySelector('.zs-b.main') as HTMLElement | null)?.focus(), 30);
  }

  dispose() {
    window.removeEventListener('keydown', this.keys);
    this.root.remove();
  }
}

function esc(s: string) {
  return s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
}

/** 83.456 -> "1:23.46" (race times). */
export function formatTime(s: number) {
  const m = Math.floor(s / 60), r = s - m * 60;
  return `${m}:${r.toFixed(2).padStart(5, '0')}`;
}
