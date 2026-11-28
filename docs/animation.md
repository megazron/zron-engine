# Animation

Animation sits on three.js's `AnimationMixer`. Zron adds per-entity animator state, blend trees, IK and retargeting.

## Clips from glTF

```ts
w.add(e, Z.MeshRenderer, { shape: 'model', model: 'hero.glb' });
w.add(e, Z.Animator, { clip: 'Idle' });
```

When the model loads, its clips become available. Change `Animator.clip` to cross-fade to another.

## Blend trees

A 1D blend tree places clips along a parameter:

```ts
w.add(e, Z.Animator, {
  blend: { param: 'speed', points: [
    { clip: 'idle', at: 0 }, { clip: 'walk', at: 2 }, { clip: 'run', at: 5.5 },
  ] },
});
app.animation.state(e)?.set('speed', currentSpeed);
```

Only the two neighbouring clips get weight, the weights add up to 1, and clip phases are kept in step so feet do not slide while blending between walk and run.

## IK

```ts
Z.solveTwoBoneIK(thigh, shin, foot, targetPoint, kneePole);
```

An analytic solver for any two-bone chain (legs, arms). It keeps bone lengths, bends towards the pole and stretches as far as it can towards targets out of reach. Run it after the animation system (in a `late` system with a higher `order`, or in `app.onFrame`).

## Retargeting

```ts
const map = Z.autoBoneMap(sourceBoneNames, targetBoneNames);   // matches 'mixamorig:LeftArm' to 'arm.L' and so on
const clip = Z.retargetClip(sourceClip, map, { rootBone: 'mixamorig:Hips', heightRatio: 0.9 });
```

This renames tracks and scales root motion. It does not solve differing rest poses, so the two rigs need the same rest orientation (T-pose to T-pose). A full rest-pose retarget is on the roadmap.

## The built-in robot

`createRobot()` builds a small skinned robot with 17 bones and five clips (`idle`, `walk`, `run`, `jump`, `fall`). It is a normal `SkinnedMesh`, so three.js tools such as `GLTFExporter` work on it. The samples, the hero on the website and the editor's player all use it.
