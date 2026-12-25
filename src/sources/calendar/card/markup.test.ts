import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

// Only what is special about this card; what every card has to keep is in sourcekit/card/markup.test.ts.
const markup = readFileSync(new URL("./index.html", import.meta.url), "utf8");
const script = readFileSync(new URL("./card.ts", import.meta.url), "utf8");
const styles = readFileSync(new URL("./card.css", import.meta.url), "utf8");

describe("the calendar template page", () => {
  it("has every part of a row the page script fills in", () => {
    const template = /<template id="row">([\s\S]*?)<\/template>/.exec(markup)?.[1] ?? "";
    const wanted = new Set([...script.matchAll(/HTMLElement>\("\.([\w-]+)"\)/g)].map((match) => match[1]));
    expect(wanted.size).toBeGreaterThanOrEqual(6);
    for (const name of wanted) expect(template, name).toMatch(new RegExp(`class="${name}"`));
  });

  it("uses the variables the page script sets", () => {
    const set = [...script.matchAll(/setProperty\("(--[\w-]+)"/g)].map((match) => match[1]);
    expect(set).toEqual(expect.arrayContaining(["--columns", "--rows", "--row-scale", "--hero-size"]));
    for (const name of set) expect(styles).toContain(`var(${name}`);
  });

  it("looks like the Clock, LibreHardwareMonitor and RSS: near-black page, white glass, two soft glows", () => {
    expect(styles).toContain("--page: #07090d");
    expect(styles).toContain("--panel: rgba(255, 255, 255, 0.04)");
    expect(styles).toMatch(/radial-gradient\([^)]*var\(--ambient\)/);
    expect(styles).toMatch(/radial-gradient\([^)]*var\(--ambient-2\)/);
  });
});
