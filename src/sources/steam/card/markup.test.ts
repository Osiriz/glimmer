import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

// Only what is special about this card; what every card has to keep is in sourcekit/card/markup.test.ts.
const markup = readFileSync(new URL("./index.html", import.meta.url), "utf8");
const script = readFileSync(new URL("./card.ts", import.meta.url), "utf8");
const styles = readFileSync(new URL("./card.css", import.meta.url), "utf8");

describe("the Steam template page", () => {
  it("has every part of a round friend row the page script fills in", () => {
    const wanted = [...script.matchAll(/part\(row, "\.([\w-]+)"\)/g)];
    const template = /<template id="round-friend">([\s\S]*?)<\/template>/.exec(markup)?.[1] ?? "";
    for (const [, name] of wanted) expect(template, name).toContain(`class="${name}"`);
  });

  it("has a separate round template with a stroked ring", () => {
    expect(markup).toContain('id="round" class="round"');
    expect(markup).toContain('<svg id="round-ring" viewBox="0 0 480 480"');
    expect(markup).toContain('<template id="round-friend">');
    expect(styles).toContain("/* include: round.css */");
    expect(script).toContain("setRoundMessage(true)");
    expect(script).toContain("setRoundMessage(false)");
  });

  it("keeps a colour for every friend tone of the round list", () => {
    for (const tone of ["online", "ingame"]) {
      expect(styles).toContain(`.round-friend[data-tone="${tone}"]`);
    }
  });

  it("draws the whole profile again when a round display becomes a square one", () => {
    expect(/function showRound[\s\S]*?\n\}/.exec(script)?.[0]).toContain("current = card;");
    expect(/addEventListener\("resize"[\s\S]*$/.exec(script)?.[0]).toContain("showProfile(current)");
  });
});
