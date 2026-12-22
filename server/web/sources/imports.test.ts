import { readdirSync, readFileSync } from "node:fs";
import * as path from "node:path";
import { expect, it } from "vitest";

// The form of a source knows no other source, like the source itself (src/sources/imports.test.ts).
const DIR = import.meta.dirname;
const NAMES = readdirSync(DIR, { withFileTypes: true })
  .filter((entry) => entry.isDirectory())
  .map((entry) => entry.name);

it.each(NAMES)("the form of %s imports from no other source", (name) => {
  const foreign = readdirSync(path.join(DIR, name)).flatMap((file) =>
    [...readFileSync(path.join(DIR, name, file), "utf8").matchAll(/from "([^"]+)"/g)]
      .map(([, target = ""]) => target)
      .filter((target) => {
        const source =
          /\/src\/sources\/([^/]+)/.exec(target)?.[1] ?? /^\.\.\/(?!\.\.)([^/]+)/.exec(target)?.[1];
        return source !== undefined && source !== name;
      }),
  );
  expect(foreign).toEqual([]);
});
