# Contributing

Thanks for looking. Zron Engine is built by one person (me), so the rules are short.

## Ways to help

- **Bug reports** are the most useful thing. Say what you did, what you expected, what happened, and your browser,
  OS and GPU. A project file (Project > Export) or a prompt for Text to Game that shows the problem is gold.
- **Small fixes** (typos, docs, a clear bug) can go straight to a pull request.
- **Bigger changes** (a new system, an API change): open an issue first, so the shape is agreed before you
  spend the time.

## Working on it

```sh
git clone https://github.com/megazron/zron-engine
cd zron-engine
npm install
npm run dev          # site, editor, samples and examples on http://localhost:5190
```

Before a pull request, run what CI runs:

```sh
npm run typecheck
npm test             # unit tests (vitest)
npm run build
npm run smoke        # headless browser checks of samples, editor, site and Text to Game
```

If you change the game spec, regenerate the published schema with `UPDATE_SCHEMA=1 npx vitest run`.

## Rules for code and content

- TypeScript, strict. Keep modules small and the public API documented (TypeDoc reads the comments).
- No dependencies that need an account, a key or a payment, and nothing that calls a paid service. The engine
  must work for free, in a browser, offline.
- Assets in the repository must be CC0, MIT or Apache-2.0, and logged with their source in the pull request.
  No AI-generated art. The built-in art is drawn in code on purpose.
- Do not copy other engines' code, UI, icons, names or documentation text. Feature ideas are fine; their
  expression is theirs.
- Claims in docs must be true and measured: if a number is in the docs, say on what hardware it was measured.

## Licence

By contributing you agree that your contribution is licensed under the MIT licence of this project.
