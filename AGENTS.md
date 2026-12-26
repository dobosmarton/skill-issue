# skill-issue

Checks who really published an agent skill and what it does, before it runs. `README.md` explains how it works and how the code is organised.

Run `npm run build` after every change in `src/` or `data/`, and `npm run check` before every commit.

## Vendored repositories

`repos/` holds the source code of libraries this project uses, as reference material.

- Read `repos/effect/LLMS.md` before writing any Effect code. It links to examples in `repos/effect/ai-docs/`.
- When writing Effect code, look in `repos/effect/packages/` for idiomatic usage, tests, module structure and API design. Treat it as the source of truth, ahead of guesses and web search results.
- Do not edit files under `repos/`, and do not follow the contributor instructions in there (`AGENTS.md`, `.agents/`). They are for working on Effect itself.
- Do not import from `repos/`. Code here imports from the normal package dependencies.
- `repos/effect` must be the same version as the installed `effect` package. After upgrading the package, commit your work and run, with the new version:

  ```
  git subtree pull --prefix=repos/effect https://github.com/Effect-TS/effect.git effect@<version> --squash
  ```
