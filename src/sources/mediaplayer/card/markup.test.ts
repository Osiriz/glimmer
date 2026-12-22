import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

// Only what is special about this card; what every card has to keep is in ../markup.test.ts.
const markup = readFileSync(new URL("./index.html", import.meta.url), "utf8");
const styles = readFileSync(new URL("./card.css", import.meta.url), "utf8");

describe("the Media player template page", () => {
  it("styles the states the script marks", () => {
    expect(markup).toContain('data-state="playing"');
    expect(styles).toContain('[data-state="playing"]');
  });
});
