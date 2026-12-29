import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { INFO_LINK_URLS, InfoLinkUrlSchema, isInfoLinkUrl } from "./infoLinks";

describe("info links", () => {
  it("accepts exactly the listed https addresses", () => {
    for (const url of INFO_LINK_URLS) {
      expect(isInfoLinkUrl(url)).toBe(true);
      expect(url.startsWith("https://")).toBe(true);
    }
  });

  it("lists every address the page of the app links to", () => {
    const page = readFileSync("src/renderer/index.html", "utf8");
    const links = [...page.matchAll(/class="info-link"\s+href="([^"]+)"/g)].map(([, href]) => href);
    expect(links).toContain("https://github.com/sgtaziz/lian-li-linux");
    expect(links.filter((href) => !isInfoLinkUrl(href))).toEqual([]);
  });

  it("refuses everything else", () => {
    expect(isInfoLinkUrl("https://example.com/")).toBe(false);
    expect(isInfoLinkUrl("http://steamcommunity.com/dev/apikey")).toBe(false);
    expect(isInfoLinkUrl("https://steamcommunity.com/dev/apikey/")).toBe(false);
    expect(isInfoLinkUrl("file:///C:/Windows/System32/calc.exe")).toBe(false);
    expect(isInfoLinkUrl(42)).toBe(false);
    expect(InfoLinkUrlSchema.safeParse(undefined).success).toBe(false);
  });
});
