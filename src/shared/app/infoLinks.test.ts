import { describe, expect, it } from "vitest";
import { INFO_LINK_URLS, InfoLinkUrlSchema, isInfoLinkUrl } from "./infoLinks";

describe("info links", () => {
  it("accepts exactly the listed https addresses", () => {
    for (const url of INFO_LINK_URLS) {
      expect(isInfoLinkUrl(url)).toBe(true);
      expect(url.startsWith("https://")).toBe(true);
    }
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
