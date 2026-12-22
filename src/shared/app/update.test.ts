import { describe, expect, it } from "vitest";
import { isNewerVersion, LatestReleaseSchema, releasePageUrl, UpdateStatusSchema } from "./update";

describe("isNewerVersion", () => {
  it.each([
    ["0.15.2", "0.15.1", true],
    ["0.16.0", "0.15.9", true],
    ["1.0.0", "0.99.99", true],
    ["0.15.10", "0.15.9", true],
    ["0.15.1", "0.15.1", false],
    ["0.15.9", "0.15.10", false],
    ["0.9.0", "0.15.0", false],
    ["0.99.99", "1.0.0", false],
  ])("%s after %s: %s", (candidate, current, newer) => {
    expect(isNewerVersion(candidate, current)).toBe(newer);
  });
});

describe("LatestReleaseSchema", () => {
  it("reads the version from the tag and ignores the rest of the answer", () => {
    expect(LatestReleaseSchema.parse({ tag_name: "v1.2.3", html_url: "https://example.com/" })).toEqual({
      tag_name: "1.2.3",
    });
  });

  it("reads version numbers of several digits", () => {
    expect(LatestReleaseSchema.parse({ tag_name: "v10.200.123456" }).tag_name).toBe("10.200.123456");
  });

  it.each([
    "1.2.3",
    "x1.2.3",
    "v1.2",
    "v1.2.3-beta.1",
    "v1.2.3/../../evil",
    "xv1.2.3",
    "v1.2.3\n",
    "v1234567.0.0",
    "",
    7,
    null,
  ])("refuses the tag %j", (tag) => {
    expect(LatestReleaseSchema.safeParse({ tag_name: tag }).success).toBe(false);
  });
});

describe("UpdateStatusSchema", () => {
  it("accepts a version or none and nothing else", () => {
    expect(UpdateStatusSchema.safeParse({ automatic: true, available: null }).success).toBe(true);
    expect(UpdateStatusSchema.safeParse({ automatic: false, available: "1.2.3" }).success).toBe(true);
    expect(UpdateStatusSchema.safeParse({ automatic: true, available: "<b>" }).success).toBe(false);
    expect(UpdateStatusSchema.safeParse({ available: null }).success).toBe(false);
  });
});

describe("releasePageUrl", () => {
  it("is the page of the tag in the project's repository", () => {
    expect(releasePageUrl("1.2.3")).toBe("https://github.com/Osiriz/glimmer/releases/tag/v1.2.3");
  });
});
