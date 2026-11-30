// The Text to Game panel: prompt -> game spec -> a normal editor project (scene, inspector, play, build).
import { h, toast } from './panels';
import { icon } from './icons';
import type { Editor } from './editor';
import {
  generateOffline, buildProject, refineOffline, applyOps, describeOps, validateSpec, clarify, clarifyRefine, applyAnswers, specFromIntent,
  type GameSpec, type Question,
} from '../engine/index';
import * as LM from './localmodel';

export const EXAMPLES = [
  'a third-person game where a fox collects glowing berries in a misty forest before nightfall, avoid wolves',
  'a kart race around a snowy track, 6 gates, 90 seconds',
  'side-scrolling platformer: a robot jumps across lava platforms collecting coins to reach the flag, avoid slimes',
  'first-person escape from a haunted dungeon: find the key and reach the exit before skeletons catch you',
  'top-down arena where a knight defeats 8 goblins, 3 lives',
  'survive until dawn on a spooky beach while zombies chase you',
  'a cozy farm where a dog catches 6 runaway chickens',
  'explore a desert ruin, talk to the explorer who says "the gem is past the cacti", collect 5 gems and return to the tent',
];


export class TextToGamePanel {
  readonly el: HTMLElement;
  private prompt = h('textarea', { class: 'tg-prompt', rows: 4, placeholder: 'Describe a game: who you play, where, what to do, what to avoid...' }) as HTMLTextAreaElement;
  private refineIn = h('input', { class: 'txt', placeholder: 'Refine: "make it night", "more wolves", "add 5 gems", "3 lives"' }) as HTMLInputElement;
  private status = h('div', { class: 'tg-status' });
  private notes = h('div', { class: 'tg-notes' });
  private specBox = h('textarea', { class: 'json tg-spec', spellcheck: 'false' }) as HTMLTextAreaElement;
  private qBox = h('div', { class: 'tg-q' });
  private askQ = h('input', { type: 'checkbox', checked: true }) as HTMLInputElement;
  private undoBtn: HTMLButtonElement;
  private history: GameSpec[] = [];
  private modelBox = h('div', { class: 'tg-model' });
  private useModel = false;
  private modelId = LM.MODELS[0].id;
  /** The last model read (for tests and the timing note). */
  lastRead: { ms: number; promptTokens: number; outputTokens: number; tokPerS: number; summary: string; plain: string; raw: unknown; fixes: string[] } | null = null;
  open = false;

  constructor(private ed: Editor, private onBuilt: () => void) {
    const gen = h('button', { class: 'btn primary tg-go' }, icon('spark'), 'Generate');
    gen.onclick = () => void this.generate();
    const ref = h('button', { class: 'btn' }, 'Refine');
    ref.onclick = () => void this.refine();
    this.refineIn.onkeydown = (e) => { e.stopPropagation(); if (e.key === 'Enter') void this.refine(); };
    this.prompt.onkeydown = (e) => { e.stopPropagation(); if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) void this.generate(); };
    this.specBox.onkeydown = (e) => e.stopPropagation();
    this.undoBtn = h('button', { class: 'btn', title: 'Back to the spec before the last generate or refine' }, icon('undo'), 'Undo') as HTMLButtonElement;
    this.undoBtn.onclick = () => this.undo();
    const apply = h('button', { class: 'btn', title: 'Validate the JSON above and rebuild the game from it' }, 'Apply spec');
    apply.onclick = () => this.applySpecText();
    const close = h('button', { class: 'btn icon', title: 'Close' }, '✕');
    close.onclick = () => this.toggle(false);
    const ex = h('div', { class: 'tg-examples' });
    for (const e of EXAMPLES) { const c = h('button', { class: 'tg-chip', title: e }, e.length > 46 ? e.slice(0, 44) + '…' : e); c.onclick = () => { this.prompt.value = e; }; ex.append(c); }
    this.el = h('div', { class: 'tg' },
      h('h3', {}, icon('spark'), 'Text to Game', h('span', { class: 'grow' }), close),
      h('div', { class: 'tg-body' },
        this.prompt,
        h('div', { class: 'section-title' }, 'Examples'), ex,
        h('label', { class: 'tg-ask' }, this.askQ, 'Ask me when something is unclear'),
        this.modelBox,
        h('div', { class: 'tg-row' }, gen, this.undoBtn),
        this.qBox,
        this.status,
        h('div', { class: 'section-title' }, 'Refine the current game'),
        h('div', { class: 'tg-row' }, this.refineIn, ref),
        this.notes,
        h('div', { class: 'section-title' }, 'Game spec (JSON, editable)'),
        this.specBox,
        h('div', { class: 'tg-row' }, apply),
        h('p', { class: 'tg-limits' }, 'Runs entirely in this browser: no account, no key, nothing is sent anywhere. What this is: the generator fills in a game spec (genre template, world, player, entities, rules, HUD, sound) and the engine builds the scene from it with built-in parts. It does not invent new mechanics or art. The offline generator matches words; anything it does not recognise falls back to the template. Every result is a normal project: edit it in the scene and inspector, play it, build it.'),
      ),
    );
    this.syncUndo();
    ed.on('project', () => this.showSpec());
    void this.drawModel();
  }

  /** The reader choice: offline (instant, word matching) or the on-device model (download once, then offline). */
  private async drawModel(progress?: string) {
    const m = LM.MODELS.find((x) => x.id === this.modelId)!;
    const off = h('button', { class: 'tg-chip' + (this.useModel ? '' : ' on') }, 'Offline reader (instant)');
    const on = h('button', { class: 'tg-chip' + (this.useModel ? ' on' : '') }, 'On-device model');
    off.onclick = () => { this.useModel = false; void this.drawModel(); };
    on.onclick = () => { this.useModel = true; void this.drawModel(); };
    const rows: (HTMLElement | string)[] = [h('div', { class: 'tg-opts' }, off, on)];
    if (this.useModel) {
      const gpu = await LM.hasWebGPU();
      const cached = gpu && (await LM.isCached(m.id));
      const pick = h('select', { class: 'txt' }, ...LM.MODELS.map((x) => h('option', { value: x.id, ...(x.id === this.modelId ? { selected: true } : {}) }, `${x.label}, ${x.sizeMB} MB`))) as HTMLSelectElement;
      pick.onchange = () => { this.modelId = pick.value; void this.drawModel(); };
      rows.push(pick);
      if (!gpu) rows.push(h('p', { class: 'tg-limits' }, 'This browser has no WebGPU, so the model cannot run here. The offline reader is used instead.'));
      else if (LM.loaded() === m.id) rows.push(h('p', { class: 'tg-limits' }, `${m.label} is running on this GPU. Prompts are read by it, then built by the engine.`));
      else {
        const go = h('button', { class: 'btn' }, cached ? 'Start the model' : `Download ${m.sizeMB} MB and start`);
        go.onclick = () => void this.startModel();
        rows.push(h('p', { class: 'tg-limits' }, cached
          ? `${m.label} is in this browser's cache. Starting it takes a few seconds.`
          : `One download of about ${m.sizeMB} MB from the model's public page on Hugging Face (no account), kept by your browser for next time. Licence ${m.licence}. What you type never leaves this browser.`), go);
      }
      if (progress) rows.push(h('div', { class: 'tg-status i' }, progress));
    }
    this.modelBox.replaceChildren(h('div', { class: 'section-title' }, 'Reader'), ...rows);
  }

  /** Loads the chosen model (downloads it the first time). Resolves to the load time in ms. */
  async startModel(id = this.modelId): Promise<number> {
    this.modelId = id;
    this.useModel = true;
    if (!(await LM.hasWebGPU())) { void this.drawModel(); throw new Error('no WebGPU'); }
    let last = 0;
    const ms = await LM.load(id, (p, text) => {
      const now = performance.now();
      if (now - last < 250 && p < 1) return;
      last = now;
      void this.drawModel(`${Math.round(p * 100)}%  ${text.replace(/\s+/g, ' ').slice(0, 120)}`);
    });
    await this.drawModel();
    this.say(`Model ready (${(ms / 1000).toFixed(1)} s to start).`, 'ok');
    return ms;
  }

  toggle(on = !this.open) {
    this.open = on;
    this.el.classList.toggle('on', on);
    if (on) { this.showSpec(); setTimeout(() => this.prompt.focus(), 50); }
  }

  private say(msg: string, kind: 'i' | 'ok' | 'e' = 'i') {
    this.status.className = 'tg-status ' + kind;
    this.status.textContent = msg;
  }

  private showSpec() {
    const s = this.ed.spec;
    this.specBox.value = s ? JSON.stringify(s, null, 2) : '';
    this.specBox.placeholder = s ? '' : 'Generate a game to see its spec here.';
  }

  private syncUndo() { this.undoBtn.disabled = !this.history.length; }

  private setNotes(title: string, lines: string[]) {
    this.notes.replaceChildren(h('b', {}, title), ...lines.slice(0, 40).map((l) => h('div', {}, l)));
  }

  /** Builds the spec into the editor as a project and saves it. */
  load(spec: GameSpec, pushHistory = true) {
    if (pushHistory && this.ed.spec) this.history.push(this.ed.spec);
    if (this.history.length > 30) this.history.shift();
    this.syncUndo();
    const p = buildProject(spec);
    this.ed.assets = [];
    this.ed.loadProject({ format: 'zron-project', version: 1, name: uniqueProjectName(p.name), scene: p.scene, scripts: {}, spec: p.spec });
    this.ed.dirty = true;
    this.showSpec();
    this.onBuilt();
    return p;
  }

  /** Questions first (when the prompt leaves essentials open), then build. `ask=false` builds straight away. */
  async generate(text = this.prompt.value.trim(), ask = this.askQ.checked) {
    if (!text) { this.say('Type a description first (or pick an example).', 'e'); return; }
    this.prompt.value = text;
    const qs = ask ? clarify(text) : [];
    const next = (t: string) => (this.useModel && LM.loaded() ? this.buildWithModel(t, ask) : this.build(t));
    if (qs.length) return new Promise<void>((res) => this.ask(qs, (answered) => void Promise.resolve(next(applyAnswers(text, answered))).then(() => res())));
    await next(text);
  }

  /** The model reads the prompt into an intent; the engine builds it. It may ask one question back. */
  private async buildWithModel(text: string, ask: boolean, round = 0): Promise<void> {
    this.say('Reading your description on this GPU...', 'i');
    let r: Awaited<ReturnType<typeof LM.readPrompt>>;
    try { r = await LM.readPrompt(text); } catch (e) { this.say('The model failed (' + (e as Error).message + '); used the offline reader.', 'e'); this.build(text); return; }
    if (!r.intent) { this.build(text); this.say('The model gave no usable answer; used the offline reader.', 'e'); return; }
    const it = r.intent;
    if (ask && round === 0 && it.question && it.options.length > 1) {
      const q: Question = { id: 'model', text: it.question, choice: 0, options: [{ label: 'You choose', add: '' }, ...it.options.map((o) => ({ label: o, add: o }))] };
      return new Promise<void>((res) => this.ask([q], (qs) => {
        const add = qs[0].options[qs[0].choice].add;
        void (add ? this.buildWithModel(applyAnswers(text, qs), ask, 1) : this.finishModel(text, r)).then(() => res());
      }));
    }
    await this.finishModel(text, r);
  }

  private async finishModel(text: string, r: Awaited<ReturnType<typeof LM.readPrompt>>) {
    const g = specFromIntent(text, r.intent!);
    const p = this.load(g.spec);
    const t = r.timing;
    this.lastRead = { ms: t.ms, promptTokens: t.promptTokens, outputTokens: t.outputTokens, tokPerS: t.tokPerS, summary: r.intent!.summary, plain: g.plain, raw: r.intent, fixes: g.notes.filter((n) => n.startsWith('checked against the words: ')).map((n) => n.slice(27)) };
    this.say(`Built "${p.name}": the model read it in ${(t.ms / 1000).toFixed(1)} s, ${p.scene.entities.length} entities. Press Play.`, 'ok');
    this.setNotes('What the model understood', [
      r.intent!.summary,
      `in plain words: ${g.plain}`,
      `${t.promptTokens} prompt tokens, ${t.outputTokens} answer tokens, ${t.tokPerS.toFixed(0)} tokens/s`,
      ...g.notes.slice(1), ...g.repairs.map((x) => 'repaired: ' + x),
    ]);
  }

  /** Shows multiple-choice questions with a default picked; Build uses the choices, Skip uses the defaults. */
  ask(qs: Question[], done: (qs: Question[]) => void) {
    this.qBox.replaceChildren();
    this.say(`${qs.length} quick question${qs.length > 1 ? 's' : ''} before I build it (or skip and I will choose).`);
    for (const q of qs) {
      const opts = h('div', { class: 'tg-opts' });
      const draw = () => opts.replaceChildren(...q.options.map((o, i) => { const b = h('button', { class: 'tg-chip' + (i === q.choice ? ' on' : '') }, o.label); b.onclick = () => { q.choice = i; draw(); }; return b; }));
      draw();
      this.qBox.append(h('div', { class: 'tg-qq' }, h('b', {}, q.text), opts));
    }
    const go = h('button', { class: 'btn primary' }, 'Build with these');
    const skip = h('button', { class: 'btn' }, 'Skip, choose for me');
    go.onclick = () => { this.qBox.replaceChildren(); done(qs); };
    skip.onclick = () => { this.qBox.replaceChildren(); qs.forEach((q) => (q.choice = 0)); done(qs); };
    this.qBox.append(h('div', { class: 'tg-row' }, go, skip));
    // the questions sit below the prompt and examples: bring them into view, or they are easy to miss
    requestAnimationFrame(() => this.qBox.scrollIntoView({ block: 'nearest', behavior: 'smooth' }));
  }

  private build(text: string) {
    const t0 = performance.now();
    const r = generateOffline(text);
    const p = this.load(r.spec);
    this.say(`Built "${p.name}" in ${(performance.now() - t0).toFixed(0)} ms: ${p.scene.entities.length} entities. Press Play.`, 'ok');
    this.setNotes('What I recognised', [text === this.prompt.value.trim() ? '' : 'prompt with your answers: ' + text, ...r.notes, ...r.repairs.map((x) => 'repaired: ' + x)].filter(Boolean));
  }

  async refine(text = this.refineIn.value.trim()) {
    const cur = this.ed.spec;
    if (!cur) { this.say('Generate a game first, then refine it.', 'e'); return; }
    if (!text) return;
    const r = refineOffline(cur, text);
    if (!r.ops.length) {
      if (!this.askQ.checked) { this.say('No change: nothing in that matched.', 'i'); return; }
      return this.ask([clarifyRefine(cur)], (qs) => { const add = qs[0].options[qs[0].choice].add; if (add) void this.refine(add); else this.say('Nothing changed.', 'i'); });
    }
    const next = applyOps(cur, r.ops);
    this.load(next.spec);
    this.refineIn.value = '';
    this.say(`Applied ${r.ops.length} change${r.ops.length > 1 ? 's' : ''}. Undo goes back.`, 'ok');
    this.setNotes('Changes (diff applied to the spec)', [...describeOps(r.ops), ...next.repairs.map((x) => 'repaired: ' + x)]);
  }

  undo() {
    const prev = this.history.pop();
    if (!prev) return;
    this.load(prev, false);
    this.syncUndo();
    this.say('Back to the previous spec.', 'i');
  }

  private applySpecText() {
    let raw: unknown;
    try { raw = JSON.parse(this.specBox.value); } catch (e) { this.say('That is not valid JSON: ' + (e as Error).message, 'e'); return; }
    const v = validateSpec(raw);
    this.load(v.spec);
    this.say(v.repairs.length ? `Rebuilt with ${v.repairs.length} repairs (see below).` : 'Rebuilt from the spec.', 'ok');
    this.setNotes('Spec check', v.repairs.length ? v.repairs : ['valid']);
  }
}

let names: string[] = [];
export function setKnownProjects(n: string[]) { names = n; }
function uniqueProjectName(base: string) {
  let n = base, i = 2;
  while (names.includes(n)) n = `${base} ${i++}`;
  names.push(n);
  return n;
}
