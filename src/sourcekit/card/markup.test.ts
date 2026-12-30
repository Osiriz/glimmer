import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import { describe, expect, it } from "vitest";
import { cardMarkup, cardPages, cardStyles } from "../../../scripts/source-pages.mjs";

// What every card page has to keep, whatever it shows. The page scripts are not run in the unit tests (no DOM), but
// they fail at runtime when the markup lacks something they ask for. A new card is found by its folder; what only
// one card needs is in the markup.test.ts of its folder.
const PAGES = cardPages(fileURLToPath(new URL("../../..", import.meta.url)));

/**
 * Every first capture group of a pattern in a text.
 * @param text the text
 * @param pattern a pattern with the flag g and one group
 * @returns the captured texts, each once
 */
function captures(text: string, pattern: RegExp): string[] {
  return [...new Set([...text.matchAll(pattern)].map((match) => match[1] ?? ""))];
}

it("finds the card pages", () => {
  expect(PAGES.length).toBeGreaterThanOrEqual(10);
});

describe.each(PAGES)("the card page $name", ({ dir }) => {
  // Without the comments: every part after the first starts inside one.
  const [first = "", ...parts] = cardMarkup(dir).split("<!--");
  const markup = [first, ...parts.map((part) => part.slice(part.indexOf("-->") + "-->".length))].join("");
  // With the shared script of the sensor cards, which looks up elements of the page as well.
  const own = readFileSync(`${dir}/card.ts`, "utf8");
  const script = own.includes("sourcekit/card/meterCard")
    ? own + readFileSync(new URL("./meterCard.ts", import.meta.url), "utf8")
    : own;
  const styles = cardStyles(dir);
  const ids = new Set(captures(markup, /\bid="([^"]+)"/g));

  it("bundles no zod: a card gets checked data and needs only the types of the schemas", async () => {
    const { metafile } = await build({
      entryPoints: [`${dir}/card.ts`],
      bundle: true,
      write: false,
      metafile: true,
      logLevel: "silent",
    });
    expect(Object.keys(metafile.inputs).filter((file) => file.includes("node_modules"))).toEqual([]);
  });

  it("has every element the page script looks up by id", () => {
    const wanted = captures(script, /\b(?:el|showText)(?:<[^>]*>)?\("([^"]+)"/g);
    expect(wanted.length).toBeGreaterThan(5);
    expect(wanted.filter((id) => !ids.has(id))).toEqual([]);
  });

  it("shows its messages in the shared look: a mark in the colour of the source, title and detail", () => {
    if (!ids.has("message")) return;
    expect(styles).toMatch(/--message-accent: (?!var\(--critical\))[^;]+;/);
    expect(styles.match(/^\.message-title \{/gm)).toHaveLength(1);
    expect(markup).toMatch(/<span class="message-mark"[^>]*>\s*<(?:svg|span)/);
  });

  it("uses every id once and refers only to ids it has", () => {
    expect(markup.match(/\bid="/g)).toHaveLength(ids.size);
    const references = [
      ...captures(markup, /\bhref="#([^"]+)"/g),
      ...captures(markup, /url\(#([^)]+)\)/g),
      ...captures(script, /"#([a-z][\w-]*-[\w-]+)"/g),
    ];
    expect(references.filter((id) => !ids.has(id))).toEqual([]);
  });

  it("loads nothing from the internet and runs only its own script and style sheet", () => {
    expect(markup).toContain("default-src 'none'");
    expect(markup).toContain("script-src 'self'");
    expect(markup).toContain("style-src 'self'");
    expect(markup).not.toContain("unsafe-");
    expect(markup).not.toMatch(/(?:src|href)="(?:https?:)?\/\//);
    expect(markup).not.toMatch(/<script(?![^>]*\bsrc=)/);
    expect(markup).not.toMatch(/\s(?:style|on\w+)="/);
    expect(styles).not.toMatch(/url\(["']?(?:https?:)?\/\//);
    expect(styles).not.toContain("@import");
    expect(script).not.toMatch(/innerHTML|insertAdjacentHTML|eval\(/);
  });

  it("runs no animation or transition (every changed pixel costs serial bandwidth)", () => {
    expect(styles).not.toMatch(/@keyframes|animation(?:-[\w]+)*\s*:|transition(?:-[\w]+)*\s*:/);
  });
});
