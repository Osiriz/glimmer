// Bundles the server with esbuild into dist/.
//
// - Everything the server imports from the Electron package (src/shared and src/core) is bundled, zod included: there is one zod, the Electron package's, resolved from
//   ../node_modules.
// - serialport, usb, playwright-core and pngjs stay external: the runtime stage of the image installs them from
//   server/package.json (serialport and usb load a native binary, playwright-core finds its browser at run time).
// - The boundary plugin fails the build when the bundle reaches Electron, the renderer, the main process
//   or a preload. It never touches the Electron dist/, which `npm run clean` there deletes.
//
// - The configuration page (web/) goes to dist/web/, with its login window: a script for the browser and the HTML of each, and the styles. The styles
//   are the Electron app's own style sheet (src/renderer/styles.css and the editors of the sources, unchanged) followed by web/web.css, which only
//   adds what the page has and the window has not. The script reuses a few renderer modules that need no window
//   (WEB_RENDERER_FILES).
// - The card pages of the offered sources (SOURCE_TABLE) go to dist/templates/<dir>/: their page script is
//   bundled for the Chromium that Playwright pins, index.html and card.css are written with their shared parts (the same
//   files as in the exe, D56).
//
// esbuild does not type-check; `npm run typecheck` (part of `npm run build`) does that with tsc.
// Usage: node scripts/build.mjs [--production]
import { build } from "esbuild";
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import { appStyles, cardMarkup, cardPages, cardStyles } from "../../scripts/source-pages.mjs";
import { writeThirdPartyNotices } from "../../scripts/third-party-notices.mjs";
import { boundaryPlugin } from "../src/build/boundary.ts";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const electronRoot = path.resolve(root, "..");
const production = process.argv.includes("--production");
const { version } = JSON.parse(readFileSync(path.join(root, "package.json"), "utf8"));

// The renderer modules of the Electron app that the page uses: translation of the markup, the dialogs, the badge
// lists and the transfer chart. None of them touches the window or a bridge (the boundary plugin checks what they import).
const WEB_RENDERER_FILES = [
  "src/renderer/i18n.ts",
  "src/renderer/controls/modalDialog.ts",
  "src/renderer/controls/badgeList.ts",
  "src/renderer/controls/transferChartView.ts",
];

// The oldest Node the server supports (`engines` in package.json), the same as NODE_TARGET of the Electron build. The image has Node 26.
const NODE_TARGET = "node24";
// The Chromium of playwright-core 1.66.1 (161.0.8219.4).
const CHROME_TARGET = "chrome161";

// The source table imports the shared modules of the app without file extensions, which Node cannot resolve: esbuild
// bundles it in memory first.
const { outputFiles } = await build({
  absWorkingDir: root,
  entryPoints: ["src/sources/sourceTable.ts"],
  bundle: true,
  write: false,
  format: "esm",
  platform: "node",
});
const { SOURCE_TABLE } = await import(
  `data:text/javascript;base64,${Buffer.from(outputFiles[0].contents).toString("base64")}`
);

const offered = new Set(
  Object.values(SOURCE_TABLE)
    .filter((row) => row.kind === "template")
    .map((row) => row.templateDir),
);
const cards = cardPages(electronRoot).filter(({ name }) => offered.has(name));
if (cards.length !== offered.size) throw new Error("A card page of an offered source is missing.");
// The pages that only the server has (server/pages/<dir>): the gallery and the code for setting up the PIN
// (src/auth/setupCodeView.ts), which is no source. Same output folder.
const serverPageDirs = [
  ...Object.values(SOURCE_TABLE)
    .filter((row) => row.kind === "page")
    .map((row) => row.pageDir),
  "setupcode",
];

/** @type {import("esbuild").BuildOptions} */
const common = {
  absWorkingDir: root,
  bundle: true,
  platform: "node",
  format: "esm",
  target: NODE_TARGET,
  sourcemap: true,
  minify: production,
  legalComments: "none",
  logLevel: "info",
  external: ["serialport", "usb", "playwright-core", "pngjs"],
  plugins: [boundaryPlugin({ electronRoot })],
  // Bundled CommonJS code may call require() for Node built-ins; an ES module has no require of its own.
  banner: {
    js: 'import { createRequire as __glimmerRequire } from "node:module"; const require = __glimmerRequire(import.meta.url);',
  },
};

await Promise.all([
  build({
    ...common,
    entryPoints: ["src/server.ts"],
    outfile: "dist/server.mjs",
    define: { GLIMMER_SERVER_VERSION: JSON.stringify(version) },
  }),
  build({ ...common, entryPoints: ["src/healthcheck.ts"], outfile: "dist/healthcheck.mjs" }),
  // The configuration page and its login window: the scripts for a browser, and a boundary that also forbids src/core.
  ...[
    ["web/ui/main.ts", "dist/web/web.js"],
    ["web/ui/loginMain.ts", "dist/web/login.js"],
  ].map(([entry, outfile]) =>
    build({
      absWorkingDir: root,
      bundle: true,
      platform: "browser",
      format: "iife",
      target: "es2022",
      sourcemap: false,
      minify: production,
      legalComments: "none",
      logLevel: "info",
      plugins: [boundaryPlugin({ electronRoot, forbidCore: true, allowRendererFiles: WEB_RENDERER_FILES })],
      entryPoints: [entry],
      outfile,
    }),
  ),
  ...cards.map(({ name, dir }) =>
    build({
      absWorkingDir: root,
      bundle: true,
      platform: "browser",
      format: "iife",
      target: CHROME_TARGET,
      sourcemap: false,
      minify: production,
      legalComments: "none",
      logLevel: "info",
      plugins: [boundaryPlugin({ electronRoot })],
      entryPoints: [path.join(dir, "card.ts")],
      outfile: `dist/templates/${name}/card.js`,
    }),
  ),
  ...serverPageDirs.map((dir) =>
    build({
      absWorkingDir: root,
      bundle: true,
      platform: "browser",
      format: "iife",
      target: CHROME_TARGET,
      sourcemap: false,
      minify: production,
      legalComments: "none",
      logLevel: "info",
      plugins: [boundaryPlugin({ electronRoot })],
      entryPoints: [path.join(root, "pages", dir, "card.ts")],
      outfile: `dist/templates/${dir}/card.js`,
    }),
  ),
]);

for (const { name, dir } of cards) {
  const out = path.join(root, "dist", "templates", name);
  mkdirSync(out, { recursive: true });
  writeFileSync(path.join(out, "index.html"), cardMarkup(dir));
  writeFileSync(path.join(out, "card.css"), cardStyles(dir));
}
for (const dir of serverPageDirs) {
  const out = path.join(root, "dist", "templates", dir);
  mkdirSync(out, { recursive: true });
  for (const file of ["index.html", "card.css"])
    copyFileSync(path.join(root, "pages", dir, file), path.join(out, file));
}

// The page and the login window are copied unchanged next to the scripts. Their styles are the app's style sheet and the page's additions in
// one file (the server answers with one style sheet).
mkdirSync(path.join(root, "dist", "web"), { recursive: true });
for (const file of ["index.html", "login.html"])
  copyFileSync(path.join(root, "web", file), path.join(root, "dist", "web", file));
writeFileSync(
  path.join(root, "dist", "web", "web.css"),
  `${appStyles(electronRoot)}\n${readFileSync(path.join(root, "web", "web.css"), "utf8")}`,
);

// zod is the only package inside the bundles; the external ones bring their licence files in node_modules.
writeThirdPartyNotices(electronRoot, ["zod"], path.join(root, "dist", "THIRD-PARTY-NOTICES.txt"));
