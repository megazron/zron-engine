import type { Editor } from '../editor';
import { h } from '../panels';
import { NavPanel } from './nav-panel';
import { ParticlesPanel } from './particles-panel';
import { AnimatorPanel } from './animator-panel';

/**
 * Adds the Navigation, Particles and Animator windows and their toolbar buttons.
 * Alt+N, Alt+P and Alt+M toggle them.
 */
export function mountTools(ed: Editor, toolbar: HTMLElement, before: Node | null) {
  const nav = new NavPanel(ed);
  const fx = new ParticlesPanel(ed);
  const anim = new AnimatorPanel(ed);
  const sync = () => {
    const edit = !ed.playing;
    ed.app.particles.editing = edit;
    ed.app.animGraphs.editing = edit;
  };
  sync();
  ed.on('play', sync);
  const mk = (label: string, title: string, panel: { toggle(on?: boolean): boolean; win: { el: HTMLElement; onClose: (() => void) | null } }) => {
    const b = h('button', { class: 'btn zt-open', title }, label);
    b.onmousedown = (e) => e.preventDefault();
    b.onclick = () => b.classList.toggle('on', panel.toggle());
    const prev = panel.win.onClose;
    panel.win.onClose = () => { prev?.(); b.classList.remove('on'); };
    return b;
  };
  const bNav = mk('Nav', 'Navigation: navmesh, agents, behaviours (Alt+N)', nav);
  const bFx = mk('FX', 'Particles: emitters, curves, presets (Alt+P)', fx);
  const bAnim = mk('Animator', 'Animation graph: states, transitions, blend trees, layers (Alt+M)', anim);
  const group = [bNav, bFx, bAnim, h('div', { class: 'sep' })];
  for (const el of group) toolbar.insertBefore(el, before);
  window.addEventListener('keydown', (e) => {
    if (!e.altKey) return;
    const k = e.code;
    if (k === 'KeyN') { e.preventDefault(); bNav.click(); }
    if (k === 'KeyP') { e.preventDefault(); bFx.click(); }
    if (k === 'KeyM') { e.preventDefault(); bAnim.click(); }
  });
  return { nav, fx, anim };
}
