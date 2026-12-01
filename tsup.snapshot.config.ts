import { defineConfig } from "tsup";

export default defineConfig({
  entry: { snapshot: "src/engine/snapshot.ts" },
  outDir: "dist-analysis",
  format: ["iife"],
  globalName: "AetherAnalysis",
  platform: "node",
  noExternal: ["typescript", "@noble/hashes"],
  external: ["fs", "path", "os", "crypto", "inspector", "perf_hooks", "source-map-support"],
  minify: true,
  target: "es2020",
});
