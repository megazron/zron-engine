# Saves

```ts
const saves = new Z.SaveSystem<{ level: number; coins: number }>('my-game', 1);
await saves.save('slot1', { level: 3, coins: 120 });
const file = await saves.load('slot1');   // { game, version, slot, savedAt, data } or null
await saves.slots();                      // ['slot1']
```

## Versions and migrations

When the shape of your save data changes, raise the version and add a migration from the old one:

```ts
const saves = new Z.SaveSystem<{ level: number; coins: number; gems: number }>('my-game', 2)
  .migrate(1, (d) => ({ ...d, gems: 0 }));
```

Loading an old save runs migrations in order. A corrupt or foreign save loads as `null` instead of throwing.

## Storage

`localStorage` is the default. For bigger saves use `new Z.IDBStorage('my-game')` as the third argument; `MemoryStorage` is for tests. Any object with `get`, `set`, `remove` and `keys` works, so a cloud backend can be dropped in.

## Export and import

`saves.export(slot)` returns the save as text and `saves.import(text)` puts it back, so players can back up saves or move them between browsers.
