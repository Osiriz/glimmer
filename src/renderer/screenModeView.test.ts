import { describe, expect, it } from "vitest";
import { BuiltInModeSchema, screenModeTitle } from "../shared/settings";
import { isViewMode, presentScreenMode, tryHost } from "./screenModeView";

/** The card sources with a mode of their own. */
const BUILT_IN_CARDS = BuiltInModeSchema.exclude(["test", "website", "gallery"]).options;

/** The footer text shown when a mode has nothing to display. */
const NO_FOOTER = presentScreenMode("test", [], "", "").footerLabel;

describe("tryHost", () => {
  it("extracts the host of a valid URL (trimmed)", () => {
    expect(tryHost("  https://example.com:8080/path ")).toBe("example.com:8080");
  });
  it("returns null for invalid input", () => {
    expect(tryHost("not a url")).toBeNull();
    expect(tryHost("")).toBeNull();
  });
});

describe("isViewMode", () => {
  it("is true for the captured native views only", () => {
    expect(isViewMode("website")).toBe(true);
    expect(isViewMode("steam")).toBe(true);
    expect(isViewMode("openrouter")).toBe(true);
    expect(isViewMode("unraid")).toBe(true);
    expect(isViewMode("weather")).toBe(true);
    expect(isViewMode("test")).toBe(false);
    expect(isViewMode("gallery")).toBe(false);
  });
});

describe("presentScreenMode", () => {
  it("test mode shows a dash", () => {
    const v = presentScreenMode("test", [], "https://x.y", "C:/pics");
    expect(v.footerLabel).toBe(NO_FOOTER);
  });
  it("website mode shows the URL host", () => {
    const v = presentScreenMode("website", [], "https://example.com/a", "");
    expect(v.footerLabel).toBe("example.com");
  });
  it("website mode falls back to the placeholder for an invalid URL", () => {
    expect(presentScreenMode("website", [], "nope", "").footerLabel).toBe(NO_FOOTER);
  });
  it("gallery mode shows the folder path or the placeholder", () => {
    const v = presentScreenMode("gallery", [], "", "C:/pics");
    expect(v.footerLabel).toBe("C:/pics");
    expect(presentScreenMode("gallery", [], "", "").footerLabel).toBe(NO_FOOTER);
  });
  it.each(BUILT_IN_CARDS)("%s mode names the source in the title and the footer", (mode) => {
    const title = screenModeTitle(mode, []);
    expect(title).not.toBe("");
    expect(presentScreenMode(mode, [], "https://x.y", "C:/pics")).toEqual({ title, footerLabel: title });
    expect(isViewMode(mode)).toBe(true);
  });
  it("names an own card in the title and the footer", () => {
    const names = [{ mode: "customapi:main" as const, name: "Solar" }];
    expect(presentScreenMode("customapi:main", names, "", "")).toEqual({
      title: "Solar",
      footerLabel: "Solar",
    });
    expect(isViewMode("customapi:main")).toBe(true);
  });
});
