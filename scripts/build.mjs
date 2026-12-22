// Bundles main, preload and renderer with esbuild.
//
// Why bundle main and preload (instead of emitting them with tsc):
// - The preload runs sandboxed (webPreferences.sandbox: true); there,
//   require() only resolves "electron" and a few built-ins, so any runtime
//   import from src/shared would break an unbundled preload silently.
// - electron-builder ships no devDependencies. Runtime libraries such as zod
//   must therefore be inlined into the bundle, not required at runtime.
//
// esbuild does not type-check; `npm run typecheck` (part of `npm run build`)
// does that with tsc.
//
// Usage: node scripts/build.mjs [--watch] [--production]
//   --watch       rebuild on change (no type check, keep `tsc --watch` alongside)
//   --production  minify the bundles (source maps are still written)
import { context } from "esbuild";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import { cardPages } from "./source-pages.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const watch = process.argv.includes("--watch");
const production = process.argv.includes("--production");

// Runtime versions of the pinned Electron (45.x): Node 24, Chromium 156.
// Update together with the electron devDependency.
const NODE_TARGET = "node24";
const CHROME_TARGET = "chrome156";

/** @type {import("esbuild").BuildOptions} */
const common = {
  absWorkingDir: root,
  bundle: true,
  sourcemap: true,
  minify: production,
  logLevel: "info",
  legalComments: "none",
};

/** @type {import("esbuild").BuildOptions[]} */
const builds = [
  {
    ...common,
    entryPoints: ["src/main.ts"],
    outfile: "dist/main.js",
    platform: "node",
    format: "cjs",
    target: NODE_TARGET,
    external: ["electron"],
  },
  {
    ...common,
    entryPoints: ["src/preload.ts"],
    outfile: "dist/preload.js",
    platform: "node",
    format: "cjs",
    target: [NODE_TARGET, CHROME_TARGET],
    external: ["electron"],
  },
  {
    // Sandboxed preload of the template view (Steam profile card, ...).
    ...common,
    entryPoints: ["src/templatePreload.ts"],
    outfile: "dist/templatePreload.js",
    platform: "node",
    format: "cjs",
    target: [NODE_TARGET, CHROME_TARGET],
    external: ["electron"],
  },
  {
    // Sandboxed preload of the frame page of the website's setup window (D55).
    ...common,
    entryPoints: ["src/setupFramePreload.ts"],
    outfile: "dist/setupFramePreload.js",
    platform: "node",
    format: "cjs",
    target: [NODE_TARGET, CHROME_TARGET],
    external: ["electron"],
  },
  // The page scripts of the cards.
  ...cardPages(root).map(({ name, dir }) => ({
    ...common,
    entryPoints: [path.join(dir, "card.ts")],
    outfile: `dist/templates/${name}/card.js`,
    platform: "browser",
    format: "iife",
    target: CHROME_TARGET,
  })),
  {
    // The worker thread of the Media player source. The media session library is a native module:
    // it cannot be bundled and is loaded from node_modules at runtime (see "build.files").
    ...common,
    entryPoints: ["src/sources/mediaplayer/hostWindows/worker.ts"],
    outfile: "dist/mediaplayerWorker.js",
    platform: "node",
    format: "cjs",
    target: NODE_TARGET,
    external: ["@coooookies/windows-smtc-monitor"],
  },
  {
    ...common,
    entryPoints: ["src/renderer/renderer.ts"],
    outfile: "dist/renderer/renderer.js",
    platform: "browser",
    format: "iife",
    target: CHROME_TARGET,
  },
];

const contexts = await Promise.all(builds.map((options) => context(options)));
if (watch) {
  await Promise.all(contexts.map((ctx) => ctx.watch()));
  console.log("[build] watching for changes …");
} else {
  await Promise.all(contexts.map((ctx) => ctx.rebuild()));
  await Promise.all(contexts.map((ctx) => ctx.dispose()));
}
