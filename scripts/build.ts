/** Builds plugin/dist, the only code that gets installed. Pass a folder to build somewhere else. */
import { copyFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { build } from "esbuild";

const root = join(import.meta.dirname, "..");
const outdir = process.argv[2] ?? join(root, "plugin", "dist");

/**
 * Parts of Effect's HTTP client that it loads on demand and that are never needed here: another
 * client, and WebSockets. They would double the size of the installed code.
 */
const NEVER_LOADED = ["*/Undici.js", "*/internal/upgrade.js"];

mkdirSync(outdir, { recursive: true });
await build({
  absWorkingDir: root,
  entryPoints: ["src/claude-code/hook.ts", "src/claude-code/prepare.ts"],
  outdir,
  bundle: true,
  // Keeps almost everything in a separate file, loaded only when a skill is involved.
  splitting: true,
  chunkNames: "[name]",
  external: NEVER_LOADED,
  platform: "node",
  format: "esm",
  target: "node22",
  legalComments: "none",
  // Not minified, so the installed code stays readable.
  minify: false,
});
copyFileSync(join(root, "node_modules", "effect", "LICENSE"), join(outdir, "EFFECT-LICENSE"));
for (const file of ["majestic.txt.gz", "MAJESTIC.md"]) {
  copyFileSync(join(root, "data", file), join(outdir, file));
}
