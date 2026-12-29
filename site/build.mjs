// Builds the website into site/dist: the page, its script, and the card pages of the app as they are, with a small bridge.
//
// Usage: node site/build.mjs [--serve]
//   --serve  rebuild on every request and serve the page on http://localhost:4173/
import { build, context } from "esbuild";
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import { cardMarkup, cardPages, cardStyles } from "../scripts/source-pages.mjs";
import { allowGuide } from "./allow.mjs";
import { lineup } from "./lineup.mjs";
import { setupGuide } from "./setup.mjs";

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

/**
 * Read the texts of the content sources, for everyone who does not run the script: search engines and AI crawlers too.
 * @returns {{ id: string, name: string, shows: string, needs: string }[]} the sources in the order of the list
 */
function sourceTexts() {
  const code = readFileSync(path.join(site, "src", "sources.ts"), "utf8");
  const entry =
    /id: "([a-z]+)",\s+name: "([^"]+)",\s+shows:\s+"([^"]+)",\s+needs: "([^"]+)",(?:\s+neededBy: "([^"]+)",)?/g;
  const found = [...code.matchAll(entry)].map(([, id, name, shows, needs, by]) => ({
    id,
    name,
    shows,
    needs: by ? `${by} needs ${needs}` : `Needs ${needs}`,
  }));
  const expected = code.match(/^ {4}id: "/gm)?.length;
  if (found.length !== expected) throw new Error(`Read ${found.length} of ${expected} sources`);
  return found;
}

/** Copy everything that is not bundled. */
function copyPages() {
  cpSync(path.join(site, "public"), out, { recursive: true });
  cpSync(path.join(root, "assets", "app-icon.svg"), path.join(out, "favicon.svg"));
  const sources = sourceTexts();
  const list = sources.map(
    ({ id, name }) =>
      `<li><button type="button" data-source="${id}" aria-pressed="false">${name}</button></li>`,
  );
  let page = readFileSync(path.join(site, "index.html"), "utf8");
  page = replaced(page, "<!-- names -->", list.join("\n              "));
  const texts = sources.map(
    ({ name, shows, needs }) =>
      `<div><dt>${name}</dt><dd>${shows} <span class="needs">${needs}</span></dd></div>`,
  );
  page = replaced(page, "<!-- sources -->", texts.join("\n                "));
  const features = sources.map(({ name, shows }) => `${name}: ${shows}`);
  page = replaced(page, '"featureList": "sources"', `"featureList": ${JSON.stringify(features)}`);
  page = replaced(page, "<!-- lineup -->", lineup());
  page = replaced(page, "<!-- guide -->", allowGuide());
  page = replaced(page, "<!-- setup -->", setupGuide());
  writeFileSync(path.join(out, "index.html"), page);
  for (const { name, dir } of cardPages(root)) {
    const folder = path.join(out, "cards", name);
    mkdirSync(folder, { recursive: true });
    let card = cardMarkup(dir);
    card = replaced(card, "style-src 'self';", "style-src 'self'; font-src 'self';");
    card = replaced(
      card,
      '<script src="./card.js">',
      '<script src="../bridge.js"></script>\n    <script src="./card.js">',
    );
    writeFileSync(path.join(folder, "index.html"), card);
    const css = cardStyles(dir)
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
