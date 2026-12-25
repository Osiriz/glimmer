import { readFileSync } from "node:fs";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import * as z from "zod";

const SERVER = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const VersionSchema = z.object({ version: z.string().min(1) });

// The app and the image are released together (docs/releasing.md), and each reports the version of its own package.
describe("the version", () => {
  it("is the same in both packages and their lock files", () => {
    const versions = ["../package.json", "../package-lock.json", "package.json", "package-lock.json"].map(
      (file) => VersionSchema.parse(JSON.parse(readFileSync(path.join(SERVER, file), "utf8"))).version,
    );
    expect(new Set(versions).size).toBe(1);
  });
});

// The installer writes it into the shortcuts. Windows reads a shortcut with more than 260 characters wrongly: the icon
// and the working directory are lost.
describe("the description of the app", () => {
  it("is short enough for a shortcut", () => {
    const text = readFileSync(path.join(SERVER, "../package.json"), "utf8");
    const { description } = z.object({ description: z.string().min(1) }).parse(JSON.parse(text));
    expect(description.length).toBeLessThanOrEqual(200);
  });
});
