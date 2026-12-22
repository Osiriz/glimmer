import { describe, expect, it } from "vitest";
import { isMessageKey } from "../../src/shared/i18n/messages";
import type { Problem } from "./api";
import { DISPLAY_STATES } from "./state";
import { displayNeedsAttention, displayText, problemText, savedText } from "./view";

describe("displayText", () => {
  it("has a text in the catalogue for every state", () => {
    for (const state of DISPLAY_STATES) expect(isMessageKey(displayText(state))).toBe(true);
  });

  it("calls for attention only where the user can act", () => {
    expect(DISPLAY_STATES.filter(displayNeedsAttention)).toEqual([
      "notResponding",
      "missing",
      "locked",
      "notASerialPort",
      "error",
    ]);
  });
});

describe("problemText", () => {
  const problems: Problem[] = [
    { kind: "network" },
    { kind: "refused" },
    { kind: "invalid", names: [] },
    { kind: "writeFailed" },
    { kind: "sourcesNotRunning" },
    { kind: "module", message: "no key" },
    { kind: "other" },
  ];

  it("has a text in the catalogue for every kind of problem", () => {
    for (const problem of problems) expect(isMessageKey(problemText(problem).key)).toBe(true);
  });

  it("tells the failures the user can act on apart", () => {
    const kinds = problems.filter((problem) => problem.kind !== "other");
    expect(new Set(kinds.map((problem) => problemText(problem).key)).size).toBe(kinds.length);
  });

  it("hands a module's message on as the reason", () => {
    expect(problemText({ kind: "module", message: "no key" })).toEqual({
      key: "web.startFailed",
      params: { reason: "no key" },
    });
  });
});

describe("savedText", () => {
  it("tells which source runs, that nothing had to start, or why it did not start", () => {
    expect(savedText("clock", null, "Clock")).toEqual({ key: "web.showing", params: { name: "Clock" } });
    expect(savedText(null, null, "Clock")).toEqual({ key: "web.saved" });
    expect(savedText(null, "no browser", "Clock")).toEqual({
      key: "web.startFailed",
      params: { reason: "no browser" },
    });
  });
});
