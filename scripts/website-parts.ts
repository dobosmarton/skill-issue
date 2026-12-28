/** What the website is made of, wherever it runs. */
import { copyFileSync } from "node:fs";
import { join } from "node:path";
import { build } from "esbuild";
import { build as buildWithVite } from "vite";

export const ROOT = join(import.meta.dirname, "..");

/** Puts a server and all the packages it uses into one file. */
export const bundleServer = async (entryPoint: string, outfile: string): Promise<void> => {
  await build({
    absWorkingDir: ROOT,
    entryPoints: [entryPoint],
    // It ends in .mjs, because it runs without a package.json next to it.
    outfile,
    bundle: true,
    platform: "node",
    format: "esm",
    target: "node22",
    // Some packages are CommonJS and need this function to load Node's own modules.
    banner: {
      js: 'import { createRequire as requireFrom } from "node:module"; const require = requireFrom(import.meta.url);',
    },
  });
};

/** The list of well-known websites, with its license. A server looks for it next to its code. */
export const copyMajestic = (dir: string): void =>
  ["majestic.txt.gz", "MAJESTIC.md"].forEach((file) =>
    copyFileSync(join(ROOT, "data", file), join(dir, file))
  );

export const buildPage = async (outDir: string): Promise<void> => {
  await buildWithVite({
    configFile: join(ROOT, "vite.config.ts"),
    logLevel: "warn",
    build: { outDir },
  });
};
