/** Builds the website into dist/website: the server, and the page that it serves. */
import { copyFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { build } from "esbuild";
import { build as buildPage } from "vite";

const root = join(import.meta.dirname, "..");
const outdir = join(root, "dist", "website");

rmSync(outdir, { recursive: true, force: true });
await build({
  absWorkingDir: root,
  entryPoints: ["src/web/main.ts"],
  outdir,
  bundle: true,
  platform: "node",
  format: "esm",
  // Runs without a package.json next to it.
  outExtension: { ".js": ".mjs" },
  target: "node22",
  // Some packages are CommonJS and need this function to load Node's own modules.
  banner: {
    js: 'import { createRequire as requireFrom } from "node:module"; const require = requireFrom(import.meta.url);',
  },
});
for (const file of ["majestic.txt.gz", "MAJESTIC.md"]) {
  copyFileSync(join(root, "data", file), join(outdir, file));
}
await buildPage({ configFile: join(root, "vite.config.ts"), logLevel: "warn" });
