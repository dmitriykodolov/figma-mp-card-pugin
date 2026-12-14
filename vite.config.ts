import { defineConfig } from "vite";
import { renameSync, existsSync } from "node:fs";
import vue from "@vitejs/plugin-vue";
import { viteSingleFile } from "vite-plugin-singlefile";
export default defineConfig({
  root: "src/ui",
  base: "./",
  plugins: [
    vue(),
    viteSingleFile(),
    {
      name: "ui-filename",
      closeBundle() {
        if (existsSync("dist/index.html"))
          renameSync("dist/index.html", "dist/ui.html");
      },
    },
  ],
  build: {
    outDir: "../../dist",
    emptyOutDir: false,
    target: "es2020",
    assetsInlineLimit: 100000000,
    rolldownOptions: { output: { entryFileNames: "ui.js" } },
  },
});
