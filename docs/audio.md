# Audio

Audio is Web Audio with a small mixer on top.

## Buses

`master` feeds a limiter, and `music`, `sfx`, `ambience` and `ui` feed `master`.

```ts
const audio = app.audio!;
audio.setVolume('music', 0.6);
audio.mute('sfx', true);
```

Browsers keep audio paused until the player clicks or presses a key. Zron resumes it on the first input; call `audio.unlock()` from your own start button too.

## Sound on entities

```ts
w.add(fountain, Z.AudioSource, { synth: 'water', bus: 'ambience', spatial: true, refDistance: 2.5 });
w.add(radio, Z.AudioSource, { clip: 'music/radio.ogg', loop: true, volume: 0.7 });
```

Spatial sources use HRTF panners and follow their entity; the listener follows the active camera.

## One-shots

```ts
audio.playBuffer(await app.assets.load('sfx/hit.ogg'), { at: position, rate: 1.1 });
audio.synth('jump');   // jump, land, step, pickup, chime, thud, click, door, win, error
```

The synth makes short effects from oscillators and filtered noise, so prototypes (and both samples) need no audio files.

## Recording

`audio.output` is a `MediaStream` of the final mix, for recording gameplay with sound.
