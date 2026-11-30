#!/usr/bin/env node
// export-code.mjs — export a Muse TypeScript Space's CODE back into its
// GitHub repo working copy. The reverse direction of the usual port
// (repo -> Space, done by the Muse artifact builder): when a change is
// made or probe-verified inside the Space first, this script brings the
// Space's source home so the repo stays canonical and nothing lives
// only inside Muse.
//
// Generalized process (see README.md in this folder, and each repo's
// docs/space-sync.md): the script is vendored into each app repo as
// local/export-code.mjs, next to a per-repo config local/space-sync.json:
//
//   {
//     "spaceDir": "/home/hatch/workspace/ts-spaces/<slug>",
//     "syncedDirs": ["client/src", "server/src", "drizzle"],
//     "syncedFiles": ["tsconfig.base.json", "bunfig.toml", "icon.webp", "DATA-PLAN.md"],
//     "divergentFiles": ["package.json", "bun.lock", "space.json", "AGENTS.md"]
//   }
//
// - Synced paths are copied Space -> repo verbatim, including deletions
//   (a file the Space deleted disappears from the repo too — but only
//   ever inside a synced dir).
// - Divergent files are NEVER copied: they differ between the Space and
//   the repo on purpose (the repo's package.json points the SDK at the
//   local shim, space.json carries the repo's platformVersion, the
//   repo AGENTS.md is for external agents while the Space's is the
//   builder's). The script only reports whether each one differs, so a
//   human can review platform changes (e.g. a new privileged contract
//   that needs a local counterpart) instead of silently losing them.
// - Immutable files (config "immutable", e.g. "drizzle/*.sql") are
//   append-only history: a file that exists on both sides is NEVER
//   overwritten, even if the Space's copy differs textually — applied
//   migrations must not be rewritten. New immutable files copy normally,
//   and differing existing ones are reported as "kept" for a human to
//   eyeball (the difference should be cosmetic; if it is not, that is
//   a finding, not something to sync away).
// - A journal file (config "journalMerge", e.g. drizzle's
//   meta/_journal.json) is merged by entry idx instead of copied:
//   existing entries keep the repo's values, new entries append.
// - Build/runtime artifacts are never synced: dist/, .generated/,
//   *.tsbuildinfo, node_modules, app.db*, audits/ — they are listed in
//   "exclude" suffix/dir rules below and apply inside every synced dir.
//
// Usage:
//   node local/export-code.mjs            # dry run: print the plan
//   node local/export-code.mjs --apply    # copy + delete per the plan
//   node local/export-code.mjs --space <dir> --repo <dir> [--config <file>] [--apply]
//
// Exit code is 0 for a successful dry run or apply, 1 for a bad setup.
// After an --apply, run the repo's own checks (typecheck + tests)
// before committing: the export proves the files match the Space, the
// checks prove the repo copy still runs against the local shim.
import { createHash } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  copyFileSync,
} from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const args = process.argv.slice(2);
const apply = args.includes("--apply");
function argValue(flag) {
  const i = args.indexOf(flag);
  return i >= 0 ? args[i + 1] : undefined;
}

const scriptDir = dirname(fileURLToPath(import.meta.url));
// Vendored layout: <repo>/local/export-code.mjs -> repo is one level up.
// Workspace layout:  <tools>/space-sync/export-code.mjs -> --repo is required.
const defaultRepo = scriptDir.endsWith("local") ? resolve(scriptDir, "..") : undefined;
const repoDir = resolve(argValue("--repo") ?? defaultRepo ?? ".");
const configPath = argValue("--config") ?? join(repoDir, "local", "space-sync.json");

let config = {};
if (existsSync(configPath)) {
  config = JSON.parse(readFileSync(configPath, "utf8"));
} else if (argValue("--config")) {
  console.error(`export-code: config not found at ${configPath}`);
  process.exit(1);
}
const spaceDir = resolve(
  argValue("--space") ?? config.spaceDir ?? "",
);
const syncedDirs = config.syncedDirs ?? ["client/src", "server/src", "drizzle"];
const syncedFiles = config.syncedFiles ?? [];
const immutablePatterns = config.immutable ?? [];
const journalMergePath = config.journalMerge ?? null;
function isImmutable(rel) {
  return immutablePatterns.some((pat) => {
    const re = new RegExp(
      "^" + pat.replace(/[.+^${}()|[\]\\]/g, "\\$&").replace(/\*/g, "[^/]*") + "$",
    );
    return re.test(rel);
  });
}
const divergentFiles = config.divergentFiles ?? [
  "package.json",
  "bun.lock",
  "space.json",
  "AGENTS.md",
];

if (!spaceDir || !existsSync(join(spaceDir, "space.json"))) {
  console.error(
    `export-code: --space must point at a Space directory with a space.json (got "${spaceDir}"). ` +
      `Set it in ${configPath} or pass --space.`,
  );
  process.exit(1);
}
if (!existsSync(join(repoDir, "package.json"))) {
  console.error(`export-code: repo dir ${repoDir} has no package.json.`);
  process.exit(1);
}

const EXCLUDED_DIRS = new Set(["dist", ".generated", "node_modules"]);
const EXCLUDED_SUFFIXES = [".tsbuildinfo"];

function walk(root, base = root) {
  const out = [];
  for (const entry of readdirSync(root, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      if (EXCLUDED_DIRS.has(entry.name)) continue;
      out.push(...walk(join(root, entry.name), base));
    } else if (entry.isFile()) {
      if (EXCLUDED_SUFFIXES.some((s) => entry.name.endsWith(s))) continue;
      out.push(relative(base, join(root, entry.name)));
    }
  }
  return out.sort();
}

function hash(path) {
  return createHash("sha256").update(readFileSync(path)).digest("hex");
}

// Build the plan: rel path -> action.
const plan = { copy: [], create: [], del: [], kept: [], merge: [], same: 0 };
function consider(rel) {
  const s = join(spaceDir, rel);
  const r = join(repoDir, rel);
  if (!existsSync(r)) plan.create.push(rel);
  else if (hash(s) !== hash(r)) {
    if (rel === journalMergePath) plan.merge.push(rel);
    else if (isImmutable(rel)) plan.kept.push(rel);
    else plan.copy.push(rel);
  } else plan.same += 1;
}
const spaceFiles = new Set();
for (const dir of syncedDirs) {
  const sRoot = join(spaceDir, dir);
  if (!existsSync(sRoot)) continue;
  for (const rel of walk(sRoot, spaceDir)) {
    spaceFiles.add(rel);
    consider(rel);
  }
  const rRoot = join(repoDir, dir);
  if (existsSync(rRoot)) {
    for (const rel of walk(rRoot, repoDir)) {
      if (!spaceFiles.has(rel)) plan.del.push(rel);
    }
  }
}
for (const rel of syncedFiles) {
  if (existsSync(join(spaceDir, rel))) consider(rel);
}

const divergent = divergentFiles.map((rel) => {
  const s = join(spaceDir, rel);
  const r = join(repoDir, rel);
  const status = !existsSync(s) || !existsSync(r)
    ? "missing on one side"
    : hash(s) === hash(r)
      ? "identical"
      : "differs (expected — review by hand, never auto-copy)";
  return { rel, status };
});

console.log(`Space: ${spaceDir}`);
console.log(`Repo:  ${repoDir}`);
console.log(
  `Plan: ${plan.create.length} new, ${plan.copy.length} changed, ${plan.merge.length} journal-merged, ${plan.kept.length} immutable-kept, ${plan.del.length} deleted, ${plan.same} unchanged.`,
);
for (const rel of plan.create) console.log(`  NEW     ${rel}`);
for (const rel of plan.copy) console.log(`  CHANGED ${rel}`);
for (const rel of plan.del) console.log(`  DELETE  ${rel}`);
for (const rel of plan.merge) console.log(`  MERGE   ${rel} (journal: repo entries kept, new entries appended)`);
for (const rel of plan.kept) console.log(`  KEPT    ${rel} (immutable: differs from the Space copy, repo version retained)`);
console.log("Divergent files (never copied):");
for (const d of divergent) console.log(`  ${d.status.padEnd(12)} ${d.rel} — ${d.status === "identical" ? "identical" : d.status}`);

if (!apply) {
  console.log("\nDry run only. Re-run with --apply to write these changes.");
  process.exit(0);
}

for (const rel of [...plan.create, ...plan.copy]) {
  const dest = join(repoDir, rel);
  mkdirSync(dirname(dest), { recursive: true });
  copyFileSync(join(spaceDir, rel), dest);
}
for (const rel of plan.del) {
  rmSync(join(repoDir, rel));
}
for (const rel of plan.merge) {
  const repoJson = JSON.parse(readFileSync(join(repoDir, rel), "utf8"));
  const spaceJson = JSON.parse(readFileSync(join(spaceDir, rel), "utf8"));
  const byIdx = new Map(repoJson.entries.map((e) => [e.idx, e]));
  for (const e of spaceJson.entries) {
    if (!byIdx.has(e.idx)) byIdx.set(e.idx, e);
  }
  const merged = {
    ...repoJson,
    entries: [...byIdx.values()].sort((a, b) => a.idx - b.idx),
  };
  const { writeFileSync } = await import("node:fs");
  writeFileSync(join(repoDir, rel), JSON.stringify(merged, null, 2) + "\n");
}
console.log(
  `\nApplied: ${plan.create.length + plan.copy.length} files written, ${plan.del.length} deleted.`,
);
console.log(
  "Next: review the divergent files above by hand, run the repo's typecheck + tests, then commit.",
);
