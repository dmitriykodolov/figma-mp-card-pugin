import { build, context } from "esbuild";
import { build as buildUI, createServer } from "vite";
import { mkdir } from "node:fs/promises";
const watch = process.argv.includes("--watch");
await mkdir("dist", { recursive: true });
const options = {
  entryPoints: ["src/plugin/main.ts"],
  bundle: true,
  outfile: "dist/code.js",
  target: "es2017",
  platform: "neutral",
  mainFields: ["module", "main"],
  format: "iife",
  minify: true,
  legalComments: "none",
  logLevel: "info",
};
if (watch) {
  const ctx = await context(options);
  await ctx.watch();
  await buildUI({ build: { watch: {} } });
  const server = await createServer({ server: { host: "127.0.0.1" } });
  await server.listen();
  server.printUrls();
} else {
  await build(options);
  await buildUI();
}
