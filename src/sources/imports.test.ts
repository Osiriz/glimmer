import { readdirSync, readFileSync } from "node:fs";
import * as path from "node:path";
import { describe, expect, it } from "vitest";

// A content source knows no other one (D88): what two of them need belongs to src/sourcekit or src/shared. The folders
// are read from the disk, so a new source is checked without an entry here.
const SRC = path.join(__dirname, "..");
const SOURCES = readdirSync(__dirname, { withFileTypes: true })
  .filter((entry) => entry.isDirectory())
  .map((entry) => entry.name);

/**
 * The content source a file belongs to.
 * @param file the absolute path
 * @returns the name of its folder, null for a file outside of the sources
 */
function sourceOf(file: string): string | null {
  const [name = ""] = path.relative(__dirname, file).split(path.sep);
  return SOURCES.includes(name) ? name : null;
}

/**
 * The files of a folder that name a file of a content source other than their own, in an import, a mock or a URL.
 * @param folder the folder below src/
 * @returns one line per finding, "file -> path"
 */
function foreignImports(folder: string): string[] {
  const root = path.join(SRC, folder);
  return readdirSync(root, { recursive: true, encoding: "utf8" })
    .filter((name) => /\.(?:ts|css|html)$/.test(name))
    .flatMap((name) => {
      const file = path.join(root, name);
      return [...readFileSync(file, "utf8").matchAll(/["'(](\.\.?\/[^"'()\s]+)["')]/g)]
        .map((match) => match[1] ?? "")
        .filter((target) => {
          const source = sourceOf(path.resolve(path.dirname(file), target));
          return source !== null && source !== sourceOf(file);
        })
        .map((target) => `${folder}/${name.split(path.sep).join("/")} -> ${target}`);
    });
}

describe("the borders between the content sources", () => {
  it("finds the source folders", () => {
    expect(SOURCES).toContain("steam");
  });

  it("recognizes an import from a source", () => {
    expect(foreignImports("shared")).toContain("shared/settings.ts -> ../sources/clock/settings");
  });

  it.each(SOURCES)("%s imports from no other source", (name) => {
    expect(foreignImports(`sources/${name}`)).toEqual([]);
  });

  it.each(["core", "sourcekit"])("%s imports from no source", (folder) => {
    expect(foreignImports(folder)).toEqual([]);
  });
});
