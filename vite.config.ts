import { join } from "node:path";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

/** For the page of the website. The server is built by scripts/build-website.ts. */
export default defineConfig({
  root: join(import.meta.dirname, "src", "web", "page"),
  // The page can then be served from any folder of a site.
  base: "./",
  plugins: [react(), tailwindcss()],
  build: {
    outDir: join(import.meta.dirname, "dist", "website", "page"),
    emptyOutDir: true,
    // Small files would become data: addresses, which the page's security policy blocks.
    assetsInlineLimit: 0,
  },
});
