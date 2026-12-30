import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

// Only what is special about this card; what every card has to keep is in ../markup.test.ts.
const markup = readFileSync(new URL("./index.html", import.meta.url), "utf8");
const script = readFileSync(new URL("./card.ts", import.meta.url), "utf8");
const styles = readFileSync(new URL("./card.css", import.meta.url), "utf8");
const view = readFileSync(new URL("../view.ts", import.meta.url), "utf8");

const present = new Set([...markup.matchAll(/\bid="([^"]+)"/g)].map((match) => match[1]));

describe("the OpenRouter template page", () => {
  it("includes a separate round template and its budget state hooks", () => {
    expect(present.has("round")).toBe(true);
    for (const id of [
      "round-strokes",
      "round-cost",
      "round-percent",
      "round-tokens",
      "round-balance",
      "round-status",
      "round-arcs",
      "round-bars",
      ...Array.from({ length: 7 }, (_unused, index) => `round-bar-${index}`),
    ])
      expect(present.has(id), id).toBe(true);
    expect(styles).toContain("/* include: round.css */");
    expect(script).toContain("showRoundUsage(view)");
  });

  it("defines every custom property used by the round view", () => {
    const used = new Set([...view.matchAll(/var\(--([\w-]+)/g)].map((match) => match[1]));
    const defined = new Set([...styles.matchAll(/--([\w-]+)\s*:/g)].map((match) => match[1]));
    expect([...used].filter((name) => !defined.has(name))).toEqual([]);
    expect(view).not.toContain("var(--over-budget)");
  });

  it("has the elements the page script builds from a position", () => {
    for (let index = 0; index < 7; index++) {
      expect(present.has(`bar-${index}`), `bar-${index}`).toBe(true);
      expect(present.has(`bar-label-${index}`), `bar-label-${index}`).toBe(true);
    }
    expect(present.has("bar-7")).toBe(false);
  });

  it("styles the states the script marks", () => {
    expect(markup).toContain('data-state="ok"');
    expect(styles).toContain('[data-state="stale"]');
    for (const kind of ["today", "peak"]) expect(styles).toContain(`[data-kind="${kind}"]`);
    expect(styles).toContain("[data-hidden]");
    expect(script).toContain('"data-hidden"');
  });

  it("has a layout for both orientations", () => {
    expect(styles).toContain("orientation: landscape");
    expect(markup).toContain("portrait-only");
    expect(markup).toContain("landscape-only");
  });
});
