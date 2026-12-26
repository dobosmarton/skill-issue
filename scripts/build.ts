/** Builds plugin/dist, the only code that gets installed. Pass a folder to build somewhere else. */
import { copyFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { build } from "esbuild";

const root = join(import.meta.dirname, "..");
const outdir = process.argv[2] ?? join(root, "plugin", "dist");

mkdirSync(outdir, { recursive: true });
await build({
  absWorkingDir: root,
  entryPoints: ["src/claude-code/hook.ts"],
  outdir,
  bundle: true,
  // Keeps Effect in a separate file, loaded only when a skill is involved.
  splitting: true,
  chunkNames: "[name]",
  platform: "node",
  format: "esm",
  target: "node22",
  legalComments: "none",
  // Not minified, so the installed code stays readable.
  minify: false,
});
copyFileSync(join(root, "node_modules", "effect", "LICENSE"), join(outdir, "EFFECT-LICENSE"));
