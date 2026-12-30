import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

// Only what is special about this card; what every card has to keep is in ../markup.test.ts.
const markup = readFileSync(new URL("./index.html", import.meta.url), "utf8");
const script = readFileSync(new URL("./card.ts", import.meta.url), "utf8");
const styles = readFileSync(new URL("./card.css", import.meta.url), "utf8");

const present = new Set([...markup.matchAll(/\bid="([^"]+)"/g)].map((match) => match[1]));

describe("the Pi-hole template page", () => {
  it("has the elements the page script builds from a prefix or a position", () => {
    for (const tile of ["total", "blocked", "percent", "domains"]) {
      for (const part of ["value", "foot-left", "foot-right"])
        expect(present.has(`${tile}-${part}`)).toBe(true);
    }
    for (const index of [0, 1, 2, 3, 4]) expect(present.has(`axis-${index}`)).toBe(true);
    for (const list of ["blocked", "permitted", "clients"]) expect(present.has(`list-${list}`)).toBe(true);
  });

  it("uses the prefixes and ids the script asks for", () => {
    const prefixes = [...script.matchAll(/showTile\("(\w+)"/g)].map((match) => match[1]);
    expect(prefixes.toSorted()).toEqual(["blocked", "domains", "percent", "total"]);
    const lists = [...script.matchAll(/showList\("([\w-]+)"/g)].map((match) => match[1]);
    expect(lists.toSorted()).toEqual(["list-blocked", "list-clients", "list-permitted"]);
  });

  it("has a round view with every target of its shared writer", () => {
    for (const id of [
      "round",
      "round-ring",
      "round-graph",
      "round-title-accent",
      "round-title-rest",
      "round-percent-number",
      "round-percent-unit",
      "round-state",
      "round-count",
      "round-total-area",
      "round-total-line",
      "round-blocked-area",
      "round-blocked-line",
    ])
      expect(present.has(id), id).toBe(true);
    expect(styles).toContain("/* include: round.css */");
    expect(styles).toContain("--round-total:");
    expect(styles).toContain("--round-blocked:");
  });

  it("styles what the script marks", () => {
    for (const state of ["ok", "off", "failed", "unknown"]) {
      expect(markup + styles, state).toContain(state === "ok" ? 'data-state="ok"' : `data-state="${state}"`);
    }
  });
});
