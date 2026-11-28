import { describe, it, expect } from 'vitest';
import { World, defineComponent, Transform, MeshRenderer, serializeScene, loadScene, makePrefab, registerPrefab, instantiate } from '../../src/engine/index';

const Health = defineComponent('TestHealth', { hp: { kind: 'number', default: 100 }, cache: { kind: 'json', default: null, transient: true } });

describe('World', () => {
  it('creates entities with unique ids and never reuses them', () => {
    const w = new World();
    const a = w.create('a'), b = w.create('b');
    w.destroy(a);
    const c = w.create('c');
    expect(new Set([a, b, c]).size).toBe(3);
    expect(w.exists(a)).toBe(false);
  });

  it('adds components with defaults and keeps instances independent', () => {
    const w = new World();
    const a = w.create(), b = w.create();
    const ta = w.add(a, Transform, { position: [1, 2, 3] });
    const tb = w.add(b, Transform);
    tb.scale[0] = 5;
    expect(ta.position).toEqual([1, 2, 3]);
    expect(ta.scale).toEqual([1, 1, 1]);
    expect(Transform.create().scale).toEqual([1, 1, 1]);
  });

  it('keeps queries live as components change', () => {
    const w = new World();
    const q = w.query([Transform, Health]);
    const e = w.create();
    w.add(e, Transform);
    expect(q.size).toBe(0);
    w.add(e, Health);
    expect(q.size).toBe(1);
    w.setEnabled(e, false);
    expect(q.size).toBe(0);
    w.setEnabled(e, true);
    w.remove(e, Health);
    expect(q.size).toBe(0);
    expect(w.query([Transform, Health])).toBe(q);
  });

  it('supports exclusion queries', () => {
    const w = new World();
    const e1 = w.create(), e2 = w.create();
    w.add(e1, Transform); w.add(e2, Transform); w.add(e2, Health);
    expect([...w.query([Transform], [Health])]).toEqual([e1]);
  });

  it('maintains the hierarchy, refuses cycles, destroys children', () => {
    const w = new World();
    const p = w.create('p'), c = w.create('c', p), g = w.create('g', c);
    expect(w.children(p)).toEqual([c]);
    w.setParent(p, g);
    expect(w.parent(p)).toBe(0);
    expect(w.descendants(p)).toEqual([p, c, g]);
    w.setEnabled(p, false);
    expect(w.isEnabled(g)).toBe(false);
    w.destroy(p);
    expect(w.exists(g)).toBe(false);
  });

  it('runs systems by phase and order', () => {
    const w = new World();
    const log: string[] = [];
    w.addSystem({ name: 'b', order: 2, run: () => log.push('b') });
    w.addSystem({ name: 'a', order: 1, run: () => log.push('a') });
    w.addSystem({ name: 'f', phase: 'fixed', run: () => log.push('f') });
    w.step(1 / 60);
    expect(log).toEqual(['f', 'a', 'b']);
  });
});

describe('scenes and prefabs', () => {
  it('round-trips a scene and skips transient fields', () => {
    const w = new World();
    const p = w.create('Parent');
    w.add(p, Transform, { position: [1, 0, 0] });
    const c = w.create('Child', p);
    w.add(c, MeshRenderer, { color: '#ff0000' });
    w.add(c, Health, { hp: 3, cache: { big: true } });
    w.tag(c, 'enemy');
    w.setEnabled(c, false);
    const s = serializeScene(w, 'test');
    expect(s.entities[1].components.TestHealth).toEqual({ hp: 3 });
    const w2 = new World();
    const map = loadScene(w2, JSON.parse(JSON.stringify(s)));
    const c2 = map.get(c)!;
    expect(w2.name(c2)).toBe('Child');
    expect(w2.parent(c2)).toBe(map.get(p));
    expect(w2.get(c2, MeshRenderer)!.color).toBe('#ff0000');
    expect(w2.hasTag(c2, 'enemy')).toBe(true);
    expect(w2.selfEnabled(c2)).toBe(false);
  });

  it('keeps ids when asked (editor undo)', () => {
    const w = new World();
    const a = w.create('a'); w.create('b'); const c = w.create('c');
    w.destroy(a);
    const s = serializeScene(w);
    const w2 = new World();
    loadScene(w2, s, { keepIds: true });
    expect(w2.exists(c)).toBe(true);
    expect(w2.name(c)).toBe('c');
  });

  it('instantiates prefabs with overrides', () => {
    const w = new World();
    const root = w.create('Crate');
    w.add(root, Transform);
    const lid = w.create('Lid', root);
    w.add(lid, Transform, { position: [0, 1, 0] });
    registerPrefab(makePrefab(w, root));
    const copy = instantiate(w, 'Crate', { Transform: { position: [5, 0, 0] } });
    expect(w.get(copy, Transform)!.position).toEqual([5, 0, 0]);
    expect(w.children(copy).length).toBe(1);
    expect(w.prefabOf(copy)).toBe('Crate');
    expect(w.get(w.children(copy)[0], Transform)!.position).toEqual([0, 1, 0]);
  });
});
