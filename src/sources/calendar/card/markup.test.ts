import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

// Only what is special about this card; what every card has to keep is in sourcekit/card/markup.test.ts.
const markup = readFileSync(new URL("./index.html", import.meta.url), "utf8");
const script = readFileSync(new URL("./card.ts", import.meta.url), "utf8");
const styles = readFileSync(new URL("./card.css", import.meta.url), "utf8");

describe("the calendar template page", () => {
  it("has every part of a row the page script fills in", () => {
    const templates = ["row", "round-row"].map(
      (id) => new RegExp(`<template id="${id}">([\\s\\S]*?)<\\/template>`).exec(markup)?.[1] ?? "",
    );
    const wanted = new Set([...script.matchAll(/HTMLElement>\("\.([\w-]+)"\)/g)].map((match) => match[1]));
    expect(wanted.size).toBeGreaterThanOrEqual(6);
    for (const name of wanted)
      expect(
        templates.some((template) => template.includes(`class="${name}"`)),
        name,
      ).toBe(true);
  });

  it("uses the variables the page script sets", () => {
    const set = [...script.matchAll(/setProperty\("(--[\w-]+)"/g)].map((match) => match[1]);
    expect(set).toEqual(expect.arrayContaining(["--columns", "--rows", "--row-scale", "--hero-size"]));
    for (const name of set) expect(styles).toContain(`var(${name}`);
  });

  it("has a separate round view and a template for its compact event rows", () => {
    expect(markup).toContain('id="round" class="round"');
    expect(markup).toContain('<svg id="round-ring" viewBox="0 0 480 480"');
    expect(markup).toContain('<template id="round-row">');
    expect(styles).toContain("/* include: round.css */");
    expect(script).toContain("setRoundMessage(true)");
    expect(script).toContain("setRoundMessage(false)");
  });

  it("divides the page again when the display is turned, though the texts are the same", () => {
    const resize = script.slice(script.indexOf('addEventListener("resize"'));
    expect(resize).toMatch(/current = null;\s*showAgenda\(currentAgenda\)/);
  });

  it("looks like the Clock, LibreHardwareMonitor and RSS: near-black page, white glass, two soft glows", () => {
    expect(styles).toContain("--page: #07090d");
    expect(styles).toContain("--panel: rgba(255, 255, 255, 0.04)");
    expect(styles).toMatch(/radial-gradient\([^)]*var\(--ambient\)/);
    expect(styles).toMatch(/radial-gradient\([^)]*var\(--ambient-2\)/);
  });
});
