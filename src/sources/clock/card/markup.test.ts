import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { accentPalette } from "../../../shared/appearance/accentPalette";

// Only what is special about this card; what every card has to keep is in ../markup.test.ts.
const script = readFileSync(new URL("./card.ts", import.meta.url), "utf8");
const styles = readFileSync(new URL("./card.css", import.meta.url), "utf8");

describe("the colours of the Clock template page", () => {
  const variables = Object.keys(accentPalette({ primary: 0, secondary: 0 }));

  it("takes every accent from a custom property the script sets, never a fixed orange or turquoise", () => {
    for (const hardCoded of [
      /#ff6b2c/i,
      /#ffb347/i,
      /#38bdf8/i,
      /rgba\(\s*255\s*,\s*107/,
      /rgba\(\s*56\s*,\s*189/,
    ]) {
      expect(styles).not.toMatch(hardCoded);
    }
    for (const name of variables) expect(styles, name).toContain(`var(${name})`);
  });

  it("keeps the soft glows of the background and the gradient of the seconds bar", () => {
    expect(styles).toMatch(/radial-gradient\([^)]*var\(--primary-ambient\)[^)]*\)/);
    expect(styles).toMatch(/radial-gradient\([^)]*var\(--secondary-ambient\)[^)]*\)/);
    expect(styles).toMatch(/linear-gradient\([^)]*var\(--primary\)[^)]*var\(--primary-2\)[^)]*\)/);
    expect(styles).toMatch(/box-shadow:[^;]*var\(--primary-glow\)/);
  });

  it("has defaults for the properties until the first card arrives", () => {
    const root = /:root\s*{([^}]*)}/.exec(styles)?.[1] ?? "";
    for (const name of variables) expect(root, name).toContain(`${name}:`);
  });
});

describe("the layouts of the Clock template page", () => {
  it("has a landscape variant that rearranges the page and moves the glows", () => {
    const landscape = /@media \(orientation: landscape\) and[^{]*{([\s\S]*)$/.exec(styles)?.[1] ?? "";
    expect(landscape).toContain("grid-template-columns");
    expect(landscape).toMatch(/radial-gradient\([^)]*var\(--primary-ambient\)/);
    expect(landscape).toMatch(/radial-gradient\([^)]*var\(--secondary-ambient\)/);
  });

  it("has a minimal variant that hides the week and the lower tiles and centers the time on the card", () => {
    expect(styles).toMatch(/\.minimal \.week,\s*\.minimal \.facts\s*{\s*display:\s*none/);
    expect(styles).toMatch(/\.minimal \.hero\s*{[^}]*position:\s*absolute[^}]*inset:/);
    expect(script).toContain('classList.toggle("minimal"');
  });

  it("sizes the digits by the width of the box they sit in, so they fit both orientations", () => {
    expect(styles).toMatch(/container-type:\s*inline-size/);
    expect(styles).toMatch(/font-size:\s*clamp\([^)]*cqw[^)]*\)/);
  });
});
