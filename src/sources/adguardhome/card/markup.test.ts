import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

// Only what is special about this card; what every card has to keep is in src/sourcekit/card/markup.test.ts.
const markup = readFileSync(new URL("./index.html", import.meta.url), "utf8");
const script = readFileSync(new URL("./card.ts", import.meta.url), "utf8");
const styles = readFileSync(new URL("./card.css", import.meta.url), "utf8");

const present = new Set([...markup.matchAll(/\bid="([^"]+)"/g)].map((match) => match[1]));

describe("the AdGuard Home template page", () => {
  it("has the elements the page script builds from a prefix or a position", () => {
    for (const tile of ["total", "blocked", "threats", "adult"]) {
      for (const part of ["value", "foot"]) expect(present.has(`${tile}-${part}`)).toBe(true);
    }
    for (const index of [0, 1, 2, 3, 4]) expect(present.has(`axis-${index}`)).toBe(true);
    for (const list of ["blocked", "queried", "clients", "upstreams"]) {
      expect(present.has(`list-${list}`)).toBe(true);
    }
  });

  it("uses the prefixes and ids the script asks for", () => {
    const prefixes = [...script.matchAll(/showTile\("(\w+)"/g)].map((match) => match[1]);
    expect(prefixes.toSorted()).toEqual(["adult", "blocked", "threats", "total"]);
    const lists = [...script.matchAll(/showList\("([\w-]+)"/g)].map((match) => match[1]);
    expect(lists.toSorted()).toEqual(["list-blocked", "list-clients", "list-queried", "list-upstreams"]);
  });

  it("styles what the script marks", () => {
    for (const state of ["ok", "paused", "off", "unknown"]) {
      expect(markup + styles, state).toContain(`data-state="${state}"`);
    }
  });

  it("offers nothing to click: a display has no pointer", () => {
    expect(markup).not.toMatch(/<(?:a|button|input|select|details)\b/);
  });
});
