import { join } from "node:path";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

/** For the page of the website. The scripts that build the website say where it goes. */
export default defineConfig({
  root: join(import.meta.dirname, "src", "web", "page"),
  // The page can then be served from any folder of a site.
  base: "./",
  plugins: [react(), tailwindcss()],
  build: {
    emptyOutDir: true,
    // Small files would become data: addresses, which the page's security policy blocks.
    assetsInlineLimit: 0,
  },
});
