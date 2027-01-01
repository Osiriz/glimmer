import { describe, expect, it } from "vitest";
import { ISSUE_URL_HEADER, isIssueUrl, issueUrl } from "./issueUrl";

describe("issueUrl", () => {
  it("points at the issue form and encodes the values", () => {
    const url = new URL(issueUrl({ variant: "Windows app", display: 'A 3.5" & more#?' }));
    expect(url.origin + url.pathname).toBe("https://github.com/Osiriz/glimmer/issues/new");
    expect([...url.searchParams]).toEqual([
      ["template", "bug_report.yml"],
      ["variant", "Windows app"],
      ["display", 'A 3.5" & more#?'],
    ]);
    expect(url.hash).toBe("");
  });

  it("names the Docker variant", () => {
    expect(new URL(issueUrl({ variant: "Docker", display: "x" })).searchParams.get("variant")).toBe("Docker");
  });
});

describe("isIssueUrl", () => {
  it("takes the address of a new issue and nothing else", () => {
    expect(isIssueUrl(issueUrl({ variant: "Docker" }))).toBe(true);
    expect(new URL(issueUrl({ variant: "Docker" })).searchParams.has("display")).toBe(false);
    for (const value of [
      null,
      undefined,
      "javascript:alert(1)",
      "https://github.com/Osiriz/glimmer/issues/newer?a=1",
    ])
      expect(isIssueUrl(value)).toBe(false);
    expect(isIssueUrl("https://example.org/?https://github.com/Osiriz/glimmer/issues/new?")).toBe(false);
  });
});

describe("ISSUE_URL_HEADER", () => {
  it("is a name that a response can carry", () => {
    expect(new Headers([[ISSUE_URL_HEADER, "x"]]).get(ISSUE_URL_HEADER)).toBe("x");
  });
});
