import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { cardPalette } from "../../../sourcekit/cardPalette";
import { RSS_PAGE_SIZE } from "../view";

// Only what is special about this card; what every card has to keep is in ../markup.test.ts.
const markup = readFileSync(new URL("./index.html", import.meta.url), "utf8");
const script = readFileSync(new URL("./card.ts", import.meta.url), "utf8");
const styles = readFileSync(new URL("./card.css", import.meta.url), "utf8");

describe("the RSS template page", () => {
  it("has every part of an entry row the page script fills in", () => {
    const template = /<template id="entry">([\s\S]*?)<\/template>/.exec(markup)?.[1] ?? "";
    const wanted = new Set(
      [...script.matchAll(/querySelector<HTMLElement>\("\.([\w-]+)"\)/g)].map((m) => m[1]),
    );
    expect(wanted.size).toBeGreaterThanOrEqual(5);
    for (const name of wanted) expect(template, name).toMatch(new RegExp(`class="${name}"`));
  });

  it("lays the page out in at least as many rows as the smallest page holds", () => {
    // card.css defaults to 3 rows and card.ts sets --rows from the measured page layout.
    expect(styles).toContain(`var(--rows, ${RSS_PAGE_SIZE})`);
    expect(script).toContain('"--rows"');
  });

  it("paints the soft two-colour gradient with the variables the palette sets", () => {
    expect(styles).toMatch(/radial-gradient\([^)]*var\(--ambient\)/);
    expect(styles).toMatch(/radial-gradient\([^)]*var\(--ambient-2\)/);
    expect(Object.keys(cardPalette({ hue: 1, hue2: 2, theme: "dark" }))).toEqual(
      expect.arrayContaining(["--ambient", "--ambient-2"]),
    );
  });

  it("colours icons and sublines with the secondary accent variants the palette sets", () => {
    expect(styles).toMatch(/color: var\(--icon-2\)/);
    expect(styles).toMatch(/color: var\(--subline-2\)/);
    expect(Object.keys(cardPalette({ hue: 1, hue2: 2, theme: "dark" }))).toEqual(
      expect.arrayContaining(["--icon-2", "--subline-2"]),
    );
  });

  it("lays the entries on the same near-transparent white glass as the tiles of the Clock", () => {
    expect(styles).toContain("--page: #07090d");
    expect(styles).toContain("--panel: rgba(255, 255, 255, 0.04)");
    expect(styles).toContain("--panel-line: rgba(255, 255, 255, 0.16)");
    expect(styles).toMatch(/\.entry \{[^}]*background: var\(--panel\)/);
  });

  it("has a separate round headline template with its shared ring style", () => {
    expect(markup).toContain('id="round" class="round"');
    expect(markup).toContain('<svg id="round-ring" viewBox="0 0 480 480"');
    expect(markup).toContain('id="round-headline"');
    expect(styles).toContain("/* include: round.css */");
    expect(script).toContain("setRoundMessage(true)");
    expect(script).toContain("setRoundMessage(false)");
  });

  it("keeps the page indicator out of the entry list", () => {
    expect(markup).toMatch(/<ol id="entries"[^>]*><\/ol>\s*<footer id="pager"/);
  });
});
