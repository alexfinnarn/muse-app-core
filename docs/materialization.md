# Materialization map

The core is consumed as a git submodule at `local/core/` in an app repo.
The app does not build from the submodule path directly: `materialize.sh`
copies the files below into the app tree at the **same relative path**,
where the app's build, local server, and the repo→Space port all expect
them. Materialized copies are committed in the app repo like any other
file (that is also what makes the Space port a plain file copy).

| Core file | Materializes to | Notes |
|---|---|---|
| `client/build.mjs` | `client/build.mjs` | |
| `local/space-sdk/build.d.ts` | `local/space-sdk/build.d.ts` | |
| `local/space-sdk/build.js` | `local/space-sdk/build.js` | |
| `local/space-sdk/client.d.ts` | `local/space-sdk/client.d.ts` | |
| `local/space-sdk/client.js` | `local/space-sdk/client.js` | |
| `local/space-sdk/fields.d.ts` | `local/space-sdk/fields.d.ts` | |
| `local/space-sdk/fields.js` | `local/space-sdk/fields.js` | |
| `local/space-sdk/index.d.ts` | `local/space-sdk/index.d.ts` | superset shim: privileged contracts |
| `local/space-sdk/index.js` | `local/space-sdk/index.js` | superset shim |
| `local/space-sdk/package.json` | `local/space-sdk/package.json` | |
| `local/space-sdk/styles.css` | `local/space-sdk/styles.css` | |
| `local/server.ts` | `local/server.ts` | genericized: `LOCAL_ALLOW_SEED`, `LOCAL_MOCK_AGENT`, slug from `space.json` |
| `local/gen-privileged.ts` | `local/gen-privileged.ts` | |
| `local/tsconfig.runtime.json` | `local/tsconfig.runtime.json` | |
| `local/migrate.ts` | `local/migrate.ts` | |
| `local/export-code.mjs` | `local/export-code.mjs` | needs the app's `local/space-sync.json` |
| `local/space-sync.json.example` | `local/space-sync.json` | copy + set `spaceDir` per app; do not materialize over an existing config |
| `templates/ci.yml` | `.github/workflows/ci.yml` | one-time adoption; apps may then diverge deliberately |

Never materialized: `README.md`, `VERSION`, `docs/`, `materialize.sh`,
the core repo's own `.github/workflows/ci.yml`.

## Flatten-on-port rule

Porting an app to its Muse Space (and exporting code back) copies the
materialized files above. It must never copy the `local/core/` submodule
directory, an uninitialized submodule, or `.gitmodules` into a Space.
After a port, probe-verify the materialized files in the Space.
