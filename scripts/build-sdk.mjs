import { build } from "esbuild";
await build({
  entryPoints: ["packages/recorder/index.ts"],
  outfile: "apps/frontend/public/recorder.js",
  bundle: true,
  format: "iife",
  globalName: "SessionReplay",
  target: "es2022",
  minify: true,
  sourcemap: "external",
});
