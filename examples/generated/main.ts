// Example: Fox and the Berries, made with Text to Game. The prompt below went through the offline generator,
// then three refine requests, exactly as typed in the editor's Text to Game panel. Nothing else was edited:
// this page rebuilds the game from the same words every time it loads (same words, same game).
import * as Z from '../../src/engine/index';

export const PROMPT = 'a third-person game where a fox collects glowing berries in a misty forest before nightfall, avoid wolves';
export const REFINES = ['more berries', 'add 3 hearts', 'make the wolves slow'];

let spec = Z.generateOffline(PROMPT).spec;
const steps: string[] = [];
for (const r of REFINES) {
  const ops = Z.refineOffline(spec, r).ops;
  spec = Z.applyOps(spec, ops).spec;
  steps.push(`${r}  (${Z.describeOps(ops).join('; ') || 'no change'})`);
}
const project = Z.buildProject(spec);

const app = await Z.createApp({ canvas: document.getElementById('game') as HTMLCanvasElement, libPath: '../../zron-libs/' });
Z.registerBuiltinScripts();
if (new URLSearchParams(location.search).has('autostart')) app.world.services.set('game-autostart', true);
app.loadScene(project.scene);
app.frame(performance.now());
await app.prewarm(Z.lookMaterials());
Z.addTouchControls(app.input, document.getElementById('stage')!, [{ name: 'jump', label: 'Jump' }, { name: 'attack', label: 'Zap' }]);
if (new URLSearchParams(location.search).has('bot')) Z.gameState(app.world).autopilot = true;
app.world.services.set('restart', () => location.reload());
app.resetClock();
app.start();

// how it was made, in a small card at the bottom left
const card = document.createElement('div');
card.style.cssText = 'position:fixed;left:14px;bottom:14px;max-width:min(460px,80vw);padding:12px 14px;border-radius:14px;background:rgba(6,12,10,.7);border:1px solid rgba(61,250,154,.25);backdrop-filter:blur(12px);color:#cfeee0;font:12px/1.5 system-ui,sans-serif;z-index:40';
const esc = (s: string) => s.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c]!);
card.innerHTML = `<b style="color:#3dfa9a;letter-spacing:.06em;text-transform:uppercase;font-size:11px">Made with Text to Game</b><div style="margin:6px 0;color:#fff">"${esc(PROMPT)}"</div>${steps.map((s) => `<div>then: ${esc(s)}</div>`).join('')}<div style="margin-top:6px;opacity:.7">${project.scene.entities.length} entities, built in this browser. <a style="color:#3dfa9a" href="../../editor/index.html?gen=${encodeURIComponent(PROMPT)}">Open the prompt in the editor</a></div>`;
const hide = document.createElement('button');
hide.textContent = 'Hide';
hide.style.cssText = 'margin-top:6px;background:none;border:1px solid rgba(61,250,154,.3);color:#cfeee0;border-radius:8px;padding:2px 8px;cursor:pointer';
hide.onclick = () => card.remove();
card.append(hide);
document.body.append(card);
(window as any).__zron = { ready: true, app, project, spec };
