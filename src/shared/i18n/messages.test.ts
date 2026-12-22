import * as path from "node:path";
import { describe, expect, it } from "vitest";
import { FALLBACK_LANGUAGE, LANGUAGES } from "./languages";
import { isMessageKey, MESSAGES } from "./messages";
import type { MessageKey } from "./messages";
import { appPage } from "../../../scripts/source-pages.mjs";

const english = MESSAGES[FALLBACK_LANGUAGE];
const KEYS = Object.keys(english) as MessageKey[];

/**
 * The `{name}` places of a text.
 * @param text the text
 * @returns the sorted names
 */
function places(text: string): string[] {
  return [...text.matchAll(/\{(\w+)\}/g)].map((match) => match[1] ?? "").toSorted();
}

/**
 * The markers of the rich markup in a text.
 * @param text the text
 * @returns how many `**` and backticks it has
 */
function markers(text: string): { bold: number; code: number } {
  return { bold: text.split("**").length - 1, code: text.split("`").length - 1 };
}

describe.each(LANGUAGES)("the catalogue in %s", (language) => {
  const texts = MESSAGES[language];

  it("has exactly the keys of English (no gap, no leftover)", () => {
    expect(Object.keys(texts).toSorted()).toEqual([...KEYS].toSorted());
  });

  it("has no empty text", () => {
    for (const key of KEYS) expect(texts[key]?.trim(), key).not.toBe("");
  });

  it("uses the same {places} as English", () => {
    for (const key of KEYS) expect(places(texts[key] ?? ""), key).toEqual(places(english[key] ?? ""));
  });

  it("uses the same markup as English", () => {
    for (const key of KEYS) expect(markers(texts[key] ?? ""), key).toEqual(markers(english[key] ?? ""));
  });

  it("has both forms of every plural text", () => {
    for (const key of KEYS.filter((k) => k.endsWith(".one"))) {
      expect(isMessageKey(key.replace(/\.one$/, ".other")), key).toBe(true);
    }
  });
});

describe("isMessageKey", () => {
  it("knows the keys of the catalogue and nothing else", () => {
    expect(isMessageKey("connection.off")).toBe(true);
    expect(isMessageKey("nothing.here")).toBe(false);
    expect(isMessageKey("toString")).toBe(false);
  });
});

describe("the pages of the app", () => {
  const html = appPage(path.join(__dirname, "../../.."));

  it("only name keys of the catalogue", () => {
    const named = [
      ...[...html.matchAll(/data-i18n(?:-rich)?="([^"]+)"/g)].map((match) => match[1] ?? ""),
      ...[...html.matchAll(/data-i18n-attrs="([^"]+)"/g)].flatMap((match) =>
        (match[1] ?? "").split(";").map((entry) => entry.slice(entry.indexOf("=") + 1)),
      ),
    ];
    expect(named.length).toBeGreaterThan(100);
    for (const key of named) expect(isMessageKey(key), key).toBe(true);
  });
});
