import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

// Only what is special about this card; what every card has to keep is in ../markup.test.ts.
const markup = readFileSync(new URL("./index.html", import.meta.url), "utf8");
const script = readFileSync(new URL("./card.ts", import.meta.url), "utf8");
const styles = readFileSync(new URL("./card.css", import.meta.url), "utf8");

/**
 * The text of a function of the page script.
 * @param name its name
 * @returns its source
 */
function body(name: string): string {
  return new RegExp(`function ${name}[\\s\\S]*?\\n\\}`).exec(script)?.[0] ?? "";
}

describe("the Media player template page", () => {
  it("styles the states the script marks", () => {
    expect(markup).toContain('data-state="playing"');
    expect(styles).toContain('[data-state="playing"]');
  });

  it("has every part of the round page the page script fills in", () => {
    for (const id of [
      "round-cover-img",
      "round-title",
      "round-artist",
      "round-time",
      "round-knob",
      "round-ring",
    ]) {
      expect(markup, id).toContain(`id="${id}"`);
    }
    // The lines of text sit on the shared .round-line rule; the cover is positioned by its own rule.
    for (const cls of ["round-title", "round-artist", "round-time"]) {
      expect(markup, cls).toMatch(new RegExp(`class="round-line ${cls}`));
    }
    expect(markup).toMatch(/<section id="round" class="round"[^>]*>/);
    expect(styles).toContain("/* include: round.css */");
    expect(script).toContain("setRoundMessage(true)");
    expect(script).toContain("setRoundMessage(false)");
  });

  it("keeps the butt caps and the glows of the round ring", () => {
    expect(styles).toMatch(/\.round-ring path\s*\{\s*stroke-linecap: butt/);
    expect(styles).toContain(".round-knob");
  });

  it("takes a message away again when a track plays, in both shapes", () => {
    expect(body("showPlayer")).toContain('el("message").hidden = true;');
    expect(body("showRound")).toContain("setRoundMessage(false);");
    expect(body("showMessage")).toContain("liveCard = null;");
  });

  it("shows the knob by the attribute, because an SVG element has no hidden property", () => {
    expect(script).toContain('el("round-knob").toggleAttribute("hidden"');
  });
});
