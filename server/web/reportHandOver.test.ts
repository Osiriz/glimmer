import { describe, expect, it, vi } from "vitest";
import { handOverReport } from "./reportHandOver";

describe("handOverReport", () => {
  it("copies the report where the page has a clipboard", async () => {
    const save = vi.fn();
    expect(await handOverReport("report", { copy: async () => true, save })).toBe("copied");
    expect(save).not.toHaveBeenCalled();
  });

  it.each([
    ["does not work", () => Promise.resolve(false)],
    ["throws", () => Promise.reject(new Error("no clipboard"))],
  ])("saves the file when copying %s", async (_name, copy) => {
    const save = vi.fn();
    expect(await handOverReport("report", { copy, save })).toBe("saved");
    expect(save).toHaveBeenCalledWith("report");
  });
});
