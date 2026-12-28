import { describe, expect, it } from "vitest";
import { hasStoredSecrets } from "./createSources";

describe("hasStoredSecrets", () => {
  it("finds nothing in a data folder that is not there yet", async () => {
    const fs = { readdir: () => Promise.reject(new Error("ENOENT")) };
    expect(await hasStoredSecrets("/data", fs)).toBe(false);
  });
});
