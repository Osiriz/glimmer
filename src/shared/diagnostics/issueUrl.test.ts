import { describe, expect, it } from "vitest";
import { issueUrl } from "./issueUrl";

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
