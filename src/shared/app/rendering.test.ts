import { describe, expect, it } from "vitest";
import { RenderingStatusSchema, restartNeeded } from "./rendering";

describe("restartNeeded", () => {
  it.each([
    [true, true, false],
    [false, false, false],
    [true, false, true],
    [false, true, true],
  ])("saved %s, running %s -> %s", (saved, running, expected) => {
    expect(restartNeeded({ saved, running })).toBe(expected);
  });
});

describe("RenderingStatusSchema", () => {
  it("accepts the answer of the main process", () => {
    expect(RenderingStatusSchema.safeParse({ saved: true, running: false }).success).toBe(true);
  });

  it.each([null, undefined, {}, { saved: true }, { saved: "yes", running: false }])("rejects %j", (value) => {
    expect(RenderingStatusSchema.safeParse(value).success).toBe(false);
  });
});
