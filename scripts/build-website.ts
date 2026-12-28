/** Builds the website for your own computer into dist/website. */
import { rmSync } from "node:fs";
import { join } from "node:path";
import { buildPage, bundleServer, copyMajestic, ROOT } from "./website-parts.ts";

const outdir = join(ROOT, "dist", "website");

rmSync(outdir, { recursive: true, force: true });
await Promise.all([
  bundleServer("src/web/main.ts", join(outdir, "main.mjs")).then(() => copyMajestic(outdir)),
  buildPage(join(outdir, "page")),
]);
