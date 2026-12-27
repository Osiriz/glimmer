// Builds the website into site/dist: the page, its script, and the card pages of the app as they are, with a small bridge.
//
// Usage: node site/build.mjs [--serve]
//   --serve  rebuild on every request and serve the page on http://localhost:4173/
import { build, context } from "esbuild";
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import { cardPages } from "../scripts/source-pages.mjs";
import { lineup } from "./lineup.mjs";

const site = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(site, "..");
const out = path.join(site, "dist");
const PORT = 4173;

/** The free fonts that stand in on devices without the fonts of Windows, as in the Docker image. */
const CARD_FONTS = [300, 400, 600, 700]
  .map(
    (weight) =>
      `@font-face{font-family:"Glimmer Card Sans";font-weight:${weight};font-display:swap;src:url("../../fonts/glimmer-card-sans-${weight}.woff2") format("woff2")}`,
  )
  .concat(
    '@font-face{font-family:"Glimmer Card Mono";font-weight:200 700;font-display:swap;src:url("../../fonts/cascadia-mono.woff2") format("woff2")}',
  )
  .join("\n");

/**
 * Replace a text that has to be there, so that a changed page stops the build instead of breaking the website.
 * @param {string} text the whole text
 * @param {string | RegExp} what what to replace
 * @param {string} by what comes in its place
 * @returns {string} the new text
 */
function replaced(text, what, by) {
  const next = text.replace(what, () => by);
  if (next === text) throw new Error(`Not found: ${what}`);
  return next;
}

/** Copy everything that is not bundled. */
function copyPages() {
  cpSync(path.join(site, "public"), out, { recursive: true });
  cpSync(path.join(root, "assets", "app-icon.svg"), path.join(out, "favicon.svg"));
  const names = readFileSync(path.join(site, "src", "sources.ts"), "utf8").matchAll(
    /id: "([a-z]+)",\s+name: "([^"]+)"/g,
  );
  const list = [...names].map(
    ([, id, name]) =>
      `<li><button type="button" data-source="${id}" aria-pressed="false">${name}</button></li>`,
  );
  let page = readFileSync(path.join(site, "index.html"), "utf8");
  page = replaced(page, "<!-- names -->", list.join("\n              "));
  page = replaced(page, "<!-- lineup -->", lineup());
  writeFileSync(path.join(out, "index.html"), page);
  for (const { name, dir } of cardPages(root)) {
    const folder = path.join(out, "cards", name);
    mkdirSync(folder, { recursive: true });
    let card = readFileSync(path.join(dir, "index.html"), "utf8");
    card = replaced(card, "style-src 'self';", "style-src 'self'; font-src 'self';");
    card = replaced(
      card,
      '<script src="./card.js">',
      '<script src="../bridge.js"></script>\n    <script src="./card.js">',
    );
    writeFileSync(path.join(folder, "index.html"), card);
    const css = readFileSync(path.join(dir, "card.css"), "utf8")
      .replaceAll('"Segoe UI", system-ui', '"Segoe UI", "Glimmer Card Sans", system-ui')
      .replaceAll("Consolas, monospace", 'Consolas, "Glimmer Card Mono", monospace');
    writeFileSync(path.join(folder, "card.css"), `${CARD_FONTS}\n${css}`);
  }
}

/** @type {import("esbuild").BuildOptions} */
const options = {
  absWorkingDir: root,
  entryPoints: [
    { in: path.join(site, "src", "main.ts"), out: "main" },
    { in: path.join(site, "styles.css"), out: "styles" },
    { in: path.join(site, "src", "bridge.ts"), out: "cards/bridge" },
    ...cardPages(root).map(({ name, dir }) => ({ in: path.join(dir, "card.ts"), out: `cards/${name}/card` })),
  ],
  outdir: out,
  bundle: true,
  minify: true,
  format: "iife",
  platform: "browser",
  target: ["chrome111", "firefox115", "safari16.4"],
  external: ["fonts/*", "images/*"],
  // Zod would try whether it may compile code, which the security policy of the pages refuses with an error in the console.
  banner: { js: "globalThis.__zod_globalConfig={jitless:true};" },
  legalComments: "none",
  logLevel: "info",
  plugins: [{ name: "pages", setup: (run) => run.onEnd(copyPages) }],
};

rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
if (process.argv.includes("--serve")) {
  const running = await context(options);
  await running.serve({ servedir: out, host: "127.0.0.1", port: PORT });
} else {
  await build(options);
}
