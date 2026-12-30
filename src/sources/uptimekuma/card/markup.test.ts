import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

// Only what is special about this card; what every card has to keep is in sourcekit/card/markup.test.ts.
const markup = readFileSync(new URL("./index.html", import.meta.url), "utf8");
const script = readFileSync(new URL("./card.ts", import.meta.url), "utf8");
const styles = readFileSync(new URL("./card.css", import.meta.url), "utf8");

describe("the Uptime Kuma template page", () => {
  it("has every part of a tile and a monitor the page script fills in", () => {
    const wanted = [...script.matchAll(/part\((tile|row), "\.([\w-]+)"\)/g)];
    expect(new Set(wanted.map(([, , name]) => name)).size).toBeGreaterThanOrEqual(10);
    for (const [, element, name] of wanted) {
      const id = element === "tile" ? "tile" : "monitor";
      const template = new RegExp(`<template id="${id}">([\\s\\S]*?)</template>`).exec(markup)?.[1] ?? "";
      expect(template, name).toContain(`class="${name}"`);
    }
  });

  it("uses the variables the page script sets", () => {
    const set = new Set([...script.matchAll(/setProperty\("(--[\w-]+)"/g)].map((match) => match[1]));
    expect([...set]).toEqual(
      expect.arrayContaining([
        "--fill",
        "--cell-gap",
        "--tiles",
        "--chars",
        "--scale",
        "--columns",
        "--rows",
      ]),
    );
    for (const name of set) expect(styles).toContain(`var(${name}`);
  });

  it("has a colour for every tone and every state of a check that is not up", () => {
    for (const tone of ["warn", "critical", "neutral"]) expect(styles).toContain(`[data-tone="${tone}"]`);
    for (const state of ["down", "pending", "maintenance", "unknown"]) {
      expect(styles).toMatch(new RegExp(`\\.cell[^{]*\\[data-state="${state}"\\]`));
    }
  });

  it("has a separate round template with a stroked ring and fitted issue-row template", () => {
    expect(markup).toContain('id="round" class="round"');
    expect(markup).toContain('<svg id="round-ring" viewBox="0 0 480 480"');
    expect(markup).toContain('<template id="round-monitor">');
    expect(styles).toContain("/* include: round.css */");
    expect(script).toContain("setRoundMessage(true)");
    expect(script).toContain("setRoundMessage(false)");
  });

  it("looks like the other cards: near-black page, white glass, two soft glows", () => {
    expect(styles).toContain("--page: #07090d");
    expect(styles).toContain("--panel: rgba(255, 255, 255, 0.04)");
    expect(styles).toMatch(/radial-gradient\([^)]*var\(--ambient\)/);
    expect(styles).toMatch(/radial-gradient\([^)]*var\(--ambient-2\)/);
  });
});
