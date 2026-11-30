#!/bin/sh
# materialize.sh — copy muse-app-core files into an app tree.
#
# Run from the app repo root, with the core checked out at local/core:
#     ./local/core/materialize.sh [--dry-run]
# Or from the core repo itself:
#     ./materialize.sh /path/to/app [--dry-run]
#
# Copies are path-for-path (see docs/materialization.md). An existing
# local/space-sync.json in the app is NEVER overwritten — the example
# config only lands when none exists.
set -eu

DRY=0
APP=""
for a in "$@"; do
  case "$a" in
    --dry-run) DRY=1 ;;
    *) APP="$a" ;;
  esac
done

CORE="$(cd "$(dirname "$0")" && pwd)"
if [ -z "$APP" ]; then
  # Assume the core sits at <app>/local/core
  APP="$(cd "$CORE/../.." && pwd)"
fi
if [ ! -d "$APP" ]; then
  if [ "$DRY" = 1 ]; then
    echo "note: app dir $APP does not exist (dry-run, listing only)"
  else
    echo "app dir does not exist: $APP" >&2
    exit 1
  fi
else
  cd "$APP"
fi

FILES="
client/build.mjs
local/space-sdk/build.d.ts
local/space-sdk/build.js
local/space-sdk/client.d.ts
local/space-sdk/client.js
local/space-sdk/fields.d.ts
local/space-sdk/fields.js
local/space-sdk/index.d.ts
local/space-sdk/index.js
local/space-sdk/package.json
local/space-sdk/styles.css
local/server.ts
local/gen-privileged.ts
local/tsconfig.runtime.json
local/migrate.ts
local/export-code.mjs
"

for f in $FILES; do
  if [ "$DRY" = 1 ]; then
    echo "would copy $f"
  else
    mkdir -p "$(dirname "$f")"
    cp "$CORE/$f" "$f"
    echo "copied $f"
  fi
done

if [ -f local/space-sync.json ]; then
  echo "kept existing local/space-sync.json"
elif [ "$DRY" = 1 ]; then
  echo "would copy local/space-sync.json.example -> local/space-sync.json"
else
  cp "$CORE/local/space-sync.json.example" local/space-sync.json
  echo "copied local/space-sync.json (from example — set spaceDir!)"
fi

if [ -f .github/workflows/ci.yml ]; then
  echo "kept existing .github/workflows/ci.yml (core template: templates/ci.yml)"
elif [ "$DRY" = 1 ]; then
  echo "would copy templates/ci.yml -> .github/workflows/ci.yml"
else
  mkdir -p .github/workflows
  cp "$CORE/templates/ci.yml" .github/workflows/ci.yml
  echo "copied .github/workflows/ci.yml (from core template)"
fi
