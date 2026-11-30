# muse-app-core

Shared infrastructure for Muse full-stack TypeScript apps (the pattern
proven by People & Organizations and Alex's Muse Dash). This repo is the
**infrastructure core only** — no domain code, no UI component library
(rule of three: a UI primitive joins the core only when a third app
repeats it).

Spec: `muse-app-template/TEMPLATE_SPEC.md` §9 (in the template workspace).

## How apps consume this

Apps pull this repo in as a **git submodule pinned to a tag/commit**:

```sh
git submodule add https://github.com/alexfinnarn/muse-app-core local/core
git -C local/core checkout v0.1.0   # pin deliberately; bumps are commits
./local/core/materialize.sh         # copy core paths into the app tree
```

`materialize.sh` copies each core file to the same relative path in the
app (see `docs/materialization.md` for the map). The copies are what the
app builds and what gets ported to its Muse Space.

**Flatten on port (the one hard rule):** a Muse Space is a copy of files
in; it cannot follow a `.gitmodules` pointer. Port/export tooling must
port the *materialized copies*, never the submodule directory or
`.gitmodules` itself, and probe-verification after a port checks the
materialized files, not the pointer.

## Contents (paths mirror the app layout)

| Core path | App path | Source |
|---|---|---|
| `client/build.mjs` | `client/build.mjs` | byte-identical in both proven apps |
| `local/space-sdk/*` | `local/space-sdk/*` | Dash superset shim (adds privileged contracts) |
| `local/server.ts` | `local/server.ts` | Dash version, genericized (see below) |
| `local/gen-privileged.ts` | `local/gen-privileged.ts` | Dash |
| `local/tsconfig.runtime.json` | `local/tsconfig.runtime.json` | Dash |
| `local/migrate.ts` | `local/migrate.ts` | byte-identical in both proven apps |
| `local/export-code.mjs` | `local/export-code.mjs` | Dash (config-driven, generic) |
| `local/space-sync.json.example` | `local/space-sync.json` | per-app config — fill in `spaceDir` |
| `templates/ci.yml` | `.github/workflows/ci.yml` | merged P&O + Dash CI (see file header) |

## Genericizations vs. the Dash source (v0.1.0)

`local/server.ts` was taken from the Dash and genericized per spec §2:

- Seed gate env: `MUSE_DASH_ALLOW_SEED` → **`LOCAL_ALLOW_SEED`**. An
  adopting app's privileged seed gate must check `LOCAL_ALLOW_SEED`
  (the hosted Space never sets it).
- Mock-agent env: `MUSE_DASH_MOCK_AGENT` → **`LOCAL_MOCK_AGENT`**.
- The local viewer's slug is read from the app's own `space.json`
  instead of a hardcoded Dash slug.
- Dash-specific comments (seedDash, sendSuggestion, …) rewritten generically.

Until an app adopts the core, its in-tree copies remain canonical for
that app. Adoption of the Dash will need the two env renames above in
its server actions — recorded here so it is a known step, not a surprise.

## Updating the core

1. Change the file here, on a branch; say which apps are affected.
2. Tag a new version (`vX.Y.Z`) — apps pin tags, not floating `main`.
3. In each app: bump the submodule pin, run `./local/core/materialize.sh`,
   typecheck + build + tests, commit the bump as its own commit.

## Version

See `VERSION`. Current: **0.1.0** — initial extraction from the Dash
(superset) and P&O, 2026-11-30.
