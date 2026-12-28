// The pages the content sources bring along: their card, their block of options in the app window and the style sheet of
// their editor.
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
 * A file of a card page with the shared parts it asks for: "include: <file>" in a comment stands for that file of
 * src/sourcekit/card.
 * @param {string} dir the folder of the card page
 * @param {string} file the name of the file
 * @param {RegExp} place the comment, the name of the shared file is its first group
 * @returns {string} the text of the file
 */
function withShared(dir, file, place) {
  const shared = path.join(dir, "..", "..", "..", "sourcekit", "card");
  return readFileSync(path.join(dir, file), "utf8").replace(place, (_comment, name) =>
    readFileSync(path.join(shared, name), "utf8").trimEnd(),
  );
}

/**
 * The page of a card (index.html).
 * @param {string} dir the folder of the card page
 * @returns {string} the page with its shared parts
 */
export function cardMarkup(dir) {
  return withShared(dir, "index.html", /<!-- include: ([\w-]+\.html) -->/gi);
}

/**
 * The style sheet of a card (card.css).
 * @param {string} dir the folder of the card page
 * @returns {string} the style sheet with its shared parts
 */
export function cardStyles(dir) {
  return withShared(dir, "card.css", /\/\* include: ([\w-]+\.css) \*\//gi);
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

/**
 * The style sheet of the app window: src/renderer/styles.css, behind it the one of every source with an editor
 * (src/sources/<name>/editor/editor.css). The server page uses it too.
 * @param {string} root the folder of the Electron package
 * @returns {string} the style sheet
 */
export function appStyles(root) {
  const sources = path.join(root, "src", "sources");
  const editors = readdirSync(sources)
    .toSorted()
    .map((name) => path.join(sources, name, "editor", "editor.css"))
    .filter((file) => existsSync(file));
  return [path.join(root, "src", "renderer", "styles.css"), ...editors]
    .map((file) => readFileSync(file, "utf8"))
    .join("\n");
}
