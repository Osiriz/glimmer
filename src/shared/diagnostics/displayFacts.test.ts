import { describe, expect, it } from "vitest";
import { PANEL_PROTOCOLS } from "../display/panelModels";
import { displayName, formatUsbIds, isExperimental, type DisplayFacts } from "./displayFacts";

const display: DisplayFacts = {
  ids: { vendor: 0x1a86, product: 0x5722 },
  way: "serial",
  protocol: "revA",
  width: 320,
  height: 480,
  capabilities: null,
};

describe("displayName", () => {
  it("holds size and IDs when they are known", () => {
    expect(displayName(display)).toContain("320x480");
    expect(displayName(display)).toContain("1a86:5722");
    const bare = displayName({ ...display, ids: null, width: null });
    expect(bare).not.toContain("x480");
    expect(bare).not.toContain("USB");
  });

  it("names each protocol differently, and a simulated display and none", () => {
    const names = PANEL_PROTOCOLS.map((protocol) => displayName({ ...display, protocol }));
    names.push(displayName({ ...display, way: "simulated" }), displayName(null));
    expect(new Set(names).size).toBe(names.length);
  });
});

describe("isExperimental", () => {
  it("is true for every protocol but Rev A", () => {
    expect(PANEL_PROTOCOLS.filter((protocol) => !isExperimental({ protocol }))).toEqual(["revA"]);
  });
});

describe("formatUsbIds", () => {
  it("pads both numbers", () => {
    expect(formatUsbIds({ vendor: 1, product: 0xabc })).toBe("0001:0abc");
  });
});

/**
 * The name of a display without size and IDs.
 * @param overrides what differs from the usual display
 * @returns the name
 */
const bare = (overrides: Partial<DisplayFacts> = {}) =>
  displayName({ ...display, ids: null, width: null, ...overrides });

describe("displayName parts", () => {
  it("has a name for every kind of display", () => {
    const names = [
      ...PANEL_PROTOCOLS.map((protocol) => bare({ protocol })),
      bare({ protocol: null }),
      bare({ way: "simulated" }),
      displayName(null),
    ];
    expect(names).not.toContain("");
  });

  it("puts name, size and IDs apart", () => {
    expect(displayName(display)).toBe([bare(), "320x480", "USB 1a86:5722"].join(", "));
  });

  it("names no size while one side is unknown", () => {
    expect(displayName({ ...display, height: null })).toBe([bare(), "USB 1a86:5722"].join(", "));
  });
});
