import { describe, expect, it } from "vitest";
import { isMessageKey } from "../../src/shared/i18n/messages";
import { DEFAULT_SETTINGS } from "../../src/shared/settings";
import type { Problem } from "./api";
import { DISPLAY_STATES } from "./state";
import { displayNeedsAttention, displayText, formSource, problemText, savedText } from "./view";

it("draws a form again for the settings, the secrets and the sources, not for the display", () => {
  const state = { settings: { ...DEFAULT_SETTINGS }, secrets: {}, modes: [] };
  const drawn = formSource(state);
  expect(formSource({ ...state, mode: "clock", display: {} } as typeof state)).toBe(drawn);
  expect(formSource({ ...state, settings: { ...DEFAULT_SETTINGS, brightness: 1 } })).not.toBe(drawn);
  expect(formSource({ ...state, secrets: { pihole: { hasKey: true } } } as unknown as typeof state)).not.toBe(
    drawn,
  );
  expect(formSource({ ...state, modes: [{ mode: "clock" }] } as unknown as typeof state)).not.toBe(drawn);
});

describe("displayText", () => {
  it("has a text in the catalogue for every state", () => {
    for (const state of DISPLAY_STATES) expect(isMessageKey(displayText(state))).toBe(true);
  });

  it("calls for attention only where the user can act", () => {
    expect(DISPLAY_STATES.filter(displayNeedsAttention)).toEqual([
      "notResponding",
      "unsupported",
      "unrecognised",
      "missing",
      "locked",
      "notASerialPort",
      "noPermission",
      "error",
    ]);
  });
});

describe("problemText", () => {
  const problems: Problem[] = [
    { kind: "network" },
    { kind: "refused" },
    { kind: "refused", reason: "origin" },
    { kind: "loginRequired" },
    { kind: "addressChanged" },
    { kind: "invalid", names: [] },
    { kind: "ownCardGone" },
    { kind: "ownCardName" },
    { kind: "ownCardsFull" },
    { kind: "writeFailed" },
    { kind: "sourcesNotRunning" },
    { kind: "setupBusy" },
    { kind: "websiteNotShown" },
    { kind: "setupEnded" },
    { kind: "module", message: "no key" },
    { kind: "other" },
  ];

  it("has a text in the catalogue for every kind of problem", () => {
    for (const problem of problems) expect(isMessageKey(problemText(problem).key)).toBe(true);
  });

  it("says for a taken id what it says for a taken name", () => {
    expect(problemText({ kind: "ownCardExists" })).toEqual(problemText({ kind: "ownCardName" }));
  });

  it("tells the failures the user can act on apart", () => {
    expect(new Set(problems.map((problem) => problemText(problem).key)).size).toBe(problems.length);
  });

  it("blames the address only for a request that was refused because of its origin", () => {
    expect(problemText({ kind: "refused", reason: "origin" }).key).toBe("web.error.refusedOrigin");
    expect(problemText({ kind: "refused" }).key).toBe("web.error.refused");
  });

  it("hands a module's message on as the reason", () => {
    expect(problemText({ kind: "module", message: "no key" })).toEqual({
      key: "web.error.module",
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
