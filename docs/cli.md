# CLI and deploying

```sh
npx github:megazron/zron-engine new my-game   # or, once installed: npx zron new my-game
npx zron dev        # dev server, hot reload       --port 5173  --host
npx zron build      # static bundle in dist/        --out dist   --base ./
npx zron preview    # serve the built bundle        --port 4173
```

`zron` is a thin layer over [Vite](https://vite.dev). It sets a relative base path (so the build works in any sub-folder), serves the Draco and Basis decoders in dev, and copies them into the build. If your project has its own `vite.config.ts`, it is used as well.

## Hosting

The build is static files. Anything that serves files works:

- **GitHub Pages**: push `dist/` to a `gh-pages` branch, or use the Pages action (this repo's `.github/workflows/pages.yml` is an example).
- **itch.io**: zip the contents of `dist/` and upload as an HTML5 game.
- **Netlify, Cloudflare Pages, any web server**: point it at `dist/`.

Browsers do not run module scripts from `file://` URLs, so double-clicking `index.html` will not work; use `npx zron preview` to test locally.

## Builds from the editor

The editor's **Build** button makes the same kind of folder (zipped) without any tools installed. See [the editor](editor.html#building).
