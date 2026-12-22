// The pages the content sources bring along: their card and their block of options in the app window.
// Both builds use it, and the tests that read these pages. A new source needs no entry here.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import * as path from "node:path";

/**
 * The card pages: src/sources/<name>/card.
 * @param {string} root the folder of the Electron package
 * @returns {{ name: string, dir: string }[]} the name of the page (its folder in dist/templates) and its folder, sorted by name
 */
export function cardPages(root) {
  const sources = path.join(root, "src", "sources");
  return readdirSync(sources)
    .map((name) => ({ name, dir: path.join(sources, name, "card") }))
    .filter(({ dir }) => existsSync(path.join(dir, "card.ts")))
    .toSorted((a, b) => (a.name < b.name ? -1 : 1));
}

/**
 * The page of the app window: src/renderer/index.html with the options of every source
 * (src/sources/<name>/options/options.html) at its place, the comment "options: <name>".
 * @param {string} root the folder of the Electron package
 * @returns {string} the page
 */
export function appPage(root) {
  const sources = path.join(root, "src", "sources");
  const optionsOf = (name) => path.join(sources, name, "options", "options.html");
  const placed = new Set();
  const page = readFileSync(path.join(root, "src", "renderer", "index.html"), "utf8").replace(
    /<!-- options: ([a-z]+) -->/g,
    (_comment, name) => {
      placed.add(name);
      return readFileSync(optionsOf(name), "utf8").trimEnd();
    },
  );
  const missing = readdirSync(sources).filter((name) => existsSync(optionsOf(name)) && !placed.has(name));
  if (missing.length > 0) throw new Error(`index.html has no place for the options of: ${missing.join(", ")}`);
  return page;
}
