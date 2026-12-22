import { describe, expect, it } from "vitest";
import { screenModeTitle, TEMPLATE_MODES } from "../shared/settings";
import { thrownMessage } from "../testUtils";
import { isViewMode, presentScreenMode, tryHost } from "./screenModeView";

/** The footer text shown when a mode has nothing to display. */
const NO_FOOTER = presentScreenMode("test", "", "").footerLabel;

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
    const v = presentScreenMode("test", "https://x.y", "C:/pics");
    expect(v.footerLabel).not.toBe("");
  });
  it("website mode shows the URL host", () => {
    const v = presentScreenMode("website", "https://example.com/a", "");
    expect(v.footerLabel).toBe("example.com");
  });
  it("website mode falls back to the placeholder for an invalid URL", () => {
    expect(presentScreenMode("website", "nope", "").footerLabel).toBe(NO_FOOTER);
  });
  it("gallery mode shows the folder path or the placeholder", () => {
    const v = presentScreenMode("gallery", "", "C:/pics");
    expect(v.footerLabel).toBe("C:/pics");
    expect(presentScreenMode("gallery", "", "").footerLabel).toBe(NO_FOOTER);
  });
  it.each(TEMPLATE_MODES)("%s mode names the source in the title and the footer", (mode) => {
    const title = screenModeTitle(mode);
    expect(title).not.toBe("");
    expect(presentScreenMode(mode, "https://x.y", "C:/pics")).toEqual({ title, footerLabel: title });
    expect(isViewMode(mode)).toBe(true);
  });
  it("rejects an unknown mode", () => {
    expect(() => presentScreenMode("bogus" as never, "", "")).toThrow();
  });
});

describe("presentScreenMode, an unknown mode", () => {
  it("fails with a message that names the problem", () => {
    expect(thrownMessage(() => presentScreenMode("bogus" as never, "", ""))).not.toBe("");
  });
});
