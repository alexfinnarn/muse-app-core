// Local shim for the build entry of @hatch/space-sdk.
//
// The real SDK's buildClient() refuses to run outside Muse's builder
// (it checks HATCH_SPACES_BUILD_DRIVER=1). This local version performs
// the same bundling the real one does once that guard is passed:
// Bun.build on ./client/index.html -> ./client/dist, minified,
// NODE_ENV=production, asset naming assets/[name]-[hash].[ext], the
// bun-plugin-tailwind plugin, and the post-build pass that re-prefixes
// bare imported-asset URLs to ./assets/... (see the real build.js for
// why). The pdfjs asset copy is omitted: this app does not use the SDK's
// pdf surface, so no output references ./assets/pdfjs/.
import { rm } from "node:fs/promises";
import { basename } from "node:path";
import tailwindPlugin from "bun-plugin-tailwind";

const ENTRY = "./client/index.html";
const OUTDIR = "./client/dist";

export async function buildClient(_options = {}) {
  if (typeof Bun === "undefined" || typeof Bun.build !== "function") {
    throw new Error("buildClient() must run under Bun");
  }
  await rm(OUTDIR, { force: true, recursive: true });
  const result = await Bun.build({
    entrypoints: [ENTRY],
    outdir: OUTDIR,
    minify: true,
    define: {
      "process.env.NODE_ENV": JSON.stringify("production"),
    },
    naming: {
      asset: "assets/[name]-[hash].[ext]",
      chunk: "assets/[name]-[hash].[ext]",
      entry: "[name].[ext]",
    },
    plugins: [tailwindPlugin],
  });
  if (!result.success) {
    for (const log of result.logs) {
      console.error(log);
    }
    throw new Error("buildClient() failed; see logged diagnostics");
  }
  const assetFiles = result.outputs
    .filter((output) => output.kind === "asset")
    .map((output) => basename(output.path));
  for (const output of result.outputs) {
    if (!/\.(js|css|html)$/.test(output.path)) continue;
    let text = await output.text();
    let changed = false;
    for (const name of assetFiles) {
      const bare = `./${name}`;
      if (text.includes(bare)) {
        text = text.split(bare).join(`./assets/${name}`);
        changed = true;
      }
    }
    if (changed) {
      await Bun.write(output.path, text);
    }
  }
}
