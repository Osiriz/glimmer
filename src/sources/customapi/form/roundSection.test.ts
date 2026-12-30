import { describe, expect, it } from "vitest";
import { sectionLabel } from "./roundSection";

describe("sectionLabel", () => {
  it("names a section with its title", () => {
    expect(sectionLabel({ title: "Roof" }, 0)).toBe("Roof");
  });

  it("falls back to the number of the card while the title is blank", () => {
    expect(sectionLabel({ title: "" }, 1)).toContain("2");
    expect(sectionLabel({ title: "   " }, 1)).toContain("2");
  });
});
