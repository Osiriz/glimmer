import { describe, expect, it } from "vitest";
import type { PanelCapabilities } from "./panelDriver";
import { deviceNoteFlags, deviceNotes } from "./deviceNotes";

const base: PanelCapabilities = {
  dimming: true,
  reset: true,
  pixelFormat: "rgb565",
  partial: true,
  rectOverheadBytes: 6,
};

describe("deviceNotes", () => {
  it("gives no note to an ordinary display", () => {
    expect(deviceNotes(base)).toEqual([]);
  });

  it("explains the maker's software and the round shape, in this order", () => {
    expect(deviceNotes({ makerSoftware: true })).toEqual(["device.note.makerSoftware"]);
    expect(deviceNotes({ ...base, round: true })).toEqual(["device.note.round"]);
    expect(deviceNotes({ makerSoftware: true, round: true })).toEqual([
      "device.note.makerSoftware",
      "device.note.round",
    ]);
  });
});

describe("deviceNoteFlags", () => {
  const cooler = { vendor: 0x1cbe, product: 0xa021 };

  it("takes the software note from the recognised model, connected or not", () => {
    expect(deviceNoteFlags(cooler, false, {})).toEqual({ makerSoftware: true, round: false });
    expect(deviceNoteFlags({ vendor: 0x1cbe, product: 0x0088 }, false, {}).makerSoftware).toBe(false);
    expect(deviceNoteFlags({ vendor: 0x1a86, product: 0xa021 }, false, {}).makerSoftware).toBe(false);
    expect(deviceNoteFlags(null, true, {}).makerSoftware).toBe(false);
    // The caps of Corsair sit on coolers: iCUE must be closed.
    expect(deviceNoteFlags({ vendor: 0x1b1c, product: 0x0c39 }, false, {}).makerSoftware).toBe(true);
    expect(deviceNoteFlags({ vendor: 0x1b1c, product: 0x0c37 }, false, {}).makerSoftware).toBe(false);
  });

  it("takes the corner note from a connected panel only", () => {
    expect(deviceNoteFlags(cooler, true, { round: true }).round).toBe(true);
    expect(deviceNoteFlags(cooler, false, { round: true }).round).toBe(false);
  });
});
