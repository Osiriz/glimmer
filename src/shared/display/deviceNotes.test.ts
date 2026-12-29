import { describe, expect, it } from "vitest";
import type { PanelCapabilities } from "./panelDriver";
import { deviceNotes } from "./deviceNotes";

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
    expect(deviceNotes({ ...base, makerSoftware: true })).toEqual(["device.note.makerSoftware"]);
    expect(deviceNotes({ ...base, round: true })).toEqual(["device.note.round"]);
    expect(deviceNotes({ ...base, makerSoftware: true, round: true })).toEqual([
      "device.note.makerSoftware",
      "device.note.round",
    ]);
  });
});
