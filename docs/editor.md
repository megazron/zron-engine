# The editor

The editor is a page in the browser. It edits the same scene format the runtime loads, and play mode runs the real engine in the same tab.

## Layout

- **Hierarchy** (left): every entity. Drag one onto another to parent it; drag to empty space to unparent. Double-click to rename. Right-click for duplicate, disable, save as prefab and delete.
- **Viewport** (centre): orbit with the left mouse button, pan with the right, zoom with the wheel. Click to select. The gizmo moves, rotates or scales the selection.
- **Inspector** (right): the selected entity's name, tags and components. Drag across a number to scrub it, click it to type. With nothing selected it shows the scene's render settings.
- **Assets, Scripts, Console** (bottom): built-in shapes, saved prefabs and imported files; the script editor; and the log.

## Shortcuts

| Key | Action |
| --- | --- |
| W / E / R | Move / rotate / scale gizmo |
| F | Focus the selection |
| Ctrl+D | Duplicate |
| Delete | Delete |
| Ctrl+Z, Ctrl+Y (or Ctrl+Shift+Z) | Undo, redo |
| Ctrl+S | Save the project in this browser |
| Ctrl+P | Play / stop |
| Esc | Stop play mode (first press releases the mouse) |
| F3 | Performance overlay |

## Play mode

Play takes a snapshot of the scene, then runs scripts and physics. Stop restores the snapshot, so nothing you do while playing changes the scene. Undo is off while playing.

If the scene has an entity with the `ThirdPerson` script, play mode uses its camera. Otherwise a `Camera` component marked `main` is used, and with neither the editor camera stays.

## Scripts in the editor

The **Scripts** tab holds project scripts. A new script is a template that calls `zron.defineScript`. Press Ctrl+S in the script editor and the script runs again; any entity using it picks up the new code on its next frame and keeps its `state`. This works in play mode too, which is the quickest way to tune behaviour.

Built-in scripts (`Spin`, `Bob`, `Mover`, `Pickup`, `ThirdPerson`) are always available.

## Assets

Drop `.glb` or `.gltf` files on the viewport (or use **Import files**). They are kept in the browser's IndexedDB with the project and appear in Assets. Drop `.png` or `.jpg` on a selected mesh to use it as its texture, or an `.hdr` to light the scene with it.

## Saving

- **Save** keeps the project in IndexedDB in this browser. The last project opens automatically next time.
- **Export project file** writes one `.zron.json` with the scene, scripts and every imported file inside it. **Import** loads one.

Clearing site data in the browser deletes saved projects, so export anything you want to keep.

## Building

**Build** packs the prebuilt player, your scene, scripts and assets into a zip. Unzip it and upload the folder to GitHub Pages, Netlify, itch.io (as an HTML5 game) or any static host. Browsers do not run module scripts from `file://`, so test it with a local server (`npx vite preview` in the folder, or `python -m http.server`).

## Limits in v0.1

One scene per project, single selection, no prefab override tracking (instances are copies that remember their prefab name), no visual material editor and no animation timeline. See the [roadmap](../index.html#roadmap).
